// Configuração lida de variáveis de ambiente e da linha de comando.
// Tudo tem um padrão seguro; o usuário normalmente não precisa mudar nada.

export interface Config {
  /** Endereço onde o servidor WebSocket escuta. Fixo em 127.0.0.1 (só este PC). */
  host: string;
  /** Porta do WebSocket. O jogador digita /connect 127.0.0.1:PORTA. */
  porta: number;
  /** Criptografia do WebSocket ligada (padrão) ou desligada. */
  criptografia: boolean;
  /** Prefixo das mensagens do chat do jogo que são pedidos para o Claude. */
  prefixoChat: string;
  /** Responder no jogo quando chega um pedido pelo chat. */
  confirmarPedidoNoJogo: boolean;
  /** Quantos comandos podem estar aguardando resposta do Minecraft ao mesmo tempo. */
  maxSimultaneos: number;
  /** Tamanho máximo da fila de comandos esperando a vez. */
  maxFila: number;
  /** Tempo máximo de espera pela resposta de um comando, em milissegundos. */
  timeoutMs: number;
  /** Versão do protocolo de comandos enviada ao jogo (padrão do socket-be: 42). */
  versaoComando?: number;
  /** Modo de teste: só o WebSocket, sem MCP, com mensagens no console. */
  somenteWebSocket: boolean;
}

function lerArg(nome: string): string | undefined {
  const prefixo = `--${nome}=`;
  const achado = process.argv.find((a) => a.startsWith(prefixo));
  return achado ? achado.slice(prefixo.length) : undefined;
}

function lerNumero(valor: string | undefined, padrao: number, min: number, max: number): number {
  if (valor === undefined || valor.trim() === '') return padrao;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < min || n > max) return padrao;
  return n;
}

function lerBooleano(valor: string | undefined, padrao: boolean): boolean {
  if (valor === undefined) return padrao;
  const v = valor.trim().toLowerCase();
  if (['0', 'false', 'nao', 'não', 'desligada', 'desligado', 'off', 'no'].includes(v)) return false;
  if (['1', 'true', 'sim', 'ligada', 'ligado', 'on', 'yes'].includes(v)) return true;
  return padrao;
}

export function carregarConfig(): Config {
  const env = process.env;
  const versao = lerArg('versao-comando') ?? env.MC_VERSAO_COMANDO;
  return {
    host: '127.0.0.1',
    porta: lerNumero(lerArg('porta') ?? env.MC_PORTA, 19131, 1024, 65535),
    criptografia: lerBooleano(lerArg('criptografia') ?? env.MC_CRIPTOGRAFIA, true),
    prefixoChat: (lerArg('prefixo') ?? env.MC_PREFIXO_CHAT ?? '!claude').trim() || '!claude',
    confirmarPedidoNoJogo: lerBooleano(env.MC_CONFIRMAR_PEDIDO, true),
    maxSimultaneos: lerNumero(env.MC_MAX_SIMULTANEOS, 8, 1, 50),
    maxFila: lerNumero(env.MC_MAX_FILA, 300, 10, 5000),
    timeoutMs: lerNumero(env.MC_TIMEOUT_MS, 10000, 1000, 120000),
    versaoComando: versao ? lerNumero(versao, 42, 1, 1000) : undefined,
    somenteWebSocket: process.argv.includes('--somente-websocket'),  };
}
