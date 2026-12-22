// Testes: regras de segurança, fila, e integração completa
// (cliente MCP de verdade -> servidor MCP -> WebSocket -> Minecraft falso).

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { MinecraftFalso, esperar, esperarAte } from './minecraft-falso.mjs';
import { verificarComando, tokenizar } from '../dist/safety.js';
import { FilaComandos } from '../dist/queue.js';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRADA = path.join(RAIZ, 'dist', 'index.js');

function portaLivre() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

function dados(resultado) {
  return JSON.parse(resultado.content[0].text);
}

describe('regras de segurança', () => {
  test('comando permitido passa sem confirmação', () => {
    const v = verificarComando('/give @s diamond 5');
    assert.equal(v.ok, true);
    assert.equal(v.precisaConfirmacao, false);
    assert.equal(v.comando, 'give @s diamond 5');
  });
  test('fill, kill, clear, gamerule, structure, tickingarea, op exigem confirmação', () => {
    for (const c of ['fill ~ ~ ~ ~5 ~5 ~5 stone', 'kill @s', 'clear @s', 'gamerule keepinventory true', 'structure load casa ~ ~ ~', 'tickingarea add circle ~ ~ ~ 4', 'op Steve', 'deop Steve']) {
      const v = verificarComando(c);
      assert.equal(v.ok, true, c);
      assert.equal(v.precisaConfirmacao, true, c);
    }
  });
  test('bloqueados e desconhecidos são recusados', () => {
    assert.equal(verificarComando('connect localhost:1234').ok, false);
    assert.equal(verificarComando('wsserver localhost:1234').ok, false);
    assert.equal(verificarComando('closewebsocket').ok, false);
    assert.equal(verificarComando('comandoinventado 1 2').ok, false);
    assert.equal(verificarComando('outroaddon:fazer').ok, false);
    assert.equal(verificarComando('rb_aip:inventado').ok, false);
    assert.equal(verificarComando('say oi\nkill @e').ok, false);
  });
  test('execute verifica o comando depois de "run"', () => {
    const a = verificarComando('execute as @s at @s run kill @e[type=zombie,r=10]');
    assert.equal(a.ok, true);
    assert.equal(a.precisaConfirmacao, true);
    const b = verificarComando('execute as @s run connect x:1');
    assert.equal(b.ok, false);
    const c = verificarComando('execute as @s at @s run setblock ~ ~-1 ~ glass');
    assert.equal(c.ok, true);
    assert.equal(c.precisaConfirmacao, false);
  });
  test('@e sem filtro de tipo exige confirmação; com type= não', () => {
    assert.equal(verificarComando('tp @e ~ ~ ~').precisaConfirmacao, true);
    assert.equal(verificarComando('tp @e[r=5] ~ ~ ~').precisaConfirmacao, true);
    assert.equal(verificarComando('tp @e[type=!player] ~ ~ ~').precisaConfirmacao, true);
    assert.equal(verificarComando('effect @e[type=cow,r=10] speed 10').precisaConfirmacao, false);
  });
  test('revisão: tentativas de contornar as regras', () => {
    // negação com espaços e name=! não contam como filtro
    assert.equal(verificarComando('tp @e[type= !player] ~ -100 ~').precisaConfirmacao, true);
    assert.equal(verificarComando('tp @e[type = !player] ~ -100 ~').precisaConfirmacao, true);
    assert.equal(verificarComando('tp @e[name=!Rex] ~ -100 ~').precisaConfirmacao, true);
    assert.equal(verificarComando('tp @e[scores={type=1}] ~ -100 ~').precisaConfirmacao, true);
    assert.equal(verificarComando('tp @e[r=5, type=cow] ~ ~ ~').precisaConfirmacao, false);
    assert.equal(verificarComando('tp @e[name="Rex"] ~ ~ ~').precisaConfirmacao, false);
    // "run" escondido em aspas/colchetes desbalanceados é recusado
    assert.equal(verificarComando('execute as "a\\" run kill @e[type=cow]').ok, false);
    assert.equal(verificarComando('execute as @s[scores={a=1] run kill @e[type=cow]').ok, false);
    assert.equal(verificarComando('execute as "a\\" run kill @e[type=cow] " run say oi').ok, false);
    // maiúsculas, barras e espaços não escapam
    assert.equal(verificarComando('  //KILL @s').precisaConfirmacao, true);
    assert.equal(verificarComando('execute as @s RUN fill ~ ~ ~ ~ ~ ~ air').precisaConfirmacao, true);
    assert.equal(verificarComando('CONNECT 127.0.0.1:1').ok, false);
    assert.equal(verificarComando('execute run wsserver x').ok, false);
    // namespace com dois-pontos extras
    assert.equal(verificarComando('rb_aip:menu:kill').ok, false);
    assert.equal(verificarComando('minecraft:kill @s').ok, false);
  });
  test('rb_aip confirmados', () => {
    assert.equal(verificarComando('/rb_aip:ai_invite "Bob"').precisaConfirmacao, false);
    assert.equal(verificarComando('rb_aip:ai_follow on').precisaConfirmacao, false);
    assert.equal(verificarComando('rb_aip:ai_kick').precisaConfirmacao, true);
  });
  test('tokenizador respeita aspas e colchetes', () => {
    assert.deepEqual(tokenizar('tellraw @a[r=5, tag=x] {"rawtext":[{"text":"a run b"}]}'), [
      'tellraw', '@a[r=5, tag=x]', '{"rawtext":[{"text":"a run b"}]}',
    ]);
    assert.deepEqual(tokenizar('say "ola mundo" fim'), ['say', '"ola mundo"', 'fim']);
  });
});

