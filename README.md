# Claude Minecraft Bot: o Claude agindo no seu mundo de Minecraft Bedrock

Com este programa, o **Claude Desktop** (o app do Claude no Windows) passa a agir no seu mundo de Minecraft Bedrock. Você pede em português e ele executa comandos no jogo: dar itens, teleportar, mudar a hora e o clima, construir bloco por bloco, mandar mensagens no chat, dizer onde você está e ler pedidos que você escreve no chat do jogo.

Tudo funciona pelo comando `/connect` do próprio Minecraft. O programa roda só no seu PC e **nunca mexe nos arquivos dos seus mundos**.

**Início rápido** (detalhes nos passos abaixo): instale o Node.js 22+, baixe o projeto, rode `instalar.bat`, abra uma **cópia** do mundo com cheats, peça ao jogo `/connect 127.0.0.1:19131` e converse com o Claude Desktop.

**Requisitos:** Windows, Minecraft Bedrock, Claude Desktop, Node.js 22 ou mais novo.

---

## O que ele faz e o que não faz

- **Faz:** executa comandos do jogo, como `/give`, `/tp`, `/time`, `/weather`, `/setblock` e `/summon`, com a mesma permissão que você teria digitando.
- **Não faz:** não aparece um "personagem do Claude" andando pelo mundo. Para ter companheiros que andam, coletam e seguem você, existe a **fase 2** com o complemento gratuito *RB AI Players* (veja mais abaixo). Nesse caso, o Claude dá as ordens a eles.
- **Comandos perigosos** (como `fill`, `kill`, `clear` e `gamerule`) só rodam depois que **você confirma** no chat do Claude.

---

## ⚠️ Antes de tudo, leia estes avisos

1. **Os cheats desativam as conquistas daquele mundo PARA SEMPRE**, mesmo que você desligue os cheats depois. O `/connect` só funciona com cheats ligados. Por isso, **use uma CÓPIA do mundo** para os testes.
2. **Faça backup** do mundo antes de começar (o passo 5 mostra como).
3. **Não ligue "APIs Beta" nem nenhum "Experimento"** no mundo. Este programa não precisa disso, e um mundo com experimentos nunca mais volta ao normal.
4. Se o seu mundo original **já** está com cheats ligados (por causa de algum complemento, por exemplo), o custo de usar o mundo real é menor. Mesmo assim, faça o backup.

---

## Passo 1: instalar o Node.js

1. Entre em **https://nodejs.org/** e baixe a versão **LTS** (precisa ser a 22 ou mais nova).
2. Instale com as opções padrão: Next, Next, Install.
3. Pronto. Você não precisa abrir o Node.js.

## Passo 2: baixar o projeto num lugar fixo

Escolha uma pasta que você não vai mover. Com o Git instalado:

```powershell
git clone https://github.com/FonsecaZac/claude-minecraft-bot.git
```

Sem Git: na página do repositório, clique em **Code** → **Download ZIP** e extraia o ZIP **inteiro**.

Se um dia você mover a pasta, rode o `instalar.bat` de novo.

## Passo 3: rodar o `instalar.bat`

1. **Feche o Claude Desktop por completo.** Clique com o botão direito no ícone do Claude perto do relógio do Windows e escolha "Sair".
2. Dê dois cliques em **`instalar.bat`**.
   - Se o Windows mostrar "O Windows protegeu o computador", é porque o arquivo veio da internet. Clique em "Mais informações" e depois em "Executar assim mesmo", só se o arquivo veio desta entrega.
3. O instalador confere o Node.js e baixa as bibliotecas (precisa de internet).
4. Quando ele perguntar **"Quer que eu configure o Claude Desktop automaticamente agora"**, aperte **S**.
   - Ele adiciona o servidor `minecraft` no arquivo de configuração do Claude Desktop e guarda uma **cópia de segurança** do arquivo antigo, com o mesmo nome terminado em `.backup-` mais a data e a hora (ex.: `claude_desktop_config.json.backup-20261220-153000`).

## Passo 4: conferir a configuração do Claude Desktop (manual, se preferir)

Se você apertou **S** no passo 3, pule para o passo 5.

O arquivo de configuração se chama `claude_desktop_config.json`. No Windows, ele fica em:

- **Instalação comum:** `%APPDATA%\Claude\claude_desktop_config.json`. Para abrir, cole esse caminho na barra de endereço do Explorador de Arquivos.
- Pelo app: menu do Claude → **Configurações** → **Desenvolvedor** → **Editar configuração** (Edit Config). Nas instalações MSIX (veja abaixo), esse botão pode abrir o arquivo que o app **não** lê; por isso prefira o configurador automático.
- **Atenção:** em algumas versões do Claude Desktop (instaladas pela Microsoft Store, pelo winget ou pelo instalador novo, que é um pacote "MSIX"), o app lê outro arquivo:
  `%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Roaming\Claude\claude_desktop_config.json`
  O configurador automático atualiza os dois, se existirem.

