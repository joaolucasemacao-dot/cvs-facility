// Fornecedores de voz na nuvem. Todos entregam o mesmo som (PCM 16 bits, 24 kHz, um canal), aos pedaços, assim que nasce:
// para trocar de fornecedor, ou somar outro, basta mais uma entrada aqui. Endereços e campos conferidos nos pacotes oficiais
// @cartesia/cartesia-js 6.3.1 e @elevenlabs/elevenlabs-js 2.86.0. As chaves nunca saem deste servidor.
import type { Config } from '../config.ts';
import { HttpError } from '../http.ts';

export const TAXA = 24_000;
export type IdFornecedor = 'cartesia' | 'elevenlabs';
export const EMOCOES = ['neutra', 'calma', 'gentil', 'confiante', 'animada', 'curiosa', 'firme', 'acolhedora'] as const;
export type Emocao = (typeof EMOCOES)[number];
/** ritmo: 1 é o da voz. expressao: de 0 (contida) a 1 (solta) */
export interface Jeito { ritmo: number; emocao: Emocao; expressao: number }
/** o que veio antes, para a entonação continuar de uma frase para a outra */
export interface Fio { texto: string; historia?: string }
export interface Pedido { voz: string; texto: string; jeito: Jeito; fio?: Fio }
export interface VozNuvem { id: string; nome: string; genero: 'feminina' | 'masculina' | ''; brasileira: boolean; minha: boolean; descricao: string }

export interface Fornecedor {
  id: IdFornecedor; nome: string; chave: 'CARTESIA_API_KEY' | 'ELEVENLABS_API_KEY'; site: string;
  /** dólares por mil letras, pela tabela pública. Quem usa troca pelo valor do plano dele no laboratório. */
  preco: number; precoDe: string;
  modelo(): string;
  pronto(): boolean;
  /** devolve o fio para a próxima frase */
  falar(p: Pedido, sinal: AbortSignal): AsyncGenerator<Buffer, Fio>;
  vozes(busca: string, genero: string): Promise<VozNuvem[]>;
  clonar(d: { nome: string; audio: Buffer; tipo: string }): Promise<string>;
  apagar(voz: string): Promise<void>;
}

const EMOCAO_CARTESIA: Record<Emocao, string> = { neutra: 'neutral', calma: 'calm', gentil: 'content', confiante: 'confident', animada: 'enthusiastic', curiosa: 'curious', firme: 'determined', acolhedora: 'sympathetic' };
const limite = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
const FIO = 400; // letras do que já foi dito que seguem junto

/** o motivo, em português, sem repetir para a tela o que o fornecedor escreveu */
function recusa(nome: string, status: number, texto: string, log: (t: string) => void): HttpError {
  log(`${nome} respondeu ${status}: ${texto.slice(0, 300)}`);
  if (status === 401 || status === 403) return new HttpError(409, `A ${nome} recusou a chave. Confira em Conexões.`);
  if (status === 402 || /credit|quota/i.test(texto)) return new HttpError(402, `Os créditos da ${nome} acabaram.`);
  if (status === 404) return new HttpError(409, `A ${nome} não encontrou esta voz. Escolha outra.`);
  if (status === 429) return new HttpError(429, `A ${nome} está no limite de falas ao mesmo tempo do seu plano. Tente de novo em instantes.`);
  return new HttpError(502, `A ${nome} não conseguiu gerar a fala (erro ${status}).`);
}

async function* pedacos(corpo: ReadableStream<Uint8Array>): AsyncGenerator<Buffer> {
  const leitor = corpo.getReader();
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) return;
      if (value?.length) yield Buffer.from(value);
    }
  } finally { void leitor.cancel().catch(() => undefined); } // quem ouvia interrompeu: o fornecedor para de gerar
}

