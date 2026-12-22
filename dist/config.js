// Configuração lida de variáveis de ambiente e da linha de comando.
// Tudo tem um padrão seguro; o usuário normalmente não precisa mudar nada.
function lerArg(nome) {
    const prefixo = `--${nome}=`;
    const achado = process.argv.find((a) => a.startsWith(prefixo));
    return achado ? achado.slice(prefixo.length) : undefined;
}
function lerNumero(valor, padrao, min, max) {
    if (valor === undefined || valor.trim() === '')
        return padrao;
    const n = Number(valor);
    if (!Number.isInteger(n) || n < min || n > max)
        return padrao;
    return n;
}
function lerBooleano(valor, padrao) {
    if (valor === undefined)
        return padrao;
    const v = valor.trim().toLowerCase();
    if (['0', 'false', 'nao', 'não', 'desligada', 'desligado', 'off', 'no'].includes(v))
        return false;
    if (['1', 'true', 'sim', 'ligada', 'ligado', 'on', 'yes'].includes(v))
        return true;
    return padrao;
}
export function carregarConfig() {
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
        somenteWebSocket: process.argv.includes('--somente-websocket'),
    };
}
