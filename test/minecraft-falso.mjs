// Cliente WebSocket falso que imita o Minecraft Bedrock para os testes.
// Formato das mensagens (o mesmo usado pelo jogo e pelo socket-be):
//   { "header": { "version": 1, "requestId": "<uuid>", "messagePurpose": "<tipo>", ["eventName": "..."] }, "body": { ... } }
// Tipos usados:
//   servidor -> jogo:  "ws:encrypt" (body: mode, publicKey, salt), "subscribe" (body: eventName),
//                      "commandRequest" (body: commandLine, version)
//   jogo -> servidor:  "ws:encrypt" (body: publicKey), "commandResponse" (body: statusCode, statusMessage, ...),
//                      "event" com eventName "PlayerMessage" (body: message, sender, receiver, type)
// Depois da troca de chaves (ECDH secp384r1), tudo vai cifrado com AES-256-CFB8,
// chave = SHA-256(salt + segredo), IV = 16 primeiros bytes da chave.

import WebSocket from 'ws';
import crypto from 'node:crypto';

const ASN1 = Buffer.from('3076301006072a8648ce3d020106052b81040022036200', 'hex');

export class MinecraftFalso {
  constructor({ porta, host = '127.0.0.1', criptografia = true, atrasoMs = 0, nome = 'Steve' }) {
    this.url = `ws://${host}:${porta}`;
    this.criptografia = criptografia;
    this.atrasoMs = atrasoMs;
    this.nome = nome;
    this.comandos = [];
    this.inscricoes = [];
    this.emVoo = 0;
    this.maxEmVoo = 0;
    this.cifrado = false;
    this.trocouChaves = false;
  }

  conectar() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.url);
      this.ws.on('open', () => resolve());
      this.ws.on('error', reject);
      this.ws.on('message', (data) => this.receber(data));
    });
  }

  fechar() {
    this.ws?.close();
  }

  enviar(obj) {
    const texto = JSON.stringify(obj);
    if (this.cifrado) this.ws.send(this.cipher.update(Buffer.from(texto, 'utf-8')));
    else this.ws.send(texto);
  }

  receber(data) {
    let texto;
    if (this.cifrado) texto = this.decipher.update(data).toString('utf-8');
    else texto = data.toString('utf-8');
    const msg = JSON.parse(texto);
    const { header, body } = msg;
    switch (header.messagePurpose) {
      case 'ws:encrypt':
        return this.trocarChaves(header, body);
      case 'subscribe':
        this.inscricoes.push(body.eventName);
        return;
      case 'commandRequest':
        return this.responderComando(header, body);
      default:
        return;
    }
  }

  trocarChaves(header, body) {
    if (!this.criptografia) return; // simula jogo que não responde à criptografia
    const ecdh = crypto.createECDH('secp384r1');
    const minhaChave = ecdh.generateKeys();
    const chaveServidor = Buffer.from(body.publicKey, 'base64').subarray(ASN1.length);
    const segredo = ecdh.computeSecret(chaveServidor);
    const salt = Buffer.from(body.salt, 'base64');
    const chave = crypto.createHash('sha256').update(Buffer.concat([salt, segredo])).digest();
    const iv = chave.subarray(0, 16);
    // resposta vai em texto puro; a partir daí, tudo cifrado
    this.enviar({
      header: { version: 1, requestId: header.requestId, messagePurpose: 'ws:encrypt' },
      body: { publicKey: Buffer.concat([ASN1, minhaChave]).toString('base64') },
    });
    this.cipher = crypto.createCipheriv('aes-256-cfb8', chave, iv);
    this.decipher = crypto.createDecipheriv('aes-256-cfb8', chave, iv);
    this.cifrado = true;
    this.trocouChaves = true;
  }

  respostaPara(linha) {
    const nome = linha.split(' ')[0].toLowerCase();
    if (nome === 'getlocalplayername') return { statusCode: 0, statusMessage: this.nome, localplayername: this.nome };
    if (nome === 'list') return { statusCode: 0, statusMessage: '', currentPlayerCount: 1, maxPlayerCount: 8, players: this.nome };
    if (nome === 'querytarget') {
      return {
        statusCode: 0,
        statusMessage: 'Dados do alvo',
        details: JSON.stringify([{ dimension: 0, id: -4294967295, position: { x: 12.5, y: 64.62, z: -30.3 }, uniqueId: '-4294967295', yRot: 90 }]),
      };
    }
    if (nome === 'comandoquefalha' || nome === 'rb_aip:storage_chest') {
      return { statusCode: -2147483648, statusMessage: `Erro de sintaxe: "${nome}" inesperado` };
    }
    return { statusCode: 0, statusMessage: `ok: ${linha}` };
  }

  responderComando(header, body) {
    this.comandos.push(body.commandLine);
    this.emVoo++;
    this.maxEmVoo = Math.max(this.maxEmVoo, this.emVoo);
    const responder = () => {
      this.emVoo--;
      this.enviar({
        header: { version: 1, requestId: header.requestId, messagePurpose: 'commandResponse' },
        body: this.respostaPara(body.commandLine),
      });
    };
    if (this.atrasoMs > 0) setTimeout(responder, this.atrasoMs);
    else responder();
  }

  falarNoChat(mensagem, type = 'chat') {
    this.enviar({
      header: { version: 1, requestId: '00000000-0000-0000-0000-000000000000', messagePurpose: 'event', eventName: 'PlayerMessage' },
      body: { message: mensagem, sender: this.nome, receiver: '', type },
    });
  }
}

export function esperar(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function esperarAte(condicao, timeoutMs = 8000, passo = 50) {
  const fim = Date.now() + timeoutMs;
  while (Date.now() < fim) {
    if (await condicao()) return true;
    await esperar(passo);
  }
  throw new Error('Tempo esgotado esperando condição');
}
