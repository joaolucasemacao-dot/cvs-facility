// Tela minimalista: só o microfone e "Explique como é a sua empresa". Mínimo de 3 minutos.
// Enquanto a pessoa fala, aparecem lembretes do que ainda falta contar.
import { useEffect, useRef, useState } from 'react';
import { Mic, Pause, Check, PenLine, Sparkles } from 'lucide-react';
import { useRecorder, falaServe, fmtDuration } from '../lib/speech';
import { useHost } from '../lib/host';
import { temFerramenta, temNoPlano, type AgentId } from '../agents/registry';
import type { FerramentaId } from '../lib/ferramentas';
import { LEMBRETES, MINIMO_SEGUNDOS, lembreteDaVez } from '../lib/explicacao';
import { cls } from '../lib/util';
import { toast } from './ui';

export function ExplicarEmpresa({ onConcluir, onDepois }: { onConcluir: (transcricao: string, segundos: number) => void; onDepois?: () => void }) {
  const rec = useRecorder();
  useHost((h) => h.dictation);
  const [partes, setPartes] = useState<string[]>([]);
  const [segAnteriores, setSegAnteriores] = useState(0);
  const [escrever, setEscrever] = useState(false);
  const [texto, setTexto] = useState('');
  const pararRef = useRef(rec.stop);
  pararRef.current = rec.stop;
  useEffect(() => () => { void pararRef.current(); }, []);

  const falado = [...partes, rec.recording ? rec.live : ''].join(' ').replace(/\s+/g, ' ').trim();
  const total = segAnteriores + (rec.recording ? rec.elapsed : 0);
  const falta = Math.max(0, MINIMO_SEGUNDOS - total);
  const [lista] = useState(() => LEMBRETES.filter((l) => !l.para || l.para.split('|').some((x) => temNoPlano(x as AgentId) || temFerramenta(x as FerramentaId))));
  const { lembrete, cobertos } = lembreteDaVez(falado, total, lista);
  const semTranscricao = rec.recording && rec.mudo && !rec.live.trim();
  const progresso = Math.min(1, total / MINIMO_SEGUNDOS);

  const alternar = async () => {
    if (rec.recording) {
      const r = await rec.stop();
      setSegAnteriores((s) => s + r.durationSec);
      if (r.transcript.trim()) setPartes((p) => [...p, r.transcript.trim()]);
    } else {
      await rec.start();
    }
  };
  const concluir = async () => {
    let partesFinais = partes;
    let seg = segAnteriores;
    if (rec.recording) {
      const r = await rec.stop();
      seg += r.durationSec;
      if (r.transcript.trim()) partesFinais = [...partes, r.transcript.trim()];
    }
    const t = partesFinais.join(' ').trim();
    if (seg < MINIMO_SEGUNDOS) { setSegAnteriores(seg); setPartes(partesFinais); return toast.err(`Fale mais um pouco: o mínimo é 3 minutos (faltam ${fmtDuration(MINIMO_SEGUNDOS - seg)}).`); }
    if (t.length < 200) { setSegAnteriores(seg); setPartes(partesFinais); return toast.err('Não consegui entender a fala. Tente de novo mais perto do microfone, ou escreva.'); }
    onConcluir(t, seg);
  };

  if (escrever) {
    return (
      <div className="explicar">
        <h2 className="onboard-title">Explique como é a sua empresa</h2>
        <p className="small text2">Escreva como explicaria para um funcionário novo: o que a empresa faz, serviços e preços, como atender no WhatsApp, gastos fixos, horários, Instagram, equipe.</p>
        <textarea className="textarea" style={{ minHeight: 220 }} value={texto} onChange={(e) => setTexto(e.target.value)} />
        <div className="row between wrap" style={{ gap: 8 }}>
          <button className="btn ghost sm" onClick={() => setEscrever(false)}><Mic size={14} /> Prefiro falar</button>
          <span className="xsmall muted">{texto.trim().length < 600 ? `Escreva pelo menos 600 caracteres (faltam ${600 - texto.trim().length}).` : 'Ótimo.'}</span>
          <button className="btn primary" disabled={texto.trim().length < 600} onClick={() => onConcluir(texto.trim(), 0)}><Check size={16} /> Concluir</button>
        </div>
      </div>
    );
  }

  return (
    <div className="explicar">
      <h2 className="onboard-title" style={{ textAlign: 'center' }}>Explique como é a sua empresa</h2>
      <button className={cls('mic-grande', rec.recording && 'on')} onClick={() => void alternar()} aria-label={rec.recording ? 'Pausar' : 'Gravar'} style={{ ['--p' as string]: progresso, ['--nivel' as string]: rec.level }}>
        <span className="anel" />
        {rec.recording ? <Pause size={34} /> : <Mic size={34} />}
      </button>
      <div className="col" style={{ alignItems: 'center', gap: 2 }}>
        <b className="num" style={{ fontSize: 22 }}>{fmtDuration(total)}</b>
        <span className="xsmall muted">{falta ? `mínimo 3:00 · faltam ${fmtDuration(falta)}` : 'Já pode concluir — ou continue contando detalhes'}</span>
      </div>
      <div className="lembrete" key={lembrete?.id ?? 'fim'}>
        {!rec.recording && total === 0 ? 'Toque no microfone e fale à vontade, como se explicasse para um funcionário novo.' : lembrete ? lembrete.texto : 'Muito bom! Conte exceções, dúvidas comuns dos clientes e o que você nunca quer que aconteça.'}
      </div>
      <div className="row" style={{ gap: 4 }} aria-label={`${cobertos.length} de ${lista.length} assuntos falados`}>
        {lista.map((l) => <span key={l.id} title={l.texto} className={cls('pontinho', cobertos.includes(l.id) && 'on')} />)}
      </div>
      {falado && <p className="xsmall muted ao-vivo">…{falado.slice(-160)}</p>}
      {rec.error && <p className="xsmall" style={{ color: 'var(--bad)' }}>{rec.error}</p>}
      {(semTranscricao || !falaServe()) && <p className="xsmall" style={{ color: 'var(--bad)' }}>{semTranscricao ? 'Não estou ouvindo nada. Confira a permissão do microfone.' : 'Aqui não dá para gravar. Toque em "Escrever": no celular, o microfone do teclado também dita.'}</p>}
      <button className="btn primary" disabled={total < MINIMO_SEGUNDOS} onClick={() => void concluir()}><Sparkles size={16} /> Montar a configuração</button>
      <div className="row wrap" style={{ gap: 10, justifyContent: 'center' }}>
        <button className="btn ghost sm" onClick={async () => { if (rec.recording) await alternar(); setTexto(falado); setEscrever(true); }}><PenLine size={14} /> Escrever em vez de falar</button>
        {onDepois && <button className="btn ghost sm" onClick={async () => { if (rec.recording) await rec.stop(); onDepois(); }}>Fazer depois</button>}
      </div>
    </div>
  );
}