export function fornecedores(config: Config, buscar: typeof fetch, registrar: (t: string) => void): Record<IdFornecedor, Fornecedor> {
  async function pedir(f: Pick<Fornecedor, 'nome'>, url: string, init: RequestInit, sinal?: AbortSignal): Promise<Response> {
    let r: Response;
    try { r = await buscar(url, { ...init, signal: sinal ?? AbortSignal.timeout(60_000) }); }
    catch (e) {
      if (sinal?.aborted) throw e;
      registrar(`${f.nome} fora do alcance: ${(e as Error).message}`);
      throw new HttpError(503, `A ${f.nome} não respondeu. O servidor precisa alcançar ${new URL(url).hostname}.`);
    }
    if (!r.ok) throw recusa(f.nome, r.status, await r.text().catch(() => ''), registrar);
    return r;
  }

  const c = () => config.cartesia ?? { key: '', base: 'https://api.cartesia.ai', modelo: 'sonic-3.6' };
  const naCartesia = () => ({ Authorization: `Bearer ${c().key}`, 'cartesia-version': '2026-08-14' });
  const cartesia: Fornecedor = {
    id: 'cartesia', nome: 'Cartesia', chave: 'CARTESIA_API_KEY', site: 'play.cartesia.ai', preco: 0.04, precoDe: 'estimativa: as páginas públicas citam de US$ 37 a 49 por milhão de letras, conforme o plano',
    modelo: () => c().modelo, pronto: () => !!c().key,
    async *falar(p, sinal) {
      const r = await pedir(cartesia, `${c().base}/tts/sse`, {
        method: 'POST', headers: { ...naCartesia(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model_id: c().modelo, transcript: p.texto, voice: p.voz, locale: 'pt-BR', output_format: { container: 'raw', encoding: 'pcm_s16le', sample_rate: TAXA },
          generation_config: { speed: limite(p.jeito.ritmo, 0.6, 1.5), emotion: EMOCAO_CARTESIA[p.jeito.emocao] }, include_history: true, ...(p.fio?.historia ? { history: p.fio.historia } : {}),
        }),
      }, sinal);
      const leitor = new TextDecoder();
      let resto = '', historia: string | undefined;
      for await (const b of pedacos(r.body!)) {
        resto += leitor.decode(b, { stream: true });
        const linhas = resto.split('\n');
        resto = linhas.pop()!;
        for (const l of linhas) {
          if (!l.startsWith('data:')) continue;
          const e = JSON.parse(l.slice(5)) as { type?: string; data?: string; history?: string; status_code?: number };
          if (e.type === 'chunk' && e.data) yield Buffer.from(e.data, 'base64');
          else if (e.type === 'done') historia = e.history;
          else if (e.type === 'error') throw recusa('Cartesia', e.status_code ?? 502, l, registrar);
        }
      }
      return { texto: p.texto, historia };
    },
    async vozes(busca, genero) {
      const q = new URLSearchParams({ limit: '100', ...(busca ? { q: busca } : {}), ...(genero ? { gender: genero === 'feminina' ? 'feminine' : 'masculine' } : {}) });
      const lista: VozNuvem[] = [];
      for (let volta = 0; volta < 10; volta++) { // o catálogo mistura idiomas: anda até achar as brasileiras
        const d = await (await pedir(cartesia, `${c().base}/voices?${q}`, { headers: naCartesia() })).json() as { data: { id: string; name: string; tagline?: string; description?: string; language: string; is_owner?: boolean; gender?: string | null; locales?: { locale: string; is_native?: boolean }[] }[]; has_more?: boolean };
        for (const v of d.data ?? []) {
          const br = !!v.locales?.some((l) => l.locale === 'pt-BR');
          if (v.language === 'pt' || br || v.is_owner) lista.push({ id: v.id, nome: v.name, genero: v.gender === 'feminine' ? 'feminina' : v.gender === 'masculine' ? 'masculina' : '', brasileira: br, minha: !!v.is_owner, descricao: v.tagline || v.description || '' });
        }
        if (!d.has_more || !d.data.length) break;
        q.set('starting_after', d.data[d.data.length - 1].id);
      }
      return lista;
    },
    async clonar({ nome, audio, tipo }) {
      const f = new FormData();
      f.set('clip', new Blob([new Uint8Array(audio)], { type: tipo }), 'voz'); f.set('name', nome); f.set('language', 'pt'); f.set('accent', 'brazilian-portuguese'); f.set('access', 'private');
      return (await (await pedir(cartesia, `${c().base}/voices/clone`, { method: 'POST', headers: naCartesia(), body: f })).json() as { id: string }).id;
    },
    async apagar(voz) { await pedir(cartesia, `${c().base}/voices/${encodeURIComponent(voz)}`, { method: 'DELETE', headers: naCartesia() }); },
  };

  const x = () => config.elevenlabs ?? { key: '', base: 'https://api.elevenlabs.io', modelo: 'eleven_v4_turbo' };
  const naEleven = () => ({ 'xi-api-key': x().key });
  const elevenlabs: Fornecedor = {
    id: 'elevenlabs', nome: 'ElevenLabs', chave: 'ELEVENLABS_API_KEY', site: 'elevenlabs.io', preco: 0.04, precoDe: 'tabela pública: US$ 0,04 por mil letras no v4 Turbo; o v4 completo custa cerca do dobro',
    modelo: () => x().modelo, pronto: () => !!x().key,
    async *falar(p, sinal) {
      const e = limite(p.jeito.expressao, 0, 1);
      const r = await pedir(elevenlabs, `${x().base}/v1/text-to-speech/${encodeURIComponent(p.voz)}/stream?output_format=pcm_${TAXA}`, {
        method: 'POST', headers: { ...naEleven(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: p.texto, model_id: x().modelo, language_code: 'pt', ...(p.fio?.texto ? { previous_text: p.fio.texto.slice(-FIO) } : {}),
          voice_settings: { stability: Math.round((0.85 - 0.55 * e) * 100) / 100, similarity_boost: 0.8, style: p.jeito.emocao === 'animada' ? 0.35 : 0, speed: limite(p.jeito.ritmo, 0.7, 1.2) },
        }),
      }, sinal);
      yield* pedacos(r.body!);
      return { texto: `${p.fio?.texto ?? ''} ${p.texto}`.trim().slice(-FIO) };
    },
    async vozes(busca, genero) {
      const lista = new Map<string, VozNuvem>();
      type V = { voice_id: string; name?: string; description?: string | null; category?: string; is_owner?: boolean; labels?: Record<string, string>; verified_languages?: { language: string; locale?: string | null; accent?: string | null }[] };
      let pagina = '';
      for (let volta = 0; volta < 5; volta++) {
        const q = new URLSearchParams({ page_size: '100', ...(busca ? { search: busca } : {}), ...(genero ? { gender: genero === 'feminina' ? 'female' : 'male' } : {}), ...(pagina ? { next_page_token: pagina } : {}) });
        const d = await (await pedir(elevenlabs, `${x().base}/v2/voices?${q}`, { headers: naEleven() })).json() as { voices: V[]; has_more?: boolean; next_page_token?: string | null };
        for (const v of d.voices ?? []) {
          const br = !!v.verified_languages?.some((l) => l.locale === 'pt-BR' || (l.language === 'pt' && /brazil/i.test(l.accent ?? ''))) || (v.labels?.language === 'pt' && /brazil/i.test(v.labels?.accent ?? ''));
          const g = v.labels?.gender, minha = !!v.is_owner && v.category !== 'premade';
          lista.set(v.voice_id, { id: v.voice_id, nome: v.name ?? v.voice_id, genero: g === 'female' ? 'feminina' : g === 'male' ? 'masculina' : '', brasileira: br, minha, descricao: v.description || v.labels?.descriptive || '' });
        }
        pagina = d.next_page_token ?? '';
        if (!d.has_more || !pagina) break;
      }
      return [...lista.values()];
    },
    async clonar({ nome, audio, tipo }) {
      const f = new FormData();
      f.set('name', nome); f.append('files', new Blob([new Uint8Array(audio)], { type: tipo }), 'voz');
      return (await (await pedir(elevenlabs, `${x().base}/v1/voices/add`, { method: 'POST', headers: naEleven(), body: f })).json() as { voice_id: string }).voice_id;
    },
    async apagar(voz) { await pedir(elevenlabs, `${x().base}/v1/voices/${encodeURIComponent(voz)}`, { method: 'DELETE', headers: naEleven() }); },
  };
  return { cartesia, elevenlabs };
}

