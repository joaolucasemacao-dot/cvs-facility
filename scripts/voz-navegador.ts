// Prepara as vozes que rodam DENTRO do navegador (sem servidor): o modelo Kokoro, as vozes de cada agente e o motor.
// Uso: npm run voz:navegador   (baixa ~92 MB do Hugging Face na primeira vez e guarda em voz/modelos)
//
// Os arquivos saem em public/voz-navegador/ embrulhados como áudio .wav — é o formato que o Claude (artifact) aceita servir
// para arquivos binários; o app tira o cabeçalho de 44 bytes e usa os bytes originais.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { VOZES_AGENTES, partesDaVoz } from '../src/lib/vozesAgentes.ts';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(RAIZ, 'voz', 'modelos', 'navegador');
const SAIDA = join(RAIZ, 'public', 'voz-navegador');
const HF = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main';
const MODELO_BYTES = 92361116;
const PARTE = 24_000_000;
const LINHAS = 510, DIM = 256;

mkdirSync(join(CACHE, 'vozes'), { recursive: true });
mkdirSync(join(SAIDA, 'vozes'), { recursive: true });

async function baixar(url: string, destino: string) {
  if (existsSync(destino) && statSync(destino).size > 0) return;
  console.log('baixando', url);
  try {
    // curl respeita o proxy da máquina (HTTPS_PROXY); o fetch do Node não
    execFileSync('curl', ['-fL', '--retry', '4', '-o', destino + '.tmp', url], { stdio: 'inherit' });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    // sem curl (ex.: imagem Docker enxuta): usa o fetch do Node
    const r = await fetch(url);
    if (!r.ok) throw new Error(`download falhou (${r.status}): ${url}`);
    writeFileSync(destino + '.tmp', Buffer.from(await r.arrayBuffer()));
  }
  renameSync(destino + '.tmp', destino);
}

function wav(dados: Uint8Array): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + dados.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(8000, 24); h.writeUInt32LE(8000, 28);
  h.writeUInt16LE(1, 32); h.writeUInt16LE(8, 34); h.write('data', 36); h.writeUInt32LE(dados.length, 40);
  return Buffer.concat([h, Buffer.from(dados.buffer, dados.byteOffset, dados.byteLength)]);
}

async function principal() {
  // 1) modelo
  let modelo = join(RAIZ, 'voz', 'modelos', 'kokoro-v1.0-q8.onnx');
  if (!existsSync(modelo) || statSync(modelo).size !== MODELO_BYTES) {
    modelo = join(CACHE, 'model_quantized.onnx');
    await baixar(`${HF}/onnx/model_quantized.onnx`, modelo);
  }
  const bytes = readFileSync(modelo);
  if (bytes.length !== MODELO_BYTES) throw new Error(`modelo com tamanho inesperado: ${bytes.length}`);
  const partes: string[] = [];
  for (let i = 0, k = 0; i < bytes.length; i += PARTE, k++) {
    const nome = `modelo-${k}.wav`;
    writeFileSync(join(SAIDA, nome), wav(bytes.subarray(i, Math.min(bytes.length, i + PARTE))));
    partes.push(nome);
  }

  // 2) vozes dos agentes (misturas)
  const vozes: Record<string, string> = {};
  for (const [agente, v] of Object.entries(VOZES_AGENTES)) {
    const mix = new Float32Array(LINHAS * DIM);
    for (const [nome, peso] of partesDaVoz(v.voz)) {
      const arq = join(CACHE, 'vozes', `${nome}.bin`);
      await baixar(`${HF}/voices/${nome}.bin`, arq);
      const b = readFileSync(arq);
      const f = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
      if (f.length !== LINHAS * DIM) throw new Error(`voz ${nome} com tamanho inesperado`);
      for (let j = 0; j < f.length; j++) mix[j] += f[j] * peso;
    }
    writeFileSync(join(SAIDA, 'vozes', `${agente}.wav`), wav(new Uint8Array(mix.buffer)));
    vozes[agente] = `vozes/${agente}.wav`;
  }

  // 3) motor (WebAssembly do onnxruntime)
  const wasm = join(RAIZ, 'node_modules', 'onnxruntime-web', 'dist', 'ort-wasm-simd-threaded.wasm');
  writeFileSync(join(SAIDA, 'ort.wav'), wav(readFileSync(wasm)));
  const ortVersao = JSON.parse(readFileSync(join(RAIZ, 'node_modules', 'onnxruntime-web', 'package.json'), 'utf8')).version as string;

  // 4) dicionário de pronúncia (já versionado em voz/navegador/dic-ptbr.json)
  copyFileSync(join(RAIZ, 'voz', 'navegador', 'dic-ptbr.json'), join(SAIDA, 'dic.json'));

  const manifesto = {
    versao: `kokoro-v1.0-q8+ort-${ortVersao}+vozes-${Buffer.from(JSON.stringify(VOZES_AGENTES)).toString('base64').length}`,
    cabecalho: 44,
    modelo: partes,
    bytesModelo: bytes.length,
    ort: 'ort.wav',
    dic: 'dic.json',
    vozes,
  };
  writeFileSync(join(SAIDA, 'manifesto.json'), JSON.stringify(manifesto, null, 1));
  console.log('pronto:', SAIDA, manifesto.modelo.length, 'partes do modelo,', Object.keys(vozes).length, 'vozes');
}

principal().catch((e) => {
  // sem as vozes do navegador o app continua funcionando (usa o serviço de voz do servidor ou a voz do Claude)
  rmSync(join(SAIDA, 'manifesto.json'), { force: true });
  console.warn(`Aviso: não deu para preparar as vozes do navegador (${e instanceof Error ? e.message : String(e)}). O app segue sem elas.`);
});