describe('fila de comandos', () => {
  test('respeita o limite de simultâneos e recusa quando lota', async () => {
    const fila = new FilaComandos(3, 5);
    let agora = 0, maximo = 0;
    const tarefa = () => fila.executar(async () => {
      agora++; maximo = Math.max(maximo, agora);
      await esperar(20);
      agora--;
      return 1;
    });
    const promessas = Array.from({ length: 8 }, tarefa);
    await assert.rejects(tarefa(), /fila de comandos está cheia/);
    await Promise.all(promessas);
    assert.equal(maximo, 3);
    assert.equal(fila.totalExecutados, 8);
  });
});

describe('integração MCP + WebSocket com Minecraft falso (criptografia ligada)', () => {
  let porta, cliente, transporte, mc;

  before(async () => {
    porta = await portaLivre();
    transporte = new StdioClientTransport({
      command: process.execPath,
      args: [ENTRADA],
      env: { ...process.env, MC_PORTA: String(porta), MC_MAX_SIMULTANEOS: '4' },
      stderr: 'pipe',
    });
    cliente = new Client({ name: 'teste', version: '1.0.0' });
    await cliente.connect(transporte);
  });

  after(async () => {
    mc?.fechar();
    await cliente?.close();
  });

  test('lista as 7 ferramentas', async () => {
    const { tools } = await cliente.listTools();
    const nomes = tools.map((t) => t.name).sort();
    assert.deepEqual(nomes, [
      'enviar_mensagem_chat', 'executar_comando', 'executar_lote', 'ler_chat_recente',
      'posicao_jogador', 'rb_ai_players', 'status_conexao',
    ]);
    console.log('  ferramentas:', nomes.join(', '));
  });

  test('sem jogo conectado: status e erro em português', async () => {
    const s = dados(await cliente.callTool({ name: 'status_conexao', arguments: {} }));
    assert.equal(s.minecraft_conectado, false);
    assert.match(s.servidor_websocket, /escutando em 127\.0\.0\.1/);
    assert.match(s.como_conectar, new RegExp(`/connect 127.0.0.1:${porta}`));
    const r = await cliente.callTool({ name: 'executar_comando', arguments: { comando: 'time set day' } });
    assert.equal(r.isError, true);
    assert.match(dados(r).erro, /não está conectado/);
  });

  test('o jogo conecta, troca chaves e assina PlayerMessage', async () => {
    mc = new MinecraftFalso({ porta, criptografia: true, atrasoMs: 30 });
    await mc.conectar();
    await esperarAte(async () => dados(await cliente.callTool({ name: 'status_conexao', arguments: {} })).jogador === 'Steve');
    assert.equal(mc.trocouChaves, true);
    assert.ok(mc.inscricoes.includes('PlayerMessage'), `inscrições: ${mc.inscricoes}`);
    const s = dados(await cliente.callTool({ name: 'status_conexao', arguments: {} }));
    console.log('  status:', JSON.stringify({ conectado: s.minecraft_conectado, jogador: s.jogador, criptografia: s.criptografia }));
  });

  test('executar_comando envia commandRequest e devolve commandResponse', async () => {
    const r = await cliente.callTool({ name: 'executar_comando', arguments: { comando: '/time set day' } });
    const d = dados(r);
    assert.equal(d.sucesso, true);
    assert.ok(mc.comandos.includes('time set day'));
  });

  test('erro do jogo (statusCode negativo) volta como isError', async () => {
    // "comandoquefalha" não está na lista, então testamos via rb_aip:storage_chest que o falso recusa
    const r = await cliente.callTool({ name: 'rb_ai_players', arguments: { acao: 'bau' } });
    assert.equal(r.isError, true);
    assert.match(r.content[1].text, /RB AI Players/);
  });

  test('destrutivo sem confirmado NÃO é enviado; com confirmado é', async () => {
    const antes = mc.comandos.length;
    const r1 = await cliente.callTool({ name: 'executar_comando', arguments: { comando: 'fill ~ ~ ~ ~3 ~3 ~3 glass' } });
    const d1 = dados(r1);
    assert.equal(d1.precisa_confirmacao, true);
    assert.equal(mc.comandos.length, antes);
    const r2 = await cliente.callTool({ name: 'executar_comando', arguments: { comando: 'fill ~ ~ ~ ~3 ~3 ~3 glass', confirmado: true } });
    assert.equal(dados(r2).sucesso, true);
    assert.ok(mc.comandos.includes('fill ~ ~ ~ ~3 ~3 ~3 glass'));
  });

  test('bloqueado nunca chega ao jogo', async () => {
    const antes = mc.comandos.length;
    const r = await cliente.callTool({ name: 'executar_comando', arguments: { comando: 'connect localhost:1', confirmado: true } });
    assert.equal(r.isError, true);
    assert.equal(mc.comandos.length, antes);
  });

  test('posicao_jogador lê querytarget', async () => {
    const d = dados(await cliente.callTool({ name: 'posicao_jogador', arguments: {} }));
    assert.deepEqual({ x: d[0].x, y: d[0].y, z: d[0].z, dim: d[0].dimensao }, { x: 12, y: 64, z: -31, dim: 'Superfície (overworld)' });
    assert.ok(mc.comandos.includes('querytarget @s'));
  });

  test('pedido pelo chat com !claude: guardado, confirmado no jogo e lido pelo Claude', async () => {
    mc.falarNoChat('oi pessoal');
    mc.falarNoChat('!claude me dá 10 tochas');
    await esperarAte(() => mc.comandos.some((c) => c.startsWith('tellraw "Steve"')));
    const d = dados(await cliente.callTool({ name: 'ler_chat_recente', arguments: { somente_pedidos: true } }));
    assert.equal(d.quantidade, 1);
    assert.equal(d.mensagens[0].textoPedido, 'me dá 10 tochas');
    const todos = dados(await cliente.callTool({ name: 'ler_chat_recente', arguments: { apenas_novas: false } }));
    assert.equal(todos.quantidade, 2);
  });

  test('enviar_mensagem_chat usa tellraw', async () => {
    await cliente.callTool({ name: 'enviar_mensagem_chat', arguments: { mensagem: 'Pronto!' } });
    assert.ok(mc.comandos.some((c) => c.startsWith('tellraw @a ') && c.includes('Pronto!')));
  });

  test('rb_ai_players monta só comandos /rb_aip: confirmados', async () => {
    await cliente.callTool({ name: 'rb_ai_players', arguments: { acao: 'convidar', nome: 'Bob' } });
    await cliente.callTool({ name: 'rb_ai_players', arguments: { acao: 'trazer' } });
    await cliente.callTool({ name: 'rb_ai_players', arguments: { acao: 'seguir' } });
    assert.ok(mc.comandos.includes('rb_aip:ai_invite "Bob"'));
    assert.ok(mc.comandos.includes('rb_aip:ai_tp all'));
    assert.ok(mc.comandos.includes('rb_aip:ai_follow on'));
    const antes = mc.comandos.length;
    const semNome = await cliente.callTool({ name: 'rb_ai_players', arguments: { acao: 'remover', confirmado: true } });
    assert.equal(semNome.isError, true);
    assert.ok(!mc.comandos.some((c) => c === 'rb_aip:ai_kick'));
    const r = dados(await cliente.callTool({ name: 'rb_ai_players', arguments: { acao: 'remover', nome: 'Bob' } }));
    assert.equal(r.precisa_confirmacao, true);
    assert.equal(mc.comandos.length, antes);
  });

  test('executar_lote: 40 comandos respeitam o limite de 4 simultâneos', async () => {
    mc.maxEmVoo = 0;
    const comandos = Array.from({ length: 40 }, (_, i) => `setblock ~${i} ~ ~ stone`);
    const d = dados(await cliente.callTool({ name: 'executar_lote', arguments: { comandos } }));
    assert.equal(d.enviados, 40);
    assert.equal(d.falhas, 0);
    assert.ok(mc.maxEmVoo <= 4, `máximo em voo: ${mc.maxEmVoo}`);
    console.log(`  lote de 40: máximo simultâneo visto pelo jogo = ${mc.maxEmVoo}`);
  });

  test('executar_lote: mais de 64 setblock pede confirmação; inválido barra o lote todo', async () => {
    const muitos = Array.from({ length: 70 }, (_, i) => `setblock ~${i} ~ ~ stone`);
    assert.equal(dados(await cliente.callTool({ name: 'executar_lote', arguments: { comandos: muitos } })).precisa_confirmacao, true);
    const antes = mc.comandos.length;
    const r = dados(await cliente.callTool({ name: 'executar_lote', arguments: { comandos: ['say a', 'wsserver x:1'] } }));
    assert.equal(r.enviado, false);
    assert.equal(mc.comandos.length, antes);
  });

  test('desconexão do jogo é detectada', async () => {
    mc.fechar();
    await esperarAte(async () => dados(await cliente.callTool({ name: 'status_conexao', arguments: {} })).minecraft_conectado === false);
  });
});


