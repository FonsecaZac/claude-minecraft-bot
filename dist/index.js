#!/usr/bin/env node
// Ponto de entrada.
//   node dist/index.js                      -> servidor MCP (usado pelo Claude Desktop)
//   node dist/index.js --somente-websocket  -> só o WebSocket, para testar a conexão com o jogo
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { carregarConfig } from './config.js';
import { PonteMinecraft } from './bridge.js';
import { criarServidorMcp } from './tools.js';
const config = carregarConfig();
function hora() {
    return new Date().toLocaleTimeString('pt-BR', { hour12: false });
}
async function modoTeste() {
    const log = (msg) => console.log(`[${hora()}] ${msg}`);
    const ponte = new PonteMinecraft(config, log);
    process.on('unhandledRejection', (r) => ponte.registrarErroInterno(r));
    ponte.aoConectar = async (nome) => {
        log('==============================================');
        log(` SUCESSO! O Minecraft conectou${nome ? ` (jogador: ${nome})` : ''}.`);
        log('==============================================');
        try {
            const r = await ponte.executar(`tellraw @a ${JSON.stringify({ rawtext: [{ text: '§a[Claude] Conexão de teste OK! Pode fechar a janela de teste e usar o Claude Desktop.' }] })}`);
            log(r.statusCode >= 0 ? 'Mensagem de teste enviada ao chat do jogo.' : `O jogo respondeu com erro ao tellraw: ${r.statusMessage}`);
            const q = await ponte.executar('querytarget @s');
            if (q.statusCode >= 0)
                log(`Posição lida com querytarget: ${String(q.details)}`);
        }
        catch (err) {
            log(`Falha ao mandar comando de teste: ${err instanceof Error ? err.message : String(err)}`);
        }
        log(`Escreva no chat do jogo algo começando com "${config.prefixoChat}" para ver aparecer aqui.`);
    };
    ponte.aoDesconectar = () => log('O jogo desconectou. Digite /connect de novo para reconectar.');
    ponte.aoMensagem = (m) => log(`Chat <${m.jogador}> ${m.mensagem}${m.pedido ? '   <- pedido para o Claude' : ''}`);
    await ponte.iniciar();
    if (!ponte.escutando) {
        log('Não foi possível iniciar. Veja a mensagem acima.');
        process.exitCode = 1;
        return;
    }
    log('');
    log('Agora, no Minecraft (na CÓPIA do mundo, com cheats ligados), abra o chat e digite:');
    log(`    /connect 127.0.0.1:${config.porta}`);
    log('Aguardando conexão... (Ctrl+C para sair)');
    setTimeout(() => {
        if (!ponte.conectado && ponte.totalConexoes === 0) {
            log('Ainda nenhuma conexão. Se o jogo mostrou erro ou nada aconteceu, veja "Solução de problemas" no LEIA-ME.');
        }
    }, 60000).unref();
    const sair = async () => {
        log('Encerrando...');
        await ponte.parar();
        process.exit(0);
    };
    process.on('SIGINT', sair);
    process.on('SIGTERM', sair);
}
async function modoMcp() {
    // No modo MCP, a saída padrão (stdout) é do protocolo. Todo log vai para stderr,
    // que o Claude Desktop grava em %APPDATA%\Claude\logs\mcp-server-minecraft.log
    const log = (msg) => process.stderr.write(`[${new Date().toISOString()}] ${msg}\n`);
    console.log = (...args) => log(args.map(String).join(' '));
    console.info = console.log;
    console.warn = console.log;
    const ponte = new PonteMinecraft(config, log);
    process.on('unhandledRejection', (r) => ponte.registrarErroInterno(r));
    process.on('uncaughtException', (e) => ponte.registrarErroInterno(e));
    await ponte.iniciar(); // se a porta estiver ocupada, segue rodando e o status explica
    const mcp = criarServidorMcp(ponte, config);
    const transporte = new StdioServerTransport();
    let encerrando = false;
    const encerrar = async () => {
        if (encerrando)
            return;
        encerrando = true;
        log('Encerrando servidor MCP.');
        await ponte.parar();
        process.exit(0);
    };
    mcp.server.onclose = encerrar;
    process.stdin.on('end', encerrar);
    process.on('SIGINT', encerrar);
    process.on('SIGTERM', encerrar);
    await mcp.connect(transporte);
    log('Servidor MCP pronto (stdio).');
}
if (config.somenteWebSocket) {
    modoTeste().catch((e) => {
        console.error(e);
        process.exit(1);
    });
}
else {
    modoMcp().catch((e) => {
        process.stderr.write(`Falha ao iniciar: ${e instanceof Error ? e.stack : String(e)}\n`);
        process.exit(1);
    });
}
