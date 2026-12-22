// Fila simples com limite de tarefas simultâneas.
// O Minecraft aceita um número limitado de comandos pendentes por conexão (por volta de 100);
// ficamos bem abaixo disso para não receber "fila cheia" do jogo.
export class FilaCheiaError extends Error {
    constructor(max) {
        super(`A fila de comandos está cheia (${max} esperando). Aguarde alguns segundos e tente de novo, ou envie menos comandos de uma vez.`);
        this.name = 'FilaCheiaError';
    }
}
export class FilaComandos {
    maxSimultaneos;
    maxFila;
    rodando = 0;
    esperando = [];
    totalExecutados = 0;
    constructor(maxSimultaneos, maxFila) {
        this.maxSimultaneos = maxSimultaneos;
        this.maxFila = maxFila;
    }
    get emExecucao() { return this.rodando; }
    get naFila() { return this.esperando.length; }
    async executar(tarefa) {
        if (this.rodando >= this.maxSimultaneos) {
            if (this.esperando.length >= this.maxFila)
                throw new FilaCheiaError(this.maxFila);
            // A vaga é passada diretamente por quem terminar (ver finally), sem decrementar.
            await new Promise((resolve) => this.esperando.push(resolve));
        }
        else {
            this.rodando++;
        }
        try {
            return await tarefa();
        }
        finally {
            this.totalExecutados++;
            const proximo = this.esperando.shift();
            if (proximo)
                proximo();
            else
                this.rodando--;
        }
    }
}