describe('duas cópias ao mesmo tempo (local + remota do Claude Desktop)', () => {
  test('a segunda cópia repassa para a primeira e assume a porta quando a primeira fecha', async () => {
    const porta = await portaLivre();
    const abrir = async () => {
      const transporte = new StdioClientTransport({
        command: process.execPath, args: [ENTRADA], env: { ...process.env, MC_PORTA: String(porta) }, stderr: 'pipe',
      });
      const cliente = new Client({ name: 'teste', version: '1.0.0' });
      await cliente.connect(transporte);
      return cliente;
    };
    const status = async (c) => dados(await c.callTool({ name: 'status_conexao', arguments: {} }));

    const primeira = await abrir();
    assert.match((await status(primeira)).servidor_websocket, /escutando em/);
    const segunda = await abrir();
    await esperarAte(async () => /repassando/.test((await status(segunda)).servidor_websocket));

    const mc = new MinecraftFalso({ porta, criptografia: true });
    await mc.conectar();
    await esperarAte(async () => (await status(segunda)).jogador === 'Steve');
    const s2 = await status(segunda);
    assert.equal(s2.minecraft_conectado, true);
    assert.equal(s2.erro_do_servidor, null);

    const r = dados(await segunda.callTool({ name: 'executar_comando', arguments: { comando: 'time set night' } }));
    assert.equal(r.sucesso, true);
    assert.ok(mc.comandos.includes('time set night'));
    const pos = dados(await segunda.callTool({ name: 'posicao_jogador', arguments: {} }));
    assert.equal(pos[0].x, 12);

    mc.falarNoChat('!claude oi da segunda');
    await esperarAte(async () => (await status(segunda)).chat_nao_lido.pedidos === 1);
    const chat = dados(await segunda.callTool({ name: 'ler_chat_recente', arguments: { somente_pedidos: true } }));
    assert.equal(chat.mensagens[0].textoPedido, 'oi da segunda');

    // A primeira fecha: a segunda assume a porta e o jogo reconecta nela.
    mc.fechar();
    await primeira.close();
    await esperarAte(async () => /escutando em/.test((await status(segunda)).servidor_websocket), 15000);
    const mc2 = new MinecraftFalso({ porta, criptografia: true });
    await mc2.conectar();
    await esperarAte(async () => (await status(segunda)).minecraft_conectado === true);
    const r2 = dados(await segunda.callTool({ name: 'executar_comando', arguments: { comando: 'time set day' } }));
    assert.equal(r2.sucesso, true);
    assert.ok(mc2.comandos.includes('time set day'));
    console.log('  repasse e troca de principal OK');
    mc2.fechar();
    await segunda.close();
  });
});

