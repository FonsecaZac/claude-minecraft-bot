// Ponte entre o programa e o Minecraft Bedrock, usando a biblioteca socket-be.
// O jogo se conecta aqui quando o jogador digita /connect 127.0.0.1:PORTA.

import { Server, ServerEvent, type World } from 'socket-be';
import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Config } from './config.js';
import { FilaComandos, FilaCheiaError } from './queue.js';

export interface MensagemChat {
  id: number;
  horario: string;
  tipo: string;
  jogador: string;
  mensagem: string;
  /** true quando começa com o prefixo (ex.: "!claude") */
  pedido: boolean;
  /** texto do pedido, sem o prefixo */
  textoPedido?: string;
}

export interface RespostaComando {
  statusCode: number;
  statusMessage: string;
  [chave: string]: unknown;
}

export class ErroMinecraft extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroMinecraft';
  }
}

type Log = (msg: string) => void;

const MAX_CHAT = 200;
const INTERVALO_REPASSE_MS = 2000;
const MAX_CORPO = 64 * 1024;

/**
 * Quando duas cópias do servidor rodam ao mesmo tempo (o Claude Desktop abre uma para os chats locais
 * e outra para os chats remotos), só uma consegue a porta do Minecraft. Ela vira a "principal" e abre um
 * canal de controle só em 127.0.0.1, com um token gravado num arquivo da pasta temporária do usuário.
 * A outra cópia vira "repasse": manda os comandos para a principal por esse canal. Se a principal fechar,
 * a de repasse tenta assumir a porta sozinha.
 */
type Modo = 'iniciando' | 'principal' | 'repasse' | 'parado';

interface InfoControle { porta: number; token: string; pid: number }

interface EstadoRemoto {
  conectado: boolean;
  nomeJogador?: string;
  conectadoEm?: string;
  pingMedioMs?: number;
  fila: { emExecucao: number; naFila: number; totalExecutados: number };
  naoLidas: { total: number; pedidos: number };
  totalConexoes: number;
  ultimoErro?: string;
  pid: number;
}

export function arquivoControle(porta: number): string {
  return path.join(os.tmpdir(), `claude-minecraft-bot-${porta}.json`);
}

export class PonteMinecraft {
  private server?: Server;
  private mundo?: World;
  private fila: FilaComandos;
  private chat: MensagemChat[] = [];
  private proximoIdChat = 1;
  private ultimoLidoId = 0;
  private timerCriptografia?: NodeJS.Timeout;
  private controle?: http.Server;
  private tokenControle?: string;
  private remoto?: InfoControle;
  private estadoRemoto?: EstadoRemoto;
  private timerRepasse?: NodeJS.Timeout;
  private tentando = false;

  public modo: Modo = 'iniciando';
  public escutando = false;
  public erroEscuta?: string;
  public ultimoErro?: string;
  public conectadoEm?: Date;
  public nomeJogador?: string;
  public totalConexoes = 0;

  /** Chamado quando o mundo conecta / desconecta / chega mensagem (usado no modo de teste). */
  public aoConectar?: (nomeJogador?: string) => void;
  public aoDesconectar?: (codigo: number) => void;
  public aoMensagem?: (m: MensagemChat) => void;

  constructor(private readonly config: Config, private readonly log: Log) {
    this.fila = new FilaComandos(config.maxSimultaneos, config.maxFila);
  }

  /**
   * Sobe o servidor WebSocket. Se a porta já estiver com outra cópia deste programa, passa a repassar
   * os comandos para ela. Nunca lança erro: o motivo fica em erroEscuta.
   */
  async iniciar(): Promise<void> {
    await this.tentarAssumir();
    if (this.modo !== 'principal' && this.modo !== 'parado') this.agendarRepasse();
  }

