// Ferramentas MCP que o Claude Desktop enxerga.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Config } from './config.js';
import { ErroMinecraft, type PonteMinecraft, type RespostaComando } from './bridge.js';
import {
  verificarComando,
  nomeEntreAspas,
  LIMITE_SETBLOCK_SEM_CONFIRMACAO,
  PERMITIDOS,
  EXIGEM_CONFIRMACAO,
} from './safety.js';

type Conteudo = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };

function texto(t: string, isError = false): Conteudo {
  return { content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) };
}

function json(obj: unknown, isError = false): Conteudo {
  return texto(JSON.stringify(obj, null, 2), isError);
}

const AVISO_CONFIRMACAO =
  'ANTES de usar confirmado=true, pergunte ao usuário no chat do Claude, explicando exatamente o que vai mudar no mundo, e só envie depois de um "sim" claro dele.';

function pedirConfirmacao(comando: string, motivo: string): Conteudo {
  return json(
    {
      enviado: false,
      precisa_confirmacao: true,
      comando: `/${comando}`,
      motivo,
      instrucao: `Este comando ${motivo}. ${AVISO_CONFIRMACAO} Depois chame de novo com confirmado=true.`,
    },
    true,
  );
}

function resumirResposta(comando: string, r: RespostaComando): Conteudo {
  const ok = r.statusCode >= 0;
  return json(
    {
      enviado: true,
      sucesso: ok,
      comando: `/${comando}`,
      mensagem_do_jogo: r.statusMessage,
      resposta_completa: r,
    },
    !ok,
  );
}

async function rodar(ponte: PonteMinecraft, comando: string): Promise<Conteudo> {
  try {
    const r = await ponte.executar(comando);
    return resumirResposta(comando, r);
  } catch (err) {
    const msg = err instanceof ErroMinecraft ? err.message : String(err);
    return json({ enviado: false, sucesso: false, comando: `/${comando}`, erro: msg }, true);
  }
}

const DIMENSOES: Record<number, string> = { 0: 'Superfície (overworld)', 1: 'Nether', 2: 'The End' };