O trecho que precisa estar dentro do arquivo é este (também está em `claude_desktop_config.exemplo.json`):

```json
{
  "mcpServers": {
    "minecraft": {
      "command": "C:\\Program Files\\nodejs\\node.exe",
      "args": [
        "C:\\Users\\SEU_USUARIO\\Documents\\claude-minecraft-bot\\dist\\index.js"
      ],
      "env": {
        "MC_PORTA": "19131"
      }
    }
  }
}
```

- Troque `SEU_USUARIO` pelo seu usuário do Windows, ou use o caminho real da pasta do programa.
- No JSON, cada `\` do caminho precisa ser escrito **duas vezes** (`\\`).
- Se o arquivo já tiver outros servidores dentro de `"mcpServers"`, junte o bloco `"minecraft": { ... }` aos que já existem, separando com vírgula.
- Depois de salvar, **feche o Claude Desktop por completo e abra de novo**.

## Passo 5: fazer backup e uma cópia do mundo

1. **Cópia dentro do jogo:** na lista de mundos, clique no **lápis** ao lado do seu mundo. Na aba **Jogo**, role até o fim e clique em **Copiar mundo**. Renomeie a cópia para algo como **"Mundo – teste bot"**.
2. **Backup fora do jogo** (recomendado):
   - Abra o Explorador de Arquivos e cole na barra de endereço:
     `%AppData%\Minecraft Bedrock\Users`
   - Entre na pasta com números (é a sua conta) e depois em `games\com.mojang\minecraftWorlds`.
   - Cada mundo é uma pasta com um nome estranho. O arquivo `levelname.txt` dentro dela mostra o nome do mundo.
   - Copie a pasta do seu mundo para outro lugar, como `Documentos\Backup Minecraft`.
   - Observação: nas versões novas do Minecraft para Windows, o caminho antigo `%LocalAppData%\Packages\Microsoft.MinecraftUWP...` não é mais usado.

## Passo 6: ligar os cheats só na CÓPIA

1. Clique no **lápis** da cópia **"Mundo – teste bot"**.
2. Na aba **Jogo**, em **Cheats**, ative **"Ativar cheats"**.
3. O jogo avisa que as conquistas vão ser desativadas. Isso vale **só para a cópia** e é permanente.
4. **Não** ligue nada em "Experimentos".

## Passo 7: testar a conexão (5 minutos)

1. Deixe o **Claude Desktop fechado**, porque o teste e o Claude usam a mesma porta.
2. Dê dois cliques em **`testar-conexao.bat`**. Uma janela preta mostra "Aguardando conexão...".
3. Abra o Minecraft e entre na cópia **"Mundo – teste bot"**.
4. Abra o chat (tecla **T** ou **Enter**) e digite:
   ```
   /connect 127.0.0.1:19131
   ```
5. Se der certo:
   - a janela preta mostra **"SUCESSO! O Minecraft conectou"**;
   - no chat do jogo aparece **"[Claude] Conexão de teste OK!"**;
   - se você escrever no chat `!claude oi`, a mensagem aparece na janela preta.
6. Feche a janela preta. Sair do mundo também desconecta.

Se não funcionou, veja **Solução de problemas** mais abaixo.

## Passo 8: usar com o Claude Desktop

1. Abra o **Claude Desktop**.
2. Para conferir se o servidor carregou: na caixa de mensagem, clique no **"+"** (canto inferior esquerdo), passe o mouse em **Conectores** e procure **minecraft**.
3. Entre no mundo (a cópia) e digite no chat do jogo: `/connect 127.0.0.1:19131`
   - **Você precisa digitar o `/connect` toda vez que abrir o mundo.**
4. No Claude Desktop, peça: **"Veja o status da conexão com o Minecraft."**
5. Na primeira vez que o Claude usar uma ferramenta, o app pede sua permissão. Leia e permita.

### Exemplos de pedidos

- "Me dá 16 tochas e uma picareta de diamante."
- "Muda para dia e tira a chuva."
- "Onde eu estou?"
- "Constrói uma torre de vidro de 5 blocos de altura do meu lado."
- "Me teleporta 50 blocos para o norte."
- "Manda no chat do jogo: 'Hora de dormir!'"
- "Invoca um lobo perto de mim."
- "Leia meus pedidos do chat do Minecraft."

Quando o pedido é destrutivo (por exemplo, "limpa essa área com fill" ou "mata todos os zumbis"), o Claude **pergunta antes**. Responda "sim" só se tiver certeza.

### Pedir pelo chat do jogo

Dentro do jogo, escreva no chat uma mensagem começando com **`!claude`**, por exemplo:

```
!claude me dá 10 maçãs douradas
```

O jogo responde "[Claude] Pedido anotado...". **O Claude Desktop não lê o chat sozinho.** Você precisa dizer a ele: **"leia meus pedidos do chat do Minecraft"**, e ele executa o que estiver lá.

---

## Fase 2 (opcional): companheiros que andam e coletam, com o RB AI Players

O complemento **RB AI Players** é gratuito e cria jogadores de IA que seguem você, coletam madeira e minério, pescam, guardam itens em baús etc. O Claude consegue **convidar**, **trazer**, **mandar seguir** e **remover** esses jogadores. As tarefas de coleta são automáticas do complemento: não existe um comando "colete X".

1. Baixe direto da página oficial: https://www.curseforge.com/minecraft-bedrock/addons/rb-ai-players. O arquivo é distribuído só lá, então não o copie nem o repasse.
2. Abra o arquivo baixado (`.mcaddon`) para importar no Minecraft.
3. Ative o complemento **na cópia** do mundo (lápis → Pacotes de comportamento).
   - **Se ele pedir para ligar "APIs Beta" ou outro experimento, NÃO ative.** Cancele e avise.
4. Exemplos de pedidos ao Claude:
   - "Convida um jogador de IA chamado Bob."
   - "Traz os jogadores de IA até mim."
   - "Manda eles me seguirem."
   - "Para de me seguir."

---

## Solução de problemas

**O jogo diz que não conseguiu conectar, ou nada acontece depois do `/connect`**
1. Confira se os **cheats estão ligados** no mundo.
2. Confira se o **testar-conexao.bat** (ou o Claude Desktop) está aberto e se a porta é a mesma (padrão: 19131).
3. Digite exatamente `/connect 127.0.0.1:19131`. Prefira `127.0.0.1` a `localhost`.
4. **Teste sem criptografia:** feche tudo e rode **`testar-conexao-sem-criptografia.bat`**. Se funcionar assim:
   - no `claude_desktop_config.json`, dentro de `"env"`, adicione `"MC_CRIPTOGRAFIA": "desligada"`. O bloco fica assim:
     ```json
     "env": { "MC_PORTA": "19131", "MC_CRIPTOGRAFIA": "desligada" }
     ```
   - outra opção é mudar, nas configurações do Minecraft, a opção de **websocket criptografado** (algo como "Exigir websockets criptografados"; o nome pode variar com a versão).
   - Depois, reinicie o Claude Desktop.
5. **Plano B: isenção de loopback do Windows.** Antigamente o Windows impedia o Minecraft de se conectar ao próprio PC. Nas versões novas do jogo isso não deve ser necessário, mas não faz mal tentar:
   - Clique em Iniciar, digite `cmd`, clique com o botão direito em **Prompt de Comando** e escolha **Executar como administrador**.
   - Cole e aperte Enter:
     ```
     CheckNetIsolation LoopbackExempt -a -n="Microsoft.MinecraftUWP_8wekyb3d8bbwe"
     ```
   - Feche o Minecraft por completo, abra de novo e tente o `/connect`.
   - Para desfazer depois: `CheckNetIsolation LoopbackExempt -d -n="Microsoft.MinecraftUWP_8wekyb3d8bbwe"`
6. Se o Firewall do Windows perguntar sobre o Node.js, você pode permitir em **redes privadas**. O programa só aceita conexões do próprio PC.

**A janela de teste diz "A porta 19131 já está em uso"**
- O Claude Desktop (ou outra janela de teste) já está usando a porta. Feche o Claude Desktop por completo, ou rode `testar-conexao.bat --porta=19132` num Prompt de Comando aberto na pasta do programa. Se mudar a porta, mude também `MC_PORTA` no arquivo de configuração e no `/connect`.

**O Claude Desktop não mostra o conector "minecraft"**
1. Feche o Claude Desktop por completo (pelo ícone perto do relógio) e abra de novo.
2. Rode o `instalar.bat` de novo e aperte **S**.
3. Veja o registro de erros em `%APPDATA%\Claude\logs\mcp-server-minecraft.log`. Nas versões MSIX, ele fica em `%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Roaming\Claude\logs\`.

**O Claude diz "O Minecraft não está conectado"**
- Digite o `/connect 127.0.0.1:19131` de novo no jogo. É preciso digitar toda vez que você abre o mundo ou o jogo cai.

**O comando roda, mas o jogo responde com erro**
- O Claude mostra a mensagem do próprio jogo, como erro de sintaxe ou bloco inexistente. Peça para ele corrigir.
- Se os comandos `/rb_aip:` dizem que o comando não existe, o RB AI Players não está ativo naquele mundo.

**O jogo não responde (tempo esgotado)**
- Não deixe o jogo no menu de pausa (Esc) enquanto o Claude trabalha.

---

## Como desfazer tudo

1. **Tirar do Claude Desktop:** feche o Claude Desktop e dê dois cliques em **`remover-do-claude.bat`** (ele guarda uma cópia de segurança da configuração).
2. **Apagar o programa:** apague a pasta `claude-minecraft-bot`.
3. **Desconectar do jogo:** basta sair do mundo. Nada fica instalado no Minecraft.
4. **Desfazer a isenção de loopback** (só se você fez o plano B), como administrador:
   `CheckNetIsolation LoopbackExempt -d -n="Microsoft.MinecraftUWP_8wekyb3d8bbwe"`
5. **Mundo de teste:** pode apagar a cópia "Mundo – teste bot". Seu mundo original não foi alterado.
6. **Node.js** (opcional): Configurações do Windows → Aplicativos → Node.js → Desinstalar.
7. **O que não dá para desfazer:** as conquistas desativadas pelos cheats na cópia. Por isso a cópia existe.

---

## Configurações avançadas (opcional)

Coloque estas opções dentro de `"env"` no `claude_desktop_config.json`:

| Variável | Padrão | O que faz |
|---|---|---|
| `MC_PORTA` | `19131` | Porta usada no `/connect` |
| `MC_CRIPTOGRAFIA` | `ligada` | `desligada` para desligar a criptografia do WebSocket |
| `MC_PREFIXO_CHAT` | `!claude` | Prefixo dos pedidos no chat do jogo |
| `MC_CONFIRMAR_PEDIDO` | `sim` | `nao` para não responder "Pedido anotado" no jogo |
| `MC_MAX_SIMULTANEOS` | `8` | Comandos aguardando resposta ao mesmo tempo |
| `MC_TIMEOUT_MS` | `10000` | Tempo máximo de espera por resposta (ms) |
| `MC_VERSAO_COMANDO` | `42` | Versão do protocolo de comandos (só mude se o jogo recusar comandos novos) |

## Segurança

- O programa só aceita conexões do **próprio PC** (`127.0.0.1`).
- Só executa comandos de uma **lista permitida**. `connect`, `wsserver` e similares são bloqueados. Comandos destrutivos, ou que usam `@e` sem filtro, exigem a sua confirmação.
- **Não lê nem altera os arquivos dos mundos.** Não usa APIs Beta nem servidor dedicado.

## Ferramentas que o Claude enxerga

| Ferramenta | Para quê |
|---|---|
| `status_conexao` | Ver se o jogo está conectado, a porta, os erros e o chat não lido |
| `executar_comando` | Executar um comando do jogo (com a lista de permitidos e confirmação para os destrutivos) |
| `executar_lote` | Executar até 100 comandos em sequência (construções) |
| `enviar_mensagem_chat` | Escrever no chat do jogo (`/tellraw`) |
| `posicao_jogador` | Coordenadas e dimensão do jogador (`/querytarget`) |
| `ler_chat_recente` | Ler o chat e os pedidos `!claude` |
| `rb_ai_players` | Comandar o complemento RB AI Players (`/rb_aip:...`) |

---

## Para desenvolver

A pasta `dist` (código já compilado) vai junto no repositório, para o `instalar.bat` funcionar sem compilar. Se mudar algo em `src`, compile de novo e envie o `dist` junto.

```powershell
npm install
```

```powershell
npm run build
```

```powershell
npm test
```

O `npm test` usa um Minecraft falso (`test\minecraft-falso.mjs`), sem abrir o jogo.

| Pasta / arquivo | O que é |
|---|---|
| `src\index.ts` | entrada: modo MCP ou modo de teste de conexão |
| `src\bridge.ts` | servidor WebSocket que conversa com o jogo (`/connect`) |
| `src\tools.ts` | ferramentas que o Claude enxerga |
| `src\safety.ts` | lista de comandos permitidos e confirmação dos destrutivos |
| `src\queue.ts` | fila de comandos |
| `src\config.ts` | variáveis de ambiente e opções de linha de comando |
| `scripts\configurar-claude.mjs` | adiciona ou remove o servidor no Claude Desktop |
| `dist\` | código compilado |
| `test\` | testes automáticos |
| `*.bat` | instalar, testar a conexão e remover |