  /** Tenta virar principal; se a porta estiver ocupada, tenta o repasse. */
  private async tentarAssumir(): Promise<void> {
    if (this.tentando) return;
    this.tentando = true;
    try {
      const ocupada = await this.abrirPorta();
      if (this.escutando) {
        this.modo = 'principal';
        await this.abrirControle();
        return;
      }
      if (ocupada) await this.conectarRepasse();
    } finally {
      this.tentando = false;
    }
  }

  private agendarRepasse(): void {
    clearTimeout(this.timerRepasse);
    if (this.modo === 'parado' || this.modo === 'principal') return;
    this.timerRepasse = setTimeout(async () => {
      if (this.modo === 'parado' || this.modo === 'principal') return;
      const ok = await this.atualizarEstadoRemoto();
      if (!ok) await this.tentarAssumir();
      this.agendarRepasse();
    }, INTERVALO_REPASSE_MS);
    this.timerRepasse.unref();
  }

  /** Resolve true se a porta estava ocupada. */
  private abrirPorta(): Promise<boolean> {
    return new Promise((resolve) => {
      const server = new Server({
        port: this.config.porta,
        // Só aceita conexões deste próprio PC.
        webSocketOptions: { host: this.config.host },
        disableEncryption: !this.config.criptografia,
        // Lista de jogadores a cada 5 s (o padrão de 1 s gasta comandos à toa).
        listUpdateInterval: 5000,
        packetTimeout: this.config.timeoutMs,
        ...(this.config.versaoComando ? { commandVersion: this.config.versaoComando } : {}),
      });
      this.server = server;

      server.network.wss.on('error', (err: NodeJS.ErrnoException) => {
        const estavaEscutando = this.escutando;
        this.escutando = false;
        if (this.server === server) this.server = undefined;
        if (err.code === 'EADDRINUSE') {
          this.erroEscuta = `A porta ${this.config.porta} já está em uso. Feche a janela do "testar-conexao.bat" (ou outro programa usando essa porta) e reinicie o Claude Desktop, ou escolha outra porta (variável MC_PORTA).`;
        } else {
          this.erroEscuta = `Não foi possível abrir o servidor WebSocket: ${err.message}`;
        }
        if (!estavaEscutando && err.code !== 'EADDRINUSE') this.log(`[erro] ${this.erroEscuta}`);
        try { server.network.stop(); } catch { /* ignora */ }
        resolve(err.code === 'EADDRINUSE');
      });

      server.on(ServerEvent.Open, () => {
        this.escutando = true;
        this.erroEscuta = undefined;
        this.log(`Servidor WebSocket escutando em ${this.config.host}:${this.config.porta} (criptografia ${this.config.criptografia ? 'ligada' : 'desligada'}).`);
        resolve(false);
      });

      server.on(ServerEvent.ConnectionOpen, (ev) => {
        this.totalConexoes++;
        this.log(`Conexão recebida de ${ev.connection.info.remoteAddress ?? '?'}; negociando...`);
        if (this.config.criptografia) {
          clearTimeout(this.timerCriptografia);
          this.timerCriptografia = setTimeout(() => {
            if (!this.mundo) {
              this.ultimoErro = 'O jogo abriu a conexão, mas a negociação da criptografia não terminou. Tente desligar a criptografia do lado do programa (MC_CRIPTOGRAFIA=desligada) ou mudar a opção "Exigir websockets criptografados" no jogo.';
              this.log(`[aviso] ${this.ultimoErro}`);
            }
          }, this.config.timeoutMs + 2000);
        }
      });

      server.on(ServerEvent.WorldAdd, (ev) => {
        clearTimeout(this.timerCriptografia);
        this.mundo = ev.world;
        this.conectadoEm = new Date();
        this.ultimoErro = undefined;
        this.log('Minecraft conectado.');
      });

      server.on(ServerEvent.WorldInitialize, (ev) => {
        if (ev.world !== this.mundo) return;
        this.nomeJogador = ev.localPlayer?.name;
        this.log(`Jogador local: ${this.nomeJogador ?? '(desconhecido)'}`);
        this.aoConectar?.(this.nomeJogador);
      });

      server.on(ServerEvent.WorldRemove, (ev) => {
        if (ev.world !== this.mundo) return;
        this.mundo = undefined;
        this.conectadoEm = undefined;
        this.log(`Minecraft desconectado (código ${ev.code}).`);
        this.aoDesconectar?.(ev.code);
      });

      server.on(ServerEvent.PlayerChat, (ev) => {
        this.registrarMensagem('chat', ev.sender?.name ?? '?', ev.message);
      });
      server.on(ServerEvent.PlayerMessage, (ev) => {
        this.registrarMensagem(String(ev.type), ev.sender?.name ?? '?', ev.message);
      });
    });
  }

