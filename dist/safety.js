// Regras de segurança para os comandos enviados ao Minecraft.
// Três grupos: permitidos, permitidos só com confirmação, e bloqueados.
// Qualquer comando fora da lista é recusado.
/** Comandos que rodam sem confirmação. */
export const PERMITIDOS = new Set([
    // conversa e avisos
    'say', 'tell', 'msg', 'w', 'tellraw', 'me', 'title', 'titleraw',
    // itens, efeitos, experiência
    'give', 'effect', 'enchant', 'xp', 'loot',
    // movimento
    'tp', 'teleport', 'spreadplayers', 'ride',
    // mundo e ambiente
    'time', 'weather', 'toggledownfall', 'alwaysday', 'daylock', 'difficulty', 'gamemode',
    'spawnpoint', 'locate', 'fog',
    // construção pontual (um bloco por vez) e criaturas
    'setblock', 'summon',
    // sons, partículas, câmera, interface
    'playsound', 'stopsound', 'music', 'particle', 'camerashake', 'camera', 'playanimation',
    'hud', 'dialogue',
    // consultas (só leem)
    'querytarget', 'testfor', 'testforblock', 'testforblocks', 'list', 'help',
    'gettopsolidblock', 'getlocalplayername',
    // organização
    'tag', 'scoreboard',
    // composição (o comando depois de "run" também é verificado)
    'execute',
]);
/** Comandos que mudam muita coisa ou são difíceis de desfazer: exigem confirmado=true. */
export const EXIGEM_CONFIRMACAO = new Map([
    ['fill', 'preenche/substitui uma área inteira de blocos'],
    ['clone', 'copia por cima de uma área inteira de blocos'],
    ['kill', 'mata entidades ou o jogador (itens e mascotes podem ser perdidos)'],
    ['clear', 'apaga itens do inventário'],
    ['replaceitem', 'substitui itens no inventário ou em baús'],
    ['structure', 'carrega/apaga estruturas salvas e pode sobrescrever áreas'],
    ['gamerule', 'muda regras do mundo'],
    ['tickingarea', 'cria/remove áreas sempre carregadas'],
    ['op', 'muda permissões de jogadores'],
    ['deop', 'muda permissões de jogadores'],
    ['setworldspawn', 'muda o ponto de nascimento do mundo'],
    ['clearspawnpoint', 'apaga o ponto de nascimento do jogador'],
    ['function', 'executa uma lista de comandos de um pacote'],
    ['schedule', 'agenda execução de funções'],
    ['scriptevent', 'manda um evento para scripts de complementos'],
    ['event', 'dispara eventos internos em entidades (pode transformar criaturas)'],
    ['damage', 'causa dano (pode matar)'],
    ['kick', 'expulsa jogador (expulsar a si mesmo fecha o mundo)'],
    ['inputpermission', 'pode travar movimento/câmera do jogador'],
    ['mobevent', 'liga/desliga eventos de criaturas no mundo'],
    ['reload', 'recarrega funções e scripts dos complementos'],
    ['setmaxplayers', 'muda o limite de jogadores'],
]);
/** Comandos nunca enviados pelo Claude. */
export const BLOQUEADOS = new Map([
    ['connect', 'o Claude não abre novas conexões WebSocket'],
    ['wsserver', 'o Claude não abre novas conexões WebSocket'],
    ['closewebsocket', 'fecharia a própria conexão; desconecte pelo jogo se quiser'],
    ['stop', 'comando de servidor dedicado'],
    ['save', 'comando de servidor dedicado'],
    ['allowlist', 'comando de servidor dedicado'],
    ['whitelist', 'comando de servidor dedicado'],
    ['permission', 'comando de servidor dedicado'],
    ['transfer', 'tiraria o jogador do mundo'],
]);
/**
 * Comandos do complemento RB AI Players confirmados no relatório 03 (página do CurseForge).
 * Valor = exige confirmação?
 */