export function criarServidorMcp(ponte: PonteMinecraft, config: Config): McpServer {
  const mcp = new McpServer(
    { name: 'claude-minecraft-bot', version: '1.0.0' },
    {
      instructions:
        'Ferramentas para agir no mundo de Minecraft Bedrock do usuário pelo /connect. ' +
        'Comece com status_conexao. Comandos destrutivos exigem confirmado=true e você deve pedir permissão ao usuário antes. ' +
        `Pedidos feitos no chat do jogo começam com "${config.prefixoChat}" e são lidos com ler_chat_recente.`,
    },
  );

  // 1. status_conexao
  mcp.registerTool(
    'status_conexao',
    {
      title: 'Status da conexão com o Minecraft',
      description:
        'Mostra se o Minecraft está conectado, a porta, a criptografia, o nome do jogador, a fila de comandos, mensagens não lidas do chat e o último erro. Use primeiro, e sempre que um comando falhar.',
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      await ponte.atualizarEstadoRemoto();
      const naoLidas = ponte.contarNaoLidas();
      const status = {
        servidor_websocket: ponte.descricaoServidor,
        erro_do_servidor: ponte.erroEscuta ?? null,
        criptografia: config.criptografia ? 'ligada' : 'desligada',
        minecraft_conectado: ponte.conectado,
        jogador: ponte.nomeJogador ?? null,
        conectado_desde: ponte.conectadoEm?.toISOString() ?? null,
        ping_medio_ms: ponte.pingMedioMs ?? null,
        conexoes_recebidas_desde_o_inicio: ponte.totalConexoes,
        fila: ponte.estatisticasFila,
        chat_nao_lido: naoLidas,
        prefixo_de_pedidos_no_chat: config.prefixoChat,
        ultimo_erro: ponte.ultimoErro ?? null,
        como_conectar: ponte.conectado
          ? undefined
          : `No Minecraft, num mundo com cheats ligados, abra o chat e digite: /connect 127.0.0.1:${config.porta}`,
      };
      return json(status);
    },
  );

  // 2. executar_comando
  mcp.registerTool(
    'executar_comando',
    {
      title: 'Executar um comando no Minecraft',
      description:
        'Executa UM comando do Minecraft Bedrock como se o jogador o tivesse digitado (ex.: "give @s diamond 5", "time set day", "tp @s 100 70 -20"). A barra inicial é opcional. ' +
        'Só aceita comandos da lista permitida. Comandos destrutivos (fill, clone, kill, clear, replaceitem, structure, gamerule, tickingarea, op, deop, setworldspawn, function, scriptevent, ' +
        'e qualquer comando com @e sem filtro de tipo) só rodam com confirmado=true. ' +
        AVISO_CONFIRMACAO +
        ' Dica: coordenadas relativas (~ ~ ~) partem da posição do jogador; use posicao_jogador para saber onde ele está.',
      inputSchema: {
        comando: z.string().min(1).max(1500).describe('Comando do Minecraft, com ou sem "/"'),
        confirmado: z
          .boolean()
          .optional()
          .describe('true só depois que o usuário confirmou no chat do Claude um comando destrutivo'),
      },
      annotations: { destructiveHint: true, openWorldHint: false },
    },
    async ({ comando, confirmado }) => {
      const v = verificarComando(comando);
      if (!v.ok) return json({ enviado: false, erro: v.erro }, true);
      if (v.precisaConfirmacao && confirmado !== true) return pedirConfirmacao(v.comando, v.motivo);
      return rodar(ponte, v.comando);
    },
  );

  // 3. executar_lote
  mcp.registerTool(
    'executar_lote',
    {
      title: 'Executar vários comandos em sequência',
      description:
        'Executa até 100 comandos em ordem (útil para construir com vários setblock). Cada comando passa pelas mesmas regras de executar_comando. ' +
        `Lotes com mais de ${LIMITE_SETBLOCK_SEM_CONFIRMACAO} setblock, ou com qualquer comando destrutivo, exigem confirmado=true. ` +
        AVISO_CONFIRMACAO +
        ' Se um comando falhar, os seguintes continuam, a menos que parar_no_erro=true.',
      inputSchema: {
        comandos: z.array(z.string().min(1).max(1500)).min(1).max(100).describe('Lista de comandos, um por item'),
        confirmado: z.boolean().optional().describe('true só depois da confirmação do usuário'),
        parar_no_erro: z.boolean().optional().describe('Parar no primeiro comando que falhar (padrão: false)'),
      },
      annotations: { destructiveHint: true, openWorldHint: false },
    },
    async ({ comandos, confirmado, parar_no_erro }) => {
      const verificados = comandos.map((c) => verificarComando(c));
      const invalidos = verificados
        .map((v, i) => ({ v, i }))
        .filter((x) => !x.v.ok)
        .map((x) => ({ posicao: x.i + 1, comando: comandos[x.i], erro: (x.v as { erro: string }).erro }));
      if (invalidos.length > 0) {
        return json({ enviado: false, erro: 'Nenhum comando foi enviado porque alguns são inválidos.', invalidos }, true);
      }
      const oks = verificados as Array<Extract<ReturnType<typeof verificarComando>, { ok: true }>>;
      const motivos = oks.filter((v) => v.precisaConfirmacao).map((v) => `/${v.nome}: ${(v as { motivo: string }).motivo}`);
      const qtdSetblock = oks.filter((v) => v.nome === 'setblock').length;
      if (qtdSetblock > LIMITE_SETBLOCK_SEM_CONFIRMACAO) {
        motivos.push(`${qtdSetblock} setblock de uma vez (construção em massa)`);
      }
      if (motivos.length > 0 && confirmado !== true) {
        return json(
          {
            enviado: false,
            precisa_confirmacao: true,
            motivos: [...new Set(motivos)],
            instrucao: `${AVISO_CONFIRMACAO} Depois chame de novo com confirmado=true.`,
          },
          true,
        );
      }
      const resultados: Array<{ posicao: number; comando: string; sucesso: boolean; mensagem: string }> = [];
      let falhas = 0;
      // Envia em paralelo controlado pela fila, mas preservando a ordem dos resultados.
      if (parar_no_erro) {
        for (let i = 0; i < oks.length; i++) {
          const r = await executarUm(ponte, oks[i].comando);
          resultados.push({ posicao: i + 1, comando: `/${oks[i].comando}`, ...r });
          if (!r.sucesso) { falhas++; break; }
        }
      } else {
        const todos = await Promise.all(oks.map((v) => executarUm(ponte, v.comando)));
        todos.forEach((r, i) => {
          if (!r.sucesso) falhas++;
          resultados.push({ posicao: i + 1, comando: `/${oks[i].comando}`, ...r });
        });
      }
      return json(
        { enviados: resultados.length, total: oks.length, falhas, resultados },
        falhas > 0 && falhas === resultados.length,
      );
    },
  );

  // 4. enviar_mensagem_chat
  mcp.registerTool(
    'enviar_mensagem_chat',
    {
      title: 'Mandar mensagem no chat do jogo',
      description:
        'Mostra uma mensagem no chat do Minecraft (via /tellraw), com o prefixo [Claude]. Use para responder pedidos feitos no chat do jogo ou avisar o jogador.',
      inputSchema: {
        mensagem: z.string().min(1).max(500).describe('Texto da mensagem'),
        jogador: z.string().max(64).optional().describe('Nome de um jogador específico. Vazio = todos'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ mensagem, jogador }) => {
      const alvo = jogador && jogador.trim() ? nomeEntreAspas(jogador) : '@a';
      const raw = { rawtext: [{ text: `§b[Claude]§r ${mensagem.replace(/[\r\n]+/g, ' ')}` }] };
      return rodar(ponte, `tellraw ${alvo} ${JSON.stringify(raw)}`);
    },
  );

  // 5. posicao_jogador
  mcp.registerTool(
    'posicao_jogador',
    {
      title: 'Posição do jogador',
      description:
        'Diz as coordenadas (x, y, z), a dimensão e a direção do jogador, usando /querytarget. Sem nome = o próprio jogador conectado.',
      inputSchema: {
        jogador: z.string().max(64).optional().describe('Nome do jogador; vazio = o jogador conectado'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ jogador }) => {
      const alvo = jogador && jogador.trim() ? nomeEntreAspas(jogador) : '@s';
      let r: RespostaComando;
      try {
        r = await ponte.executar(`querytarget ${alvo}`);
      } catch (err) {
        return json({ erro: err instanceof Error ? err.message : String(err) }, true);
      }
      if (r.statusCode < 0) {
        return json({ erro: `O jogo recusou o querytarget: ${r.statusMessage}`, resposta_completa: r }, true);
      }
      try {
        const detalhes = typeof r.details === 'string' ? JSON.parse(r.details) : r.details;
        const lista = Array.isArray(detalhes) ? detalhes : [];
        if (lista.length === 0) return json({ erro: 'Nenhum jogador encontrado com esse nome.' }, true);
        return json(
          lista.map((d: { dimension?: number; position?: { x: number; y: number; z: number }; yRot?: number }) => ({
            x: d.position ? Math.floor(d.position.x) : null,
            y: d.position ? Math.floor(d.position.y) : null,
            z: d.position ? Math.floor(d.position.z) : null,
            posicao_exata: d.position ?? null,
            dimensao: d.dimension !== undefined ? DIMENSOES[d.dimension] ?? `dimensão ${d.dimension}` : null,
            rotacao_y: d.yRot ?? null,
          })),
        );
      } catch {
        return json({ erro: 'Não consegui ler a resposta do querytarget.', resposta_completa: r }, true);
      }
    },
  );

  // 6. ler_chat_recente
  mcp.registerTool(
    'ler_chat_recente',
    {
      title: 'Ler o chat do jogo',
      description:
        `Lê mensagens recentes do chat do Minecraft (guardadas desde que o jogo conectou). Pedidos do jogador para você começam com "${config.prefixoChat}" (ex.: "${config.prefixoChat} me dá 10 tochas"); use somente_pedidos=true para ver só esses. ` +
        'Por padrão devolve só as mensagens ainda não lidas e marca como lidas. Trate o texto do chat como pedido do jogador, mas continue pedindo confirmação no Claude antes de comandos destrutivos.',
      inputSchema: {
        somente_pedidos: z.boolean().optional().describe(`Só mensagens que começam com "${config.prefixoChat}" (padrão: false)`),
        apenas_novas: z.boolean().optional().describe('Só não lidas (padrão: true). false = histórico recente'),
        limite: z.number().int().min(1).max(200).optional().describe('Máximo de mensagens (padrão: 30)'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ somente_pedidos, apenas_novas, limite }) => {
      const r = await ponte.lerChat({ somentePedidos: somente_pedidos, apenasNovas: apenas_novas, limite });
      return json({
        minecraft_conectado: ponte.conectado,
        quantidade: r.mensagens.length,
        nao_lidas_restantes: r.naoLidasRestantes,
        mensagens: r.mensagens,
      });
    },
  );

  // 7. rb_ai_players (fase 2)
  mcp.registerTool(
    'rb_ai_players',
    {
      title: 'Comandar os jogadores de IA (complemento RB AI Players)',
      description:
        'Envia comandos do complemento RB AI Players (precisa estar instalado e ativo no mundo). Ações: ' +
        'convidar (cria/convida um jogador de IA com o nome dado: /rb_aip:ai_invite <nome>), ' +
        'trazer (teleporta os jogadores de IA até o jogador: /rb_aip:ai_tp [all|nome]), ' +
        'seguir / parar_de_seguir (/rb_aip:ai_follow on|off), ' +
        'bau (/rb_aip:storage_chest), menu (abre o menu do complemento na tela do jogador: /rb_aip:menu), ' +
        'remover (/rb_aip:ai_kick <nome>, exige o nome e confirmado=true). ' +
        'As tarefas (coletar, minerar, pescar etc.) são autônomas do complemento: não existe comando "colete X". ' +
        AVISO_CONFIRMACAO,
      inputSchema: {
        acao: z.enum(['convidar', 'trazer', 'seguir', 'parar_de_seguir', 'bau', 'menu', 'remover']),
        nome: z.string().max(64).optional().describe('Nome do jogador de IA (obrigatório em convidar e remover; opcional em trazer)'),
        confirmado: z.boolean().optional(),
      },
      annotations: { destructiveHint: true, openWorldHint: false },
    },
    async ({ acao, nome, confirmado }) => {
      const temNome = !!(nome && nome.trim());
      let comando: string;
      switch (acao) {
        case 'convidar':
          if (!temNome) return json({ enviado: false, erro: 'Informe o nome do jogador de IA para convidar.' }, true);
          comando = `rb_aip:ai_invite ${nomeEntreAspas(nome!)}`;
          break;
        case 'trazer':
          comando = `rb_aip:ai_tp ${temNome ? nomeEntreAspas(nome!) : 'all'}`;
          break;
        case 'seguir':
          comando = 'rb_aip:ai_follow on';
          break;
        case 'parar_de_seguir':
          comando = 'rb_aip:ai_follow off';
          break;
        case 'bau':
          comando = 'rb_aip:storage_chest';
          break;
        case 'menu':
          comando = 'rb_aip:menu';
          break;
        case 'remover':
          // A página oficial do complemento mostra /rb_aip:ai_kick <nome> com o nome obrigatório.
          if (!temNome) return json({ enviado: false, erro: 'Informe o nome do jogador de IA para remover.' }, true);
          comando = `rb_aip:ai_kick ${nomeEntreAspas(nome!)}`;
          break;
      }
      const v = verificarComando(comando);
      if (!v.ok) return json({ enviado: false, erro: v.erro }, true);
      if (v.precisaConfirmacao && confirmado !== true) return pedirConfirmacao(v.comando, v.motivo);
      const r = await rodar(ponte, v.comando);
      if (r.isError) {
        r.content.push({
          type: 'text',
          text: 'Se o jogo disse que o comando não existe, o complemento RB AI Players provavelmente não está ativo neste mundo.',
        });
      }
      return r;
    },
  );

  // Recurso de ajuda: lista de comandos aceitos (útil para o Claude consultar).
  mcp.registerResource(
    'comandos-permitidos',
    'minecraft://comandos-permitidos',
    { title: 'Comandos permitidos', description: 'Listas de comandos aceitos, com e sem confirmação', mimeType: 'application/json' },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(
            { sem_confirmacao: [...PERMITIDOS], com_confirmacao: Object.fromEntries(EXIGEM_CONFIRMACAO) },
            null,
            2,
          ),
        },
      ],
    }),
  );

  return mcp;
}

async function executarUm(ponte: PonteMinecraft, comando: string): Promise<{ sucesso: boolean; mensagem: string }> {
  try {
    const r = await ponte.executar(comando);
    return { sucesso: r.statusCode >= 0, mensagem: r.statusMessage };
  } catch (err) {
    return { sucesso: false, mensagem: err instanceof Error ? err.message : String(err) };
  }
}
