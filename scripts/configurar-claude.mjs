// Adiciona (ou remove, com --remover) o servidor "minecraft" no claude_desktop_config.json.
// Faz cópia de segurança do arquivo antes de mudar. Não mexe em mais nada do arquivo.
//
// Onde o Claude Desktop guarda o arquivo no Windows:
//   - instalação comum:            %APPDATA%\Claude\claude_desktop_config.json
//   - instalação MSIX (Loja/winget/instalador novo):
//       %LOCALAPPDATA%\Packages\Claude_<id>\LocalCache\Roaming\Claude\claude_desktop_config.json
// Como não dá para saber com certeza qual a sua versão lê, o script atualiza os dois quando existirem.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const remover = process.argv.includes('--remover');
const argPorta = process.argv.find((a) => a.startsWith('--porta='));
const porta = argPorta ? argPorta.slice('--porta='.length) : '19131';
const NOME = 'minecraft';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entrada = path.join(raiz, 'dist', 'index.js');

const servidor = {
  command: process.execPath, // caminho completo do node.exe (não depende do PATH)
  args: [entrada],
  env: { MC_PORTA: String(porta) },
};

function candidatos() {
  const lista = [];
  const appdata = process.env.APPDATA;
  if (appdata) lista.push({ arquivo: path.join(appdata, 'Claude', 'claude_desktop_config.json'), criarPasta: true });
  const local = process.env.LOCALAPPDATA;
  if (local) {
    const pacotes = path.join(local, 'Packages');
    try {
      for (const nome of fs.readdirSync(pacotes)) {
        if (/^Claude_/i.test(nome)) {
          const pasta = path.join(pacotes, nome, 'LocalCache', 'Roaming', 'Claude');
          lista.push({ arquivo: path.join(pasta, 'claude_desktop_config.json'), criarPasta: true });
        }
      }
    } catch { /* sem pasta Packages */ }
  }
  return lista;
}

function carimbo() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function processar({ arquivo, criarPasta }) {
  let conteudo = {};
  const existe = fs.existsSync(arquivo);
  if (existe) {
    const texto = fs.readFileSync(arquivo, 'utf-8').replace(/^\uFEFF/, '');
    if (texto.trim()) {
      try {
        conteudo = JSON.parse(texto);
      } catch (e) {
        console.log(`  [PULADO] ${arquivo}\n           O arquivo tem um erro de formato (JSON inválido) e não foi alterado: ${e.message}`);
        return false;
      }
    }
    if (typeof conteudo !== 'object' || conteudo === null || Array.isArray(conteudo)) {
      console.log(`  [PULADO] ${arquivo}: formato inesperado, não alterado.`);
      return false;
    }
  } else if (remover) {
    return false;
  } else if (criarPasta) {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  }

  if (remover) {
    if (!conteudo.mcpServers || !conteudo.mcpServers[NOME]) {
      console.log(`  [OK] ${arquivo}: não tinha o servidor "${NOME}".`);
      return false;
    }
  }

  if (existe) {
    let copia = `${arquivo}.backup-${carimbo()}`;
    for (let n = 2; fs.existsSync(copia); n++) copia = `${arquivo}.backup-${carimbo()}-${n}`;
    fs.copyFileSync(arquivo, copia);
    console.log(`  Cópia de segurança: ${copia}`);
  }

  if (remover) {
    delete conteudo.mcpServers[NOME];
  } else {
    if (typeof conteudo.mcpServers !== 'object' || conteudo.mcpServers === null) conteudo.mcpServers = {};
    conteudo.mcpServers[NOME] = servidor;
  }
  fs.writeFileSync(arquivo, JSON.stringify(conteudo, null, 2) + '\n', 'utf-8');
  console.log(`  [${remover ? 'REMOVIDO' : 'CONFIGURADO'}] ${arquivo}`);
  return true;
}

// Exemplo sempre gravado na pasta do projeto, para copiar e colar à mão se preferir.
const exemplo = { mcpServers: { [NOME]: servidor } };
if (!remover) {
  fs.writeFileSync(path.join(raiz, 'claude_desktop_config.exemplo.json'), JSON.stringify(exemplo, null, 2) + '\n', 'utf-8');
}

if (!fs.existsSync(entrada)) {
  console.log(`ERRO: não achei ${entrada}. A pasta do programa está incompleta.`);
  process.exit(1);
}

console.log(remover ? 'Removendo o servidor "minecraft" do Claude Desktop...' : 'Configurando o Claude Desktop...');
const lista = candidatos();
if (lista.length === 0) {
  console.log('Não encontrei a variável APPDATA. Configure à mão usando claude_desktop_config.exemplo.json (veja o LEIA-ME).');
  process.exit(1);
}
let mudou = 0;
for (const c of lista) if (processar(c)) mudou++;
console.log('');
if (!remover) {
  console.log('Trecho usado (também salvo em claude_desktop_config.exemplo.json):');
  console.log(JSON.stringify(exemplo, null, 2));
  console.log('');
}
console.log(mudou > 0
  ? 'Pronto. Feche o Claude Desktop COMPLETAMENTE (inclusive o ícone perto do relógio) e abra de novo.'
  : 'Nada foi alterado.');
