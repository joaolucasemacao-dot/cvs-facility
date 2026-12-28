// Junta o que foi medido numa conversa. Só números medidos: o que o navegador não informa fica de fora, não vira zero.
import type { Medidas } from './sala';

export interface Resumo { n: number; meio: number; pior: number; menor: number }
export interface Relatorio {
  motor: 'cvs' | 'nuance'; segundos: number;
  /** do toque em conversar até o rosto aparecer, e até o primeiro som */
  abriu: number | null; primeiraFala: number | null;
  resposta: Resumo | null; corteVoz: Resumo | null; corteBotao: Resumo | null; quedas: number; volta: Resumo | null; voltaForcada: number | null;
  atraso: Resumo | null; quadros: Resumo | null; travou: number; perda: Resumo | null; tapado: Resumo | null; variacao: Resumo | null; sincronia: Resumo | null; kbps: Resumo | null; largura: number; altura: number;
  /** segundos em que os dois falaram ao mesmo tempo, com ela me ouvindo */
  juntos: number; minhas: number; dela: number;
  tratamento: { eco: boolean; ruido: boolean; volume: boolean } | null; microfone: boolean; camera: boolean;
  /** o caminho de cada resposta no servidor, em ms (só no motor da CVS) */
  etapas: Record<string, Resumo>; celular: boolean; erro: string | null;
}

/** o do meio, o pior de cada dez e o menor */
export function resumir(l: (number | null | undefined)[]): Resumo | null {
  const v = l.filter((x): x is number => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const em = (q: number) => v[Math.min(v.length - 1, Math.ceil(q * v.length) - 1)];
  const m = v.length / 2, meio = v.length % 2 ? v[Math.floor(m)] : Math.round((v[m - 1] + v[m]) / 2 * 10) / 10;
  return { n: v.length, meio, pior: em(0.9), menor: v[0] };
}

const ETAPAS = ['turn_ms', 'asr_ms', 'llm_first_ms', 'llm_sentence_ms', 'tts_first_ms', 'first_audio_ms', 'content_ms'];

export class Caderno {
  private inicio = performance.now();
  private amostras: Partial<Medidas>[] = [];
  private respostas: number[] = [];
  private cortes: { ms: number; por: 'voz' | 'botao' }[] = [];
  private voltas: number[] = [];
  private servidor: Record<string, number>[] = [];
  private caiu = 0; private eu = 0; private ela = 0;
  private juntos = 0;
  private forcada: number | null = null;
  private abriu: number | null = null; private falou: number | null = null;
  microfone = false; camera = false; minhas = 0; dela = 0; tratamento: Relatorio['tratamento'] = null; erro: string | null = null;
  readonly motor: 'cvs' | 'nuance'; readonly comecou = Date.now();
  constructor(motor: 'cvs' | 'nuance') { this.motor = motor; }

  private agora() { return performance.now(); }
  rosto() { this.abriu ??= Math.round(this.agora() - this.inicio); }
  amostra(m: Partial<Medidas>) { this.amostras.push(m); }
  resposta(ms: number) { this.respostas.push(ms); }
  corte(ms: number, por: 'voz' | 'botao') { this.cortes.push({ ms, por }); }
  etapas(m: Record<string, number>) { this.servidor.push(m); }
  voltaForcada(ms: number) { this.forcada = ms; }
  falando(quem: 'eu' | 'ela', sim: boolean) {
    const a = this.agora();
    if (this.eu && this.ela) this.juntos += (a - Math.max(this.eu, this.ela)) / 1000;
    this[quem] = sim ? a : 0;
    if (quem === 'ela' && sim) this.falou ??= Math.round(a - this.inicio);
  }
  conexao(e: string) {
    if (e === 'voltando' && !this.caiu) this.caiu = this.agora();
    else if (e === 'ligada' && this.caiu) { this.voltas.push(Math.round(this.agora() - this.caiu)); this.caiu = 0; }
  }
  get ultima() { return this.respostas.at(-1) ?? null; }

  fechar(): Relatorio {
    const de = (k: keyof Medidas) => resumir(this.amostras.map((m) => m[k] as number | null | undefined)), cortes = (por: string) => resumir(this.cortes.filter((c) => c.por === por).map((c) => c.ms)), ultima = this.amostras.at(-1);
    return {
      motor: this.motor, segundos: Math.round((this.agora() - this.inicio) / 1000), abriu: this.abriu, primeiraFala: this.falou, resposta: resumir(this.respostas), corteVoz: cortes('voz'), corteBotao: cortes('botao'),
      quedas: this.voltas.length + (this.caiu ? 1 : 0), volta: resumir(this.voltas), voltaForcada: this.forcada, atraso: de('atraso'), quadros: de('fps'), travou: Math.round(this.amostras.reduce((t, m) => t + (m.travou ?? 0), 0) * 10) / 10,
      perda: de('perda'), tapado: de('tapado'), variacao: de('variacao'), sincronia: de('sincronia'), kbps: de('kbps'), largura: ultima?.largura ?? 0, altura: ultima?.altura ?? 0, juntos: Math.round(this.juntos * 10) / 10, minhas: this.minhas, dela: this.dela,
      tratamento: this.tratamento, microfone: this.microfone, camera: this.camera, celular: typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches, erro: this.erro,
      etapas: Object.fromEntries(ETAPAS.map((k) => [k, resumir(this.servidor.map((m) => m[k]))] as const).filter((x): x is [string, Resumo] => !!x[1])),
    };
  }
}