/** Corta a resposta para falar logo: o primeiro pedaço é a primeira frase (ou até uma vírgula, se ela for longa); os outros
 *  juntam frases até um tamanho em que a entonação tem contexto. Nunca corta uma palavra. */
export function fragmentar(texto: string, primeiro = 90, resto = 240): string[] {
  const frases = texto.replace(/\s+/g, ' ').trim().match(/[^.!?…]+(?:[.!?…]+["”')]*|$)\s*/g)?.map((f) => f.trim()).filter(Boolean) ?? [];
  const partes: string[] = [];
  for (let f of frases) {
    const teto = () => (partes.length ? resto : primeiro);
    while (f.length > teto()) {
      const max = teto(), ate = f.slice(0, max);
      let corte = Math.max(ate.lastIndexOf(', '), ate.lastIndexOf('; '), ate.lastIndexOf(': '), ate.lastIndexOf(' — ')) + 1;
      if (corte < 18) corte = partes.length ? ate.lastIndexOf(' ') : 0; // sem vírgula no começo: melhor a frase inteira do que uma pausa no meio dela
      if (!corte) { if (f.length <= resto) break; corte = f.slice(0, resto).lastIndexOf(' ') || resto; }
      partes.push(f.slice(0, corte).trim());
      f = f.slice(corte).trim();
    }
    if (!f) continue;
    const ultimo = partes.length - 1;
    if (ultimo >= 1 && partes[ultimo].length + f.length < resto && /[.!?…]["”')]*$/.test(partes[ultimo])) partes[ultimo] += ` ${f}`;
    else partes.push(f);
  }
  return partes;
}
