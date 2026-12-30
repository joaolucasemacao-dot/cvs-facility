// "Ensine o Joe" (cliente da revenda): um áudio só. Antes de começar, a dica "fale como se fosse um funcionário seu";
// durante a fala, uma pergunta por vez aparece e as que ela já respondeu ficam marcadas.
import { Ic } from './Ic';
import { n, gen } from '../lib/nomes';
import { useEffect, useRef, useState } from 'react';
import { Check, Mic, PenLine, Square } from 'lucide-react';
import { useRecorder, falaServe, fmtDuration, prepararFala } from '../lib/speech';
import { CELULAR } from '../lib/aparelho';
import { cls } from '../lib/util';
import { nomesCom, planoCliente } from '../agents/registry';
import { toast } from './ui';

export const PERGUNTAS_JOE: { id: string; texto: string; curto: string; cobre: RegExp }[] = [
  { id: 'negocio', curto: 'O que vende', texto: 'O que a sua empresa vende ou faz?', cobre: /\b(vend|fazemos|trabalh|somos|atendemos|loja|cl[ií]nica|pizzaria|restaurante|sal[aã]o|academia|servi[cç]o|produto)\w*/i },
  { id: 'precos', curto: 'Preços', texto: 'Quanto custam os principais produtos ou serviços?', cobre: /\b(r\$|reais|pre[cç]o|custa|valor|\d+\s*(reais|conto))/i },
  { id: 'horario', curto: 'Horário', texto: 'Qual é o horário de atendimento? Faz entrega ou é no local?', cobre: /\b(hor[aá]rio|abre|abrimos|fecha|fechamos|segunda|ter[cç]a|s[aá]bado|domingo|\d{1,2}\s*h|entrega)/i },
  { id: 'pagamento', curto: 'Pagamento', texto: 'Como os clientes podem pagar?', cobre: /\b(pix|cart[aã]o|dinheiro|boleto|parcel|cr[eé]dito|d[eé]bito)/i },
  { id: 'jeito', curto: 'Jeito de falar', texto: n('Como o Joe deve falar com os clientes? Mais sério ou mais descontraído?'), cobre: /\b(descontra|formal|educad|simp[aá]tic|s[eé]rio|carinhos|emoji|jeito|tratar|chamar o cliente)/i },
  { id: 'nunca', curto: 'O que nunca fazer', texto: n('O que o Joe nunca pode prometer ou fazer?'), cobre: /\b(nunca|n[aã]o pode|jamais|proibid|n[aã]o d[aá]|sem me perguntar)/i },
  { id: 'chamar', curto: 'Quando te chamar', get texto() { return `Em quais casos ${gen('joe', 'ele', 'ela')} deve chamar você?`; }, cobre: /\b(me cham|me avis|falar comigo|reclama|me passa|passar pra mim|urgente)/i },
];
// quem contratou a Jesse também conta como quer os posts; sem o Joe, saem as perguntas que são só dele
const PERGUNTA_JESSE = { id: 'posts', curto: 'Cara dos posts', texto: 'Como você quer os posts do Instagram? Que cores e que estilo combinam com a sua marca?', cobre: /\b(post|instagram|cor(es)?\b|estilo|foto|marca|arte|eleg|colorid|moderno|minimal)/i };
export function perguntasDoPlano() {
  const p = planoCliente();
  if (!p) return PERGUNTAS_JOE;
  const base = p.includes('joe') ? PERGUNTAS_JOE : PERGUNTAS_JOE.filter((q) => !['jeito', 'nunca', 'chamar'].includes(q.id));
  return p.includes('mac') ? [...base, PERGUNTA_JESSE] : base;
}
const tituloDoPlano = () => { const p = planoCliente(); return p && p.length === 1 ? `Ensine ${nomesCom(p)}` : 'Ensine a sua equipe'; };
const MINIMO = 40; // segundos