  async parar(): Promise<void> {
    const eraPrincipal = this.modo === 'principal';
    this.modo = 'parado';
    clearTimeout(this.timerCriptografia);
    clearTimeout(this.timerRepasse);
    if (eraPrincipal) await this.fecharControle();
    try { await this.server?.stop(); } catch { /* ignora */ }
  }

  // ---------- canal de controle (cópia principal) ----------

  private async abrirControle(): Promise<void> {
    const token = randomBytes(24).toString('hex');
    this.tokenControle = token;
    const servidor = http.createServer((req, res) => {
      this.atenderControle(req, res).catch((e) => {
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ erro: e instanceof Error ? e.message : String(e) }));
      });
    });
    const porta = await new Promise<number | undefined>((resolve) => {
      servidor.once('error', (e) => {
        this.log(`[aviso] Canal de controle não abriu: ${e.message}. Uma segunda cópia não conseguirá repassar comandos.`);
        resolve(undefined);
      });
      servidor.listen(0, '127.0.0.1', () => resolve((servidor.address() as { port: number }).port));
    });
    if (porta === undefined) return;
    this.controle = servidor;
    const info: InfoControle = { porta, token, pid: process.pid };
    try {
      await writeFile(arquivoControle(this.config.porta), JSON.stringify(info), { mode: 0o600 });
      this.log(`Canal de controle em 127.0.0.1:${porta} (para outras cópias repassarem comandos).`);
    } catch (e) {
      this.log(`[aviso] Não gravei o arquivo do canal de controle: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private async fecharControle(): Promise<void> {
    const c = this.controle;
    this.controle = undefined;
    if (!c) return;
    try {
      const atual = JSON.parse(await readFile(arquivoControle(this.config.porta), 'utf8')) as InfoControle;
      if (atual.pid === process.pid) await unlink(arquivoControle(this.config.porta));
    } catch { /* ignora */ }
    c.closeAllConnections?.();
    await new Promise<void>((r) => c.close(() => r()));
  }

  private tokenValido(recebido: unknown): boolean {
    if (typeof recebido !== 'string' || !this.tokenControle) return false;
    const a = Buffer.from(recebido);
    const b = Buffer.from(this.tokenControle);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private async atenderControle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const responder = (codigo: number, corpo: unknown) => {
      res.writeHead(codigo, { 'content-type': 'application/json' });
      res.end(JSON.stringify(corpo));
    };
    if (!this.tokenValido(req.headers['x-token'])) return responder(403, { erro: 'token inválido' });
    if (req.method === 'GET' && req.url === '/estado') return responder(200, this.estadoLocal());
    if (req.method !== 'POST') return responder(404, { erro: 'rota desconhecida' });

    let corpoTexto = '';
    for await (const parte of req) {
      corpoTexto += parte;
      if (corpoTexto.length > MAX_CORPO) return responder(413, { erro: 'corpo grande demais' });
    }
    let corpo: Record<string, unknown>;
    try { corpo = JSON.parse(corpoTexto || '{}'); } catch { return responder(400, { erro: 'JSON inválido' }); }

    if (req.url === '/executar') {
      if (typeof corpo.comando !== 'string' || !corpo.comando) return responder(400, { erro: 'comando ausente' });
      try {
        return responder(200, { resposta: await this.executarLocal(corpo.comando) });
      } catch (e) {
        return responder(200, { erro: e instanceof Error ? e.message : String(e) });
      }
    }
    if (req.url === '/chat') {
      return responder(200, this.lerChatLocal(corpo as { somentePedidos?: boolean; apenasNovas?: boolean; limite?: number }));
    }
    return responder(404, { erro: 'rota desconhecida' });
  }

  private estadoLocal(): EstadoRemoto {
    return {
      conectado: this.conectadoLocal,
      nomeJogador: this.nomeJogador,
      conectadoEm: this.conectadoEm?.toISOString(),
      pingMedioMs: this.pingLocal,
      fila: this.filaLocal,
      naoLidas: this.contarNaoLidasLocal(),
      totalConexoes: this.totalConexoes,
      ultimoErro: this.ultimoErro,
      pid: process.pid,
    };
  }

  // ---------- modo repasse (segunda cópia) ----------

  private async lerInfoControle(): Promise<InfoControle | undefined> {
    try {
      const info = JSON.parse(await readFile(arquivoControle(this.config.porta), 'utf8')) as InfoControle;
      if (typeof info.porta === 'number' && typeof info.token === 'string' && info.pid !== process.pid) return info;
    } catch { /* sem arquivo */ }
    return undefined;
  }

  private async chamarControle<T>(info: InfoControle, rota: string, corpo?: unknown, timeoutMs = 5000): Promise<T> {
    const r = await fetch(`http://127.0.0.1:${info.porta}${rota}`, {
      method: corpo === undefined ? 'GET' : 'POST',
      headers: { 'x-token': info.token, 'content-type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) throw new Error(`canal de controle respondeu ${r.status}`);
    return (await r.json()) as T;
  }

  private async conectarRepasse(): Promise<void> {
    const ok = await this.atualizarEstadoRemoto();
    if (ok && this.modo !== 'repasse') {
      this.log(`Porta ${this.config.porta} já está com outra cópia deste programa (PID ${this.remoto?.pid}); os comandos serão repassados para ela.`);
    }
  }

  /** Atualiza o estado da cópia principal. Devolve false se não deu para falar com ela. */
  async atualizarEstadoRemoto(): Promise<boolean> {
    if (this.modo === 'principal' || this.modo === 'parado') return true;
    const info = await this.lerInfoControle();
    if (info) {
      try {
        const estado = await this.chamarControle<EstadoRemoto>(info, '/estado', undefined, 3000);
        this.remoto = info;
        this.estadoRemoto = estado;
        this.modo = 'repasse';
        this.erroEscuta = undefined;
        this.nomeJogador = estado.nomeJogador;
        this.conectadoEm = estado.conectadoEm ? new Date(estado.conectadoEm) : undefined;
        this.totalConexoes = estado.totalConexoes;
        this.ultimoErro = estado.ultimoErro;
        return true;
      } catch { /* principal sumiu ou não responde */ }
    }
    if (this.modo === 'repasse') {
      this.log('A cópia principal parou de responder; tentando assumir a porta.');
      this.modo = 'iniciando';
    }
    this.remoto = undefined;
    this.estadoRemoto = undefined;
    this.erroEscuta ??= `A porta ${this.config.porta} já está em uso por outro programa.`;
    return false;
  }

  /** Texto para o status_conexao. */
  get descricaoServidor(): string {
    if (this.modo === 'principal' && this.escutando) return `escutando em ${this.config.host}:${this.config.porta}`;
    if (this.modo === 'repasse') return `repassando para a outra cópia deste programa (PID ${this.remoto?.pid}), que escuta ${this.config.host}:${this.config.porta}`;
    return 'parado';
  }

  // ---------- leitura de estado (local ou remota) ----------

  private get conectadoLocal(): boolean {
    return !!this.mundo && this.mundo.isValid;
  }

  get conectado(): boolean {
    return this.modo === 'repasse' ? !!this.estadoRemoto?.conectado : this.conectadoLocal;
  }

  private get pingLocal(): number | undefined {
    const p = this.mundo?.averagePing;
    return p !== undefined && p >= 0 ? Math.round(p) : undefined;
  }

  get pingMedioMs(): number | undefined {
    return this.modo === 'repasse' ? this.estadoRemoto?.pingMedioMs : this.pingLocal;
  }

  private get filaLocal() {
    return { emExecucao: this.fila.emExecucao, naFila: this.fila.naFila, totalExecutados: this.fila.totalExecutados };
  }

  get estatisticasFila() {
    return this.modo === 'repasse' && this.estadoRemoto ? this.estadoRemoto.fila : this.filaLocal;
  }

  registrarErroInterno(motivo: unknown): void {
    const texto = motivo instanceof Error ? `${motivo.name}: ${motivo.message}` : String(motivo);
    this.ultimoErro = `Erro interno: ${texto}`;
    this.log(`[erro interno] ${texto}`);
  }

  private registrarMensagem(tipo: string, jogador: string, mensagem: string): void {
    if (typeof mensagem !== 'string') return;
    const prefixo = this.config.prefixoChat.toLowerCase();
    const texto = mensagem.trim();
    const pedido = texto.toLowerCase().startsWith(prefixo);
    const m: MensagemChat = {
      id: this.proximoIdChat++,
      horario: new Date().toISOString(),
      tipo,
      jogador,
      mensagem: texto,
      pedido,
      textoPedido: pedido ? texto.slice(prefixo.length).replace(/^[\s:,]+/, '') : undefined,
    };
    this.chat.push(m);
    if (this.chat.length > MAX_CHAT) this.chat.splice(0, this.chat.length - MAX_CHAT);
    this.aoMensagem?.(m);

    if (pedido && this.config.confirmarPedidoNoJogo && tipo === 'chat') {
      const aviso = {
        rawtext: [{ text: '§7[Claude] Pedido anotado. No Claude Desktop, diga: "leia meus pedidos do chat do Minecraft".' }],
      };
      const alvo = `"${jogador.replace(/["\\]/g, '')}"`;
      this.executar(`tellraw ${alvo} ${JSON.stringify(aviso)}`).catch(() => { /* aviso é opcional */ });
    }
  }

  /** Mensagens do chat. Por padrão só as que ainda não foram lidas. */
  async lerChat(opcoes: { somentePedidos?: boolean; apenasNovas?: boolean; limite?: number }): Promise<{ mensagens: MensagemChat[]; naoLidasRestantes: number }> {
    if (this.modo === 'repasse' && this.remoto) {
      try {
        return await this.chamarControle(this.remoto, '/chat', opcoes);
      } catch {
        return { mensagens: [], naoLidasRestantes: 0 };
      }
    }
    return this.lerChatLocal(opcoes);
  }

  private lerChatLocal(opcoes: { somentePedidos?: boolean; apenasNovas?: boolean; limite?: number }): { mensagens: MensagemChat[]; naoLidasRestantes: number } {
    const { somentePedidos = false, apenasNovas = true, limite = 30 } = opcoes;
    let lista = this.chat;
    if (apenasNovas) lista = lista.filter((m) => m.id > this.ultimoLidoId);
    if (somentePedidos) lista = lista.filter((m) => m.pedido);
    const selecionadas = lista.slice(-Math.max(1, Math.min(limite, MAX_CHAT)));
    if (selecionadas.length > 0) {
      const maior = Math.max(...selecionadas.map((m) => m.id));
      if (maior > this.ultimoLidoId) this.ultimoLidoId = maior;
    }
    const naoLidasRestantes = this.chat.filter((m) => m.id > this.ultimoLidoId).length;
    return { mensagens: selecionadas, naoLidasRestantes };
  }

  contarNaoLidas(): { total: number; pedidos: number } {
    if (this.modo === 'repasse') return this.estadoRemoto?.naoLidas ?? { total: 0, pedidos: 0 };
    return this.contarNaoLidasLocal();
  }

  private contarNaoLidasLocal(): { total: number; pedidos: number } {
    const novas = this.chat.filter((m) => m.id > this.ultimoLidoId);
    return { total: novas.length, pedidos: novas.filter((m) => m.pedido).length };
  }

  /**
   * Envia um comando (sem a barra) ao jogo, passando pela fila.
   * Lança ErroMinecraft com mensagem em português quando não dá para enviar ou o jogo não responde.
   * Um comando que o jogo recusou (statusCode < 0) NÃO lança: volta a resposta para quem chamou decidir.
   */
  async executar(comando: string): Promise<RespostaComando> {
    if (this.modo !== 'principal' && this.modo !== 'repasse') await this.atualizarEstadoRemoto();
    if (this.modo === 'repasse' && this.remoto) {
      const info = this.remoto;
      let r: { resposta?: RespostaComando; erro?: string };
      try {
        r = await this.chamarControle(info, '/executar', { comando }, this.config.timeoutMs + 5000);
      } catch (e) {
        throw new ErroMinecraft(`Não consegui repassar o comando para a outra cópia do programa (PID ${info.pid}): ${e instanceof Error ? e.message : String(e)}`);
      }
      if (r.erro) throw new ErroMinecraft(r.erro);
      return r.resposta as RespostaComando;
    }
    return this.executarLocal(comando);
  }

  private async executarLocal(comando: string): Promise<RespostaComando> {
    if (!this.escutando) {
      throw new ErroMinecraft(this.erroEscuta ?? 'O servidor WebSocket ainda não está escutando.');
    }
    if (!this.conectado || !this.mundo) {
      throw new ErroMinecraft(
        `O Minecraft não está conectado. No jogo (mundo com cheats ligados), abra o chat e digite: /connect 127.0.0.1:${this.config.porta}`,
      );
    }
    const mundo = this.mundo;
    try {
      return await this.fila.executar(async () => {
        if (!mundo.isValid) throw new ErroMinecraft('A conexão com o Minecraft caiu antes de o comando ser enviado.');
        const r = await mundo.runCommand(comando, { timeout: this.config.timeoutMs });
        return r as unknown as RespostaComando;
      });
    } catch (err) {
      throw traduzirErro(err, this.config.timeoutMs);
    }
  }
}

export function traduzirErro(err: unknown, timeoutMs: number): ErroMinecraft {
  if (err instanceof ErroMinecraft) return err;
  if (err instanceof FilaCheiaError) return new ErroMinecraft(err.message);
  const e = err as { name?: string; message?: string; statusMessage?: string; statusCode?: number };
  switch (e?.name) {
    case 'RequestTimeoutError':
      return new ErroMinecraft(`O Minecraft não respondeu em ${Math.round(timeoutMs / 1000)} s. O jogo pode estar pausado (menu aberto), travado ou desconectado.`);
    case 'InvalidConnectionError':
      return new ErroMinecraft('A conexão com o Minecraft está fechada. Digite /connect de novo no jogo.');
    case 'CommandError':
      return new ErroMinecraft(`O Minecraft recusou a requisição: ${e.statusMessage ?? e.message}. Isso costuma ser fila de comandos cheia no jogo; aguarde e tente de novo.`);
    default:
      if (e?.message?.includes('Connection closed')) {
        return new ErroMinecraft('A conexão com o Minecraft caiu enquanto esperava a resposta.');
      }
      return new ErroMinecraft(`Erro inesperado: ${e?.message ?? String(err)}`);
  }
}
