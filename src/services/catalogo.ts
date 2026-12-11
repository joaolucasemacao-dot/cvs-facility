// Catálogo de produtos: o dono cadastra nome, preço e fotos; o Joe mostra e envia as fotos para o cliente.
import type { BetaContentBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { getApp } from '../store/store';
import type { Produto } from '../store/types';
import { JOE_PROMPT } from '../agents/prompts';
import { aiReady, obj, str, structured } from '../lib/ai';
import { downscaleForAI, loadBitmap } from '../lib/postStudio';
import { putBlob } from '../lib/blobs';
import { nowISO, uid } from '../lib/util';

export const MAX_FOTOS = 6;

/**
 * Deixa a foto pronta para WhatsApp e Instagram: JPEG, no máximo 1600 px no lado maior
 * (o WhatsApp aceita até 5 MB e o Instagram até 8 MB — assim fica bem abaixo dos dois).
 */
export async function prepararFoto(file: Blob): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Escolha uma foto (JPG, PNG ou WEBP).');
  const img = await loadBitmap(file);
  const r = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * r));
  c.height = Math.max(1, Math.round(img.height * r));
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff'; // PNG transparente vira fundo branco (JPEG não tem transparência)
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  img.close?.();
  for (const q of [0.86, 0.75, 0.62]) {
    const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', q));
    if (b && b.size <= 4.5 * 1024 * 1024) return b;
  }
  throw new Error('A foto ficou grande demais mesmo reduzida. Tente outra.');
}

/** Guarda a foto (aparelho + servidor) e devolve a chave. */
export async function guardarFoto(file: Blob): Promise<string> {
  return putBlob(await prepararFoto(file), 'pf_');
}

/** A IA olha a foto e escreve o que ela mostra (o Joe usa para escolher a foto certa). Sem IA: vazio. */
export async function descreverFoto(blob: Blob, nomeProduto: string): Promise<string> {
  if (!aiReady()) return '';
  const content: BetaContentBlockParam[] = [
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await downscaleForAI(blob, 768) } },
    { type: 'text', text: `Esta é uma foto do produto "${nomeProduto || 'sem nome'}" do catálogo da empresa. Descreva em até 12 palavras o que a foto mostra, para um vendedor escolher qual foto enviar (ex.: "vista de frente, cor azul, na embalagem"). Só o que se vê, sem inventar preço ou marca.` },
  ];
  const r = await structured<{ legenda: string }>({ agent: 'joe', master: JOE_PROMPT, extra: '', content, schema: obj({ legenda: str() }), effort: 'low' });
  return (r?.legenda ?? '').trim().slice(0, 120);
}

export function novoProduto(): Produto {
  return { id: uid('pr_'), nome: '', descricao: '', apelidos: '', fotos: [], ativo: true, createdAt: nowISO() };
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Encontra o produto citado numa mensagem (modo demonstração, sem IA). */
export function produtoCitado(texto: string): Produto | undefined {
  const t = ` ${norm(texto).replace(/[^a-z0-9]+/g, ' ')} `;
  let melhor: { p: Produto; n: number } | undefined;
  for (const p of getApp().produtos.filter((x) => x.ativo !== false)) {
    const termos = [p.nome, ...p.apelidos.split(',')].map((x) => norm(x).replace(/[^a-z0-9]+/g, ' ').trim()).filter((x) => x.length >= 3);
    for (const termo of termos) {
      if (t.includes(` ${termo} `)) { const n = termo.length; if (!melhor || n > melhor.n) melhor = { p, n }; continue; }
      // palavras significativas do nome (ex.: "kit clareamento" casa com "o kit de clareamento")
      const palavras = termo.split(' ').filter((w) => w.length >= 4);
      if (palavras.length && palavras.every((w) => t.includes(` ${w} `))) { const n = palavras.join('').length; if (!melhor || n > melhor.n) melhor = { p, n }; }
    }
  }
  return melhor?.p;
}