export function VozDoJoe({ onConcluir, onDepois }: { onConcluir: (texto: string, segundos: number) => void; onDepois?: () => void }) {
  const PERGUNTAS = perguntasDoPlano();
  const rec = useRecorder();
  const [partes, setPartes] = useState<string[]>([]);
  const [seg0, setSeg0] = useState(0);
  const [escrever, setEscrever] = useState(() => !falaServe()); // sem jeito de ouvir neste celular: começa pelo texto, com o 🎤 do teclado
  const [texto, setTexto] = useState('');
  const parar = useRef(rec.stop);
  parar.current = rec.stop;
  useEffect(() => { prepararFala(); return () => { void parar.current(); }; }, []);

  const falado = [...partes, rec.recording ? rec.live : ''].join(' ').replace(/\s+/g, ' ').trim();
  const total = seg0 + (rec.recording ? rec.elapsed : 0);
  const feitas = PERGUNTAS.filter((p) => p.cobre.test(falado)).map((p) => p.id);
  const faltam = PERGUNTAS.filter((p) => !feitas.includes(p.id));
  const agora = faltam.length ? faltam[Math.floor(total / 15) % faltam.length] : null;
  const comecou = total > 0 || rec.recording;
  const pode = total >= MINIMO || feitas.length >= 4;

  const alternar = async () => {
    if (rec.recording) { const r = await rec.stop(); setSeg0((s) => s + r.durationSec); if (r.transcript.trim()) setPartes((p) => [...p, r.transcript.trim()]); }
    else await rec.start();
  };
  const concluir = async () => {
    let ps = partes, s = seg0;
    if (rec.recording) { const r = await rec.stop(); s += r.durationSec; if (r.transcript.trim()) ps = [...partes, r.transcript.trim()]; }
    const t = ps.join(' ').trim();
    if (t.length < 80) { setPartes(ps); setSeg0(s); return toast.err('Não consegui entender a fala. Tente mais perto do microfone, ou escreva.'); }
    onConcluir(t, s);
  };

  if (escrever) return (
    <div className="voz-joe">
      <h2 className="onboard-title">{tituloDoPlano()}</h2>
      <p className="small text2">Conte como explicaria para um funcionário novo. Use as perguntas abaixo como roteiro.</p>
      {CELULAR && <p className="voz-teclado"><span aria-hidden><Ic e="🎤" /></span> <span>Dá para <b>falar aqui também</b>: toque no campo e depois no microfone do teclado do seu celular.</span></p>}
      <ul className="voz-perguntas mt12">{PERGUNTAS.map((p) => <li key={p.id} className={cls(p.cobre.test(texto) && 'ok')}>{p.cobre.test(texto) ? <Check size={14} /> : <span className="pt" />}{p.texto}</li>)}</ul>
      <textarea className="textarea mt12" style={{ minHeight: 200 }} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Ex.: Somos a Pizzaria do Zé. A pizza grande custa R$ 69…" />
      <div className="row between mt16" style={{ gap: 8, flexWrap: 'wrap' }}>
        {falaServe() ? <button className="btn ghost sm" onClick={() => setEscrever(false)}><Mic size={14} /> Prefiro gravar</button> : onDepois ? <button className="btn ghost sm" onClick={onDepois}>Fazer depois</button> : <span />}
        <button className="btn primary" disabled={texto.trim().length < 80} onClick={() => onConcluir(texto.trim(), 0)}><Check size={16} /> Pronto</button>
      </div>
    </div>
  );

  return (
    <div className="voz-joe">
      <h2 className="onboard-title">{tituloDoPlano()}</h2>
      <p className={cls('voz-dica', comecou && 'some')}>Toque no microfone e <b>fale como se estivesse explicando para um funcionário novo</b>. Vou te fazendo as perguntas.</p>
      <button className={cls('mic-grande', rec.recording && 'on')} onClick={() => void alternar()} aria-label={rec.recording ? 'Pausar' : 'Gravar'} style={{ ['--p' as string]: Math.min(1, total / 150), ['--nivel' as string]: rec.level }}>
        {rec.recording ? <Square size={34} /> : <Mic size={40} />}
      </button>
      <p className="voz-tempo">{fmtDuration(total)}{rec.recording ? ' · ouvindo' : comecou ? ' · pausado' : ''}</p>
      {comecou && (agora ? (
        <div className="voz-pergunta" key={agora.id}>
          <span className="xsmall muted">Pergunta {PERGUNTAS.indexOf(agora) + 1} de {PERGUNTAS.length}</span>
          <b>{agora.texto}</b>
        </div>
      ) : <div className="voz-pergunta ok"><b>Perfeito! Você respondeu tudo.</b><span className="xsmall muted">Pode concluir quando quiser.</span></div>)}
      {comecou && <div className="voz-chips">{PERGUNTAS.map((p) => <span key={p.id} className={cls('chip', feitas.includes(p.id) && 'good')}>{feitas.includes(p.id) && <Check size={12} />} {p.curto}</span>)}</div>}
      {rec.recording && !rec.aoVivo && !rec.live && <p className="xsmall muted">Está gravando. {CELULAR ? 'O texto aparece quando você terminar.' : 'O texto aparece alguns segundos depois, ou quando você terminar.'}</p>}
      {comecou && falado && <p className="xsmall muted voz-entendi">“{falado.length > 170 ? `…${falado.slice(-170)}` : falado}”</p>}
      {rec.error && <p className="xsmall" style={{ color: 'var(--bad)' }}>{rec.error}</p>}
      {rec.recording && rec.mudo && !rec.live.trim() && <p className="xsmall muted">Não estou ouvindo nada. Confira se o navegador tem permissão para o microfone.</p>}
      <div className="col mt16" style={{ gap: 10, alignItems: 'center' }}>
        <button className="btn primary" disabled={!pode} onClick={() => void concluir()}><Check size={16} /> Pronto, pode montar</button>
        {!pode && comecou && <span className="xsmall muted">Fale mais um pouquinho ({fmtDuration(Math.max(0, MINIMO - total))}) ou responda mais perguntas.</span>}
        <div className="row wrap" style={{ gap: 8, justifyContent: 'center' }}>
          <button className="btn ghost sm" onClick={async () => { if (rec.recording) await alternar(); setTexto(falado); setEscrever(true); }}><PenLine size={14} /> Prefiro escrever</button>
          {onDepois && <button className="btn ghost sm" onClick={async () => { if (rec.recording) await rec.stop(); onDepois(); }}>Fazer depois</button>}
        </div>
      </div>
    </div>
  );
}