export const RB_AIP_CONFIRMADOS = new Map([
    ['menu', false],
    ['ai_invite', false],
    ['ai_tp', false],
    ['ai_follow', false],
    ['storage_chest', false],
    ['ai_kick', true],
]);
export const TAMANHO_MAXIMO = 1500;
/** Num lote, mais que isso de setblock conta como "construção em massa" e exige confirmação. */
export const LIMITE_SETBLOCK_SEM_CONFIRMACAO = 64;
/** Divide a linha em palavras, respeitando aspas, colchetes e chaves. */
export function tokenizar(linha) {
    const tokens = [];
    let atual = '';
    let profundidade = 0;
    let aspas = false;
    for (let i = 0; i < linha.length; i++) {
        const c = linha[i];
        if (aspas) {
            atual += c;
            if (c === '\\' && i + 1 < linha.length) {
                atual += linha[++i];
            }
            else if (c === '"') {
                aspas = false;
            }
            continue;
        }
        if (c === '"') {
            aspas = true;
            atual += c;
            continue;
        }
        if (c === '[' || c === '{')
            profundidade++;
        if (c === ']' || c === '}')
            profundidade = Math.max(0, profundidade - 1);
        if (/\s/.test(c) && profundidade === 0) {
            if (atual) {
                tokens.push(atual);
                atual = '';
            }
            continue;
        }
        atual += c;
    }
    if (atual)
        tokens.push(atual);
    return tokens;
}
/** Remove a barra inicial e espaços. */
export function normalizar(comando) {
    return comando.trim().replace(/^\/+/, '').trim();
}
/** true se o comando usa @e sem filtrar por tipo (afeta todas as entidades carregadas). */
function usaTodasEntidades(linha) {
    const re = /@e(\[[^\]]*\])?/g;
    let m;
    while ((m = re.exec(linha)) !== null) {
        const filtro = m[1] ?? '';
        // type= ou name= como argumento do seletor (logo após "[" ou ","), sem negação "!" (com ou sem espaços).
        const temTipo = /(?:^|[[,])\s*type\s*=\s*(?![\s!])/.test(filtro);
        const temNome = /(?:^|[[,])\s*name\s*=\s*(?![\s!])/.test(filtro);
        if (!temTipo && !temNome)
            return true;
    }
    return false;
}
/** Verifica um comando. Não envia nada. */
export function verificarComando(entrada, profundidade = 0) {
    if (typeof entrada !== 'string')
        return { ok: false, erro: 'O comando precisa ser um texto.' };
    if (/[\r\n]/.test(entrada)) {
        return { ok: false, erro: 'Envie um comando por vez (sem quebras de linha). Para vários, use executar_lote.' };
    }
    const comando = normalizar(entrada);
    if (!comando)
        return { ok: false, erro: 'Comando vazio.' };
    if (comando.length > TAMANHO_MAXIMO) {
        return { ok: false, erro: `Comando longo demais (${comando.length} caracteres; máximo ${TAMANHO_MAXIMO}).` };
    }
    if (profundidade > 5)
        return { ok: false, erro: 'execute aninhado demais.' };
    const tokens = tokenizar(comando);
    const nome = tokens[0].toLowerCase();
    // Comandos com namespace (de complementos), ex.: rb_aip:ai_invite
    if (nome.includes(':')) {
        const partes = nome.split(':');
        const [ns, sub] = partes;
        if (partes.length !== 2 || ns !== 'rb_aip') {
            return {
                ok: false,
                erro: `Comando de complemento "${nome}" não está liberado. Só os comandos /rb_aip: confirmados do RB AI Players são aceitos.`,
            };
        }
        if (!RB_AIP_CONFIRMADOS.has(sub)) {
            return {
                ok: false,
                erro: `"/rb_aip:${sub}" não está na lista confirmada (${[...RB_AIP_CONFIRMADOS.keys()].join(', ')}).`,
            };
        }
        if (RB_AIP_CONFIRMADOS.get(sub)) {
            return { ok: true, comando, nome, precisaConfirmacao: true, motivo: 'remove um jogador de IA do mundo' };
        }
        return { ok: true, comando, nome, precisaConfirmacao: false };
    }
    if (BLOQUEADOS.has(nome)) {
        return { ok: false, erro: `/${nome} está bloqueado: ${BLOQUEADOS.get(nome)}.` };
    }
    let precisa = EXIGEM_CONFIRMACAO.get(nome);
    if (!precisa && !PERMITIDOS.has(nome)) {
        return {
            ok: false,
            erro: `/${nome} não está na lista de comandos permitidos. Permitidos sem confirmação: ${[...PERMITIDOS].join(', ')}. Com confirmação: ${[...EXIGEM_CONFIRMACAO.keys()].join(', ')}.`,
        };
    }
    // execute ... run <outro comando>: verificar o comando de dentro.
    if (nome === 'execute') {
        const idx = tokens.findIndex((t, i) => i > 0 && t.toLowerCase() === 'run');
        // Se a palavra "run" aparece em outro lugar (dentro de aspas, colchetes ou chaves desbalanceados),
        // o jogo pode interpretar o comando de forma diferente desta verificação: recusar por segurança.
        const prefixo = idx > 0 ? tokens.slice(1, idx) : tokens.slice(1);
        if (prefixo.some((t) => /\brun\b/i.test(t))) {
            return {
                ok: false,
                erro: 'execute ambíguo: a palavra "run" aparece dentro de aspas, colchetes ou chaves. Reescreva o comando sem isso.',
            };
        }
        if (idx > 0) {
            const interno = tokens.slice(idx + 1).join(' ');
            const v = verificarComando(interno, profundidade + 1);
            if (!v.ok)
                return { ok: false, erro: `Dentro do execute: ${v.erro}` };
            if (v.precisaConfirmacao)
                precisa = `execute rodando /${v.nome}: ${v.motivo}`;
        }
    }
    if (!precisa && usaTodasEntidades(comando)) {
        precisa = 'usa @e sem filtro de tipo, afetando TODAS as entidades carregadas (inclui mascotes e itens no chão)';
    }
    if (precisa)
        return { ok: true, comando, nome, precisaConfirmacao: true, motivo: precisa };
    return { ok: true, comando, nome, precisaConfirmacao: false };
}
/** Aspas para nomes de jogador/bot dentro de comandos. */
export function nomeEntreAspas(nome) {
    const limpo = nome.replace(/["\\\r\n]/g, '').trim();
    return `"${limpo}"`;
}