describe('outros cenários', () => {
  test('criptografia desligada (MC_CRIPTOGRAFIA=desligada) + modo de teste do .bat', async () => {
    const porta = await portaLivre();
    const proc = spawn(process.execPath, [ENTRADA, '--somente-websocket'], {
      env: { ...process.env, MC_PORTA: String(porta), MC_CRIPTOGRAFIA: 'desligada' },
    });
    let saida = '';
    proc.stdout.on('data', (d) => { saida += d; });
    try {
      await esperarAte(() => saida.includes('Aguardando conexão'));
      const mc = new MinecraftFalso({ porta, criptografia: false });
      await mc.conectar();
      await esperarAte(() => saida.includes('SUCESSO'));
      await esperarAte(() => mc.comandos.some((c) => c.startsWith('tellraw @a')));
      mc.falarNoChat('!claude teste');
      await esperarAte(() => saida.includes('pedido para o Claude'));
      assert.equal(mc.trocouChaves, false);
      mc.fechar();
      console.log(saida.split('\n').map((l) => '    | ' + l).join('\n'));
    } finally {
      proc.kill('SIGINT');
    }
  });

  test('jogo que não responde à criptografia gera aviso no status', async () => {
    const porta = await portaLivre();
    const transporte = new StdioClientTransport({
      command: process.execPath, args: [ENTRADA],
      env: { ...process.env, MC_PORTA: String(porta), MC_TIMEOUT_MS: '1000' }, stderr: 'pipe',
    });
    const cliente = new Client({ name: 'teste', version: '1.0.0' });
    await cliente.connect(transporte);
    const mc = new MinecraftFalso({ porta, criptografia: false });
    await mc.conectar();
    await esperar(3500);
    const s = dados(await cliente.callTool({ name: 'status_conexao', arguments: {} }));
    assert.equal(s.minecraft_conectado, false);
    assert.match(s.ultimo_erro, /criptografia|Erro interno/);
    console.log('  ultimo_erro:', s.ultimo_erro);
    mc.fechar();
    await cliente.close();
  });

  test('porta ocupada: MCP continua de pé e explica no status', async () => {
    const porta = await portaLivre();
    const ocupante = net.createServer().listen(porta, '127.0.0.1');
    await new Promise((r) => ocupante.once('listening', r));
    const transporte = new StdioClientTransport({
      command: process.execPath, args: [ENTRADA], env: { ...process.env, MC_PORTA: String(porta) }, stderr: 'pipe',
    });
    const cliente = new Client({ name: 'teste', version: '1.0.0' });
    await cliente.connect(transporte);
    const s = dados(await cliente.callTool({ name: 'status_conexao', arguments: {} }));
    assert.match(s.erro_do_servidor, /já está em uso/);
    await cliente.close();
    ocupante.close();
  });

  test('servidor não aceita conexão por IP de rede (só 127.0.0.1)', async (t) => {
    const ip = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
    if (!ip) return t.skip('sem IP de rede nesta máquina');
    const porta = await portaLivre();
    const proc = spawn(process.execPath, [ENTRADA, '--somente-websocket'], { env: { ...process.env, MC_PORTA: String(porta) } });
    let saida = '';
    proc.stdout.on('data', (d) => { saida += d; });
    try {
      await esperarAte(() => saida.includes('Aguardando conexão'));
      const mc = new MinecraftFalso({ porta, host: ip });
      await assert.rejects(mc.conectar(), /ECONNREFUSED/);
      console.log(`  conexão por ${ip}:${porta} recusada, como esperado`);
    } finally {
      proc.kill('SIGINT');
    }
  });
});
