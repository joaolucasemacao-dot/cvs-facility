// Arquivos biométricos (rosto e voz): sempre cifrados no disco, com uma chave por clone.
// Apagar a chave do clone torna qualquer cópia esquecida do arquivo ilegível.
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { closeSync, createReadStream, existsSync, fstatSync, mkdirSync, openSync, readSync, renameSync, rmSync, appendFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const PEDACO = 1024 * 1024;

export function fechar(chave: Buffer, claro: Buffer): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chave, iv);
  const ct = Buffer.concat([c.update(claro), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]);
}

export function abrir(chave: Buffer, cifrado: Buffer): Buffer {
  const d = createDecipheriv('aes-256-gcm', chave, cifrado.subarray(0, 12), { authTagLength: 16 });
  d.setAuthTag(cifrado.subarray(12, 28));
  return Buffer.concat([d.update(cifrado.subarray(28)), d.final()]);
}

export class Cofre {
  private mestre: Buffer;
  pasta: string;
  constructor(pasta: string, segredo: string) {
    this.pasta = pasta;
    this.mestre = createHmac('sha256', segredo).update('cofre-gemeo').digest();
    mkdirSync(pasta, { recursive: true, mode: 0o700 });
  }

  private daEmpresa(cliente: string) { return createHmac('sha256', this.mestre).update(`cliente|${cliente}`).digest(); }

  /** chave nova do clone, guardada embrulhada na chave da empresa */
  novaChave(cliente: string): Buffer { return fechar(this.daEmpresa(cliente), randomBytes(32)); }
  chave(cliente: string, embrulhada: Uint8Array): Buffer { return abrir(this.daEmpresa(cliente), Buffer.from(embrulhada)); }

  caminho(clone: string, nome: string): string {
    if (!/^[\w-]{4,64}$/.test(clone) || !/^[\w.-]{1,80}$/.test(nome) || nome.startsWith('.')) throw new Error('caminho inválido');
    return normalize(join(this.pasta, clone, nome));
  }

  existe(clone: string, nome: string) { return existsSync(this.caminho(clone, nome)); }
  apagar(clone: string, nome?: string) { rmSync(nome ? this.caminho(clone, nome) : dirname(this.caminho(clone, 'x')), { recursive: true, force: true }); }

  trocar(clone: string, de: string, para: string) { renameSync(this.caminho(clone, de), this.caminho(clone, para)); }

  /** acrescenta ao fim: cada pedaço é cifrado sozinho, então uma gravação longa nunca fica inteira na memória */
  acrescentar(clone: string, nome: string, chave: Buffer, claro: Buffer) {
    const arquivo = this.caminho(clone, nome);
    mkdirSync(dirname(arquivo), { recursive: true, mode: 0o700 });
    for (let i = 0; i < claro.length; i += PEDACO) {
      const c = fechar(chave, claro.subarray(i, i + PEDACO));
      const tamanho = Buffer.alloc(4);
      tamanho.writeUInt32BE(c.length);
      appendFileSync(arquivo, Buffer.concat([tamanho, c]), { mode: 0o600 });
    }
  }

  /** devolve o conteúdo aberto, pedaço por pedaço */
  async *ler(clone: string, nome: string, chave: Buffer): AsyncGenerator<Buffer> {
    let resto = Buffer.alloc(0);
    for await (const parte of createReadStream(this.caminho(clone, nome), { highWaterMark: PEDACO })) {
      resto = Buffer.concat([resto, parte as Buffer]);
      while (resto.length >= 4 && resto.length >= 4 + resto.readUInt32BE(0)) {
        const n = resto.readUInt32BE(0);
        yield abrir(chave, resto.subarray(4, 4 + n));
        resto = resto.subarray(4 + n);
      }
    }
    if (resto.length) throw new Error('arquivo cortado no fim');
  }

  /** tamanho do conteúdo aberto */
  tamanho(clone: string, nome: string): number {
    const fd = openSync(this.caminho(clone, nome), 'r');
    try {
      const total = fstatSync(fd).size, cabeca = Buffer.alloc(4);
      let pos = 0, soma = 0;
      while (pos < total) { readSync(fd, cabeca, 0, 4, pos); const n = cabeca.readUInt32BE(0); soma += n - 28; pos += 4 + n; }
      return soma;
    } finally { closeSync(fd); }
  }
}
