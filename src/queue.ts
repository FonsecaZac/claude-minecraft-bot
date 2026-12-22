// Fila simples com limite de tarefas simultâneas.
// O Minecraft aceita um número limitado de comandos pendentes por conexão (por volta de 100);
// ficamos bem abaixo disso para não receber "fila cheia" do jogo.

export class FilaCheiaError extends Error {
  constructor(max: number) {
    super(`A fila de comandos está cheia (${max} esperando). Aguarde alguns segundos e tente de novo, ou envie menos comandos de uma vez.`);
    this.name = 'FilaCheiaError';
  }
}

export class FilaComandos {
  private rodando = 0;
  private esperando: Array<() => void> = [];
  public totalExecutados = 0;

  constructor(private readonly maxSimultaneos: number, private readonly maxFila: number) {}

  get emExecucao(): number { return this.rodando; }
  get naFila(): number { return this.esperando.length; }

  async executar<T>(tarefa: () => Promise<T>): Promise<T> {
    if (this.rodando >= this.maxSimultaneos) {
      if (this.esperando.length >= this.maxFila) throw new FilaCheiaError(this.maxFila);
      // A vaga é passada diretamente por quem terminar (ver finally), sem decrementar.
      await new Promise<void>((resolve) => this.esperando.push(resolve));
    } else {
      this.rodando++;
    }
    try {
      return await tarefa();
    } finally {
      this.totalExecutados++;
      const proximo = this.esperando.shift();
      if (proximo) proximo();
      else this.rodando--;
    }
  }
}
