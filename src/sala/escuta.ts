// Mede a conversa no aparelho de quem está nela: quem fala, quanto a resposta demora e em quanto tempo o avatar se cala quando
// alguém entra por cima. É o tempo que a pessoa sente, com a rede e tudo, e não o que o servidor acha que levou.
interface Lado { origem: MediaStreamAudioSourceNode | null; analise: AnalyserNode; faixa: MediaStreamTrack | null; nivel: number; fundo: number; falando: boolean; desde: number; ultimo: number; alto: number }

export interface Avisos {
  eu?: (falando: boolean) => void;
  outro?: (falando: boolean) => void;
  /** do fim da minha voz ao primeiro som dele */
  resposta?: (ms: number) => void;
  /** do começo da minha voz (ou do toque em interromper) ao silêncio dele */
  cortou?: (ms: number, por: 'voz' | 'botao') => void;
  /** o microfone está ligado, mas não chega som nenhum */
  semSom?: (sem: boolean) => void;
}

const PASSO = 40;

export class Escuta {
  private ctx: AudioContext | null = null;
  private dado = new Float32Array(512);
  private lados: Record<'eu' | 'outro', Lado> | null = null;
  private relogio = 0;
  private a: Avisos;
  private falei = 0; // quanto a pessoa falou desde a última resposta
  private corte: { em: number; por: 'voz' | 'botao'; meu: number } | null = null;
  private mudo = 0;
  private avisado = false;
  private jaOuvi = false;
  /** o microfone está ligado? Desligado, o silêncio dele não é defeito. */
  ligado = false;

  constructor(a: Avisos) {
    this.a = a;
    try {
      this.ctx = new AudioContext();
      const lado = (): Lado => { const analise = this.ctx!.createAnalyser(); analise.fftSize = 512; return { origem: null, analise, faixa: null, nivel: 0, fundo: 0.002, falando: false, desde: 0, ultimo: 0, alto: 0 }; };
      this.lados = { eu: lado(), outro: lado() };
      this.relogio = window.setInterval(() => this.passo(), PASSO);
    } catch { /* sem medidor, a conversa funciona do mesmo jeito */ }
  }

  por(quem: 'eu' | 'outro', faixa: MediaStreamTrack | null) {
    const l = this.lados?.[quem];
    if (!l || l.faixa === faixa) return;
    l.origem?.disconnect(); l.origem = null; l.faixa = faixa; l.nivel = 0;
    if (quem === 'eu') { this.jaOuvi = false; this.mudo = 0; }
    if (faixa) try { l.origem = this.ctx!.createMediaStreamSource(new MediaStream([faixa])); l.origem.connect(l.analise); } catch { l.faixa = null; }
  }

  get meu() { return this.lados?.eu.nivel ?? 0; }
  get dele() { return this.lados?.outro.nivel ?? 0; }
  get eleFala() { return this.lados?.outro.falando ?? false; }
  acordar() { void this.ctx?.resume().catch(() => undefined); }
  apertou() { if (this.eleFala) this.corte = { em: performance.now(), por: 'botao', meu: 0 }; }
  parar() { clearInterval(this.relogio); void this.ctx?.close().catch(() => undefined); this.ctx = null; this.lados = null; }

  private medir(l: Lado, agora: number, piso: number, solta: number): 'comecou' | 'parou' | null {
    l.analise.getFloatTimeDomainData(this.dado);
    let s = 0;
    for (const v of this.dado) s += v * v;
    l.nivel = l.origem ? Math.sqrt(s / this.dado.length) : 0;
    // o ruído da sala sobe devagar e desce depressa: ventilador não conta como voz
    l.fundo += (l.nivel - l.fundo) * (l.nivel < l.fundo ? 0.2 : 0.002);
    if (l.nivel > Math.max(piso, l.fundo * 3.5)) { l.alto += PASSO; l.ultimo = agora; if (l.alto === PASSO) l.desde = agora; } else if (agora - l.ultimo > 160) l.alto = 0;
    if (!l.falando && l.alto >= 80) { l.falando = true; return 'comecou'; }
    if (l.falando && agora - l.ultimo > solta) { l.falando = false; return 'parou'; }
    return null;
  }

  private passo() {
    if (!this.lados || !this.ctx) return;
    if (document.hidden) { this.falei = 0; this.corte = null; return; } // em segundo plano o relógio do navegador atrasa
    const agora = performance.now(), { eu, outro } = this.lados;
    const m = this.medir(eu, agora, 0.012, 450), o = this.medir(outro, agora, 0.004, 320);
    if (eu.falando) this.falei += PASSO;
    if (m) { this.a.eu?.(eu.falando); if (eu.falando && outro.falando && !this.corte) this.corte = { em: eu.desde, por: 'voz', meu: 0 }; }
    if (this.corte && eu.falando) this.corte.meu += PASSO;
    if (o) {
      this.a.outro?.(outro.falando);
      if (o === 'comecou') { if (this.falei >= 240 && !eu.falando) { const ms = outro.desde - eu.ultimo; if (ms > 0 && ms < 30_000) this.a.resposta?.(Math.round(ms)); } this.falei = 0; }
      else if (this.corte) { const c = this.corte, ms = outro.ultimo - c.em; if (ms >= 0 && (c.por === 'botao' || c.meu >= 300)) this.a.cortou?.(Math.round(ms), c.por); this.corte = null; }
    }
    if (this.corte && agora - this.corte.em > 3000) this.corte = null; // ele seguiu falando: era só um “aham”
    if (this.ligado && eu.origem) {
      if (eu.nivel > 0.0008) { this.jaOuvi = true; this.mudo = 0; } else this.mudo += PASSO;
      const sem = !this.jaOuvi && this.mudo > 7000;
      if (sem !== this.avisado) { this.avisado = sem; this.a.semSom?.(sem); }
    }
  }
}
