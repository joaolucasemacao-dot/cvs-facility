// "Agora vamos personalizar seus agentes": cada agente faz as perguntas dele e o dono responde em áudio.
// As respostas viram o cérebro de cada agente. O Joe só fecha com todas as perguntas respondidas (ou "não se aplica").
import { n } from '../lib/nomes';
import { useEffect, useRef, useState } from 'react';
import { Mic, Pause, Check, PenLine, ChevronRight, CircleCheck, Circle } from 'lucide-react';
import { AGENTS, planoCliente } from '../agents/registry';
import { AgentAvatar } from './AgentAvatar';
import { Spinner, toast } from './ui';
import { useRecorder, fmtDuration } from '../lib/speech';
import { cls } from '../lib/util';
import { EXIGE_TODAS, ORDEM as ORDEM_TODOS, perguntaDaVez, type AgentePersonalizavel, type Pergunta } from '../lib/personalizar';
import { perguntasPara, processarRespostas, registrarAceite, salvarPersonalizacao } from '../services/personalizar';

type Fase = 'gravar' | 'processando' | 'revisar';

function Gravador({ agente, perguntas, texto, onTexto, onTerminar, onPular, foco }: {
  agente: AgentePersonalizavel; perguntas: Pergunta[]; texto: string; onTexto: (t: string, seg: number) => void; onTerminar: () => void; onPular?: () => void; foco?: number;
}) {
  const rec = useRecorder();
  const [escrever, setEscrever] = useState(false);
  const pararRef = useRef(rec.stop);
  pararRef.current = rec.stop;
  useEffect(() => () => { void pararRef.current(); }, []);
  const a = AGENTS[agente];
  const falado = `${texto} ${rec.recording ? rec.live : ''}`.trim();
  const { atual, respondidas } = perguntaDaVez(perguntas, falado, rec.elapsed);
  const mostrar = foco ?? atual;
  const alternar = async () => {
    if (rec.recording) { const r = await rec.stop(); if (r.transcript.trim()) onTexto(r.transcript.trim(), r.durationSec); }
    else await rec.start();
  };
  const terminar = async () => {
    if (rec.recording) { const r = await rec.stop(); if (r.transcript.trim()) onTexto(r.transcript.trim(), r.durationSec); }
    onTerminar();
  };
  return (
    <div className="explicar">
      <div className="row" style={{ gap: 12, justifyContent: 'center' }}><AgentAvatar id={agente} size={56} /><div style={{ textAlign: 'left' }}><b>{a.name}</b><div className="xsmall text2">{a.role}</div></div></div>
      <h2 className="onboard-title" style={{ fontSize: 24 }}>Explique como {a.name} deve trabalhar</h2>
      {escrever ? (
        <textarea className="textarea" style={{ minHeight: 160 }} value={texto} onChange={(e) => onTexto(`\u0000${e.target.value}`, 0)} placeholder="Responda às perguntas abaixo com as suas palavras." />
      ) : (
        <>
          <button className={cls('mic-grande', rec.recording && 'on')} onClick={() => void alternar()} aria-label={rec.recording ? 'Pausar' : 'Gravar'} style={{ ['--p' as string]: respondidas.filter(Boolean).length / perguntas.length, ['--nivel' as string]: rec.level }}>
            <span className="anel" />{rec.recording ? <Pause size={34} /> : <Mic size={34} />}
          </button>
          <span className="xsmall muted">{rec.recording ? fmtDuration(rec.elapsed) : 'Toque no microfone e responda falando'}</span>
        </>
      )}
      <div className="lembrete" key={mostrar}>{mostrar >= 0 ? perguntas[mostrar].texto : `Ótimo! ${a.name} já tem o que precisa. Pode acrescentar detalhes ou terminar.`}</div>
      <ul className="perguntas-lista">
        {perguntas.map((pg, i) => <li key={pg.texto} className={cls(respondidas[i] && 'ok', i === mostrar && 'atual')}>{respondidas[i] ? <CircleCheck size={15} /> : <Circle size={15} />} {pg.texto}</li>)}
      </ul>
      {falado && !escrever && <p className="xsmall muted ao-vivo">…{falado.slice(-160)}</p>}
      {rec.error && <p className="xsmall" style={{ color: 'var(--bad)' }}>{rec.error}</p>}
      <button className="btn primary" disabled={falado.replace(/\u0000/g, '').trim().length < 40} onClick={() => void terminar()}><Check size={16} /> Terminei de explicar</button>
      <div className="row" style={{ gap: 14 }}>
        {!escrever && <button className="btn ghost sm" onClick={async () => { if (rec.recording) await alternar(); setEscrever(true); }}><PenLine size={14} /> Escrever</button>}
        {onPular && <button className="btn ghost sm" onClick={async () => { if (rec.recording) await rec.stop(); onPular(); }}>Pular {a.name} por agora</button>}
      </div>
    </div>
  );
}

const ordemDoPlano = () => { const p = planoCliente(); return p ? ORDEM_TODOS.filter((a) => p.includes(a)) : ORDEM_TODOS; };

export function PersonalizarAgentes({ onFim, onDepois }: { onFim: () => void; onDepois?: () => void }) {
  const ORDEM = ordemDoPlano();
  const [perguntas, setPerguntas] = useState<Record<AgentePersonalizavel, Pergunta[]> | null>(null);
  const [inicio, setInicio] = useState(true);
  const [idx, setIdx] = useState(0);
  const [fase, setFase] = useState<Fase>('gravar');
  const [texto, setTexto] = useState('');
  const [seg, setSeg] = useState(0);
  const [instr, setInstr] = useState('');
  const [faltando, setFaltando] = useState<number[]>([]);
  const [na, setNa] = useState<number[]>([]);
  const [foco, setFoco] = useState<number | undefined>();
  const [feitos, setFeitos] = useState<AgentePersonalizavel[]>([]);
  const [aceite, setAceite] = useState(false);
  useEffect(() => { void perguntasPara().then(setPerguntas); }, []);
  if (!perguntas) return <div className="col" style={{ alignItems: 'center', gap: 12, padding: '40px 0' }}><Spinner /><span className="small">Preparando as perguntas de cada agente para o seu tipo de negócio…</span></div>;
  const agente = ORDEM[idx];
  const lista = perguntas[agente];
  const fim = idx >= ORDEM.length;

  const proximo = () => { setIdx((i) => i + 1); setFase('gravar'); setTexto(''); setSeg(0); setInstr(''); setFaltando([]); setNa([]); setFoco(undefined); };
  const processar = async () => {
    setFase('processando');
    const r = await processarRespostas(agente, lista, texto);
    setInstr(r.instrucoes); setFaltando(r.faltando); setFoco(undefined); setFase('revisar');
  };
  const pendentes = faltando.filter((i) => !na.includes(i));
  const podeSalvar = !EXIGE_TODAS[agente] || pendentes.length === 0;

  if (inicio) {
    return (
      <div className="explicar">
        <h2 className="onboard-title">Agora vamos personalizar seus agentes</h2>
        <p className="small text2" style={{ maxWidth: 480 }}>Cada um vai te fazer as perguntas dele. Responda falando, do seu jeito. É isso que vira o cérebro deles. Quanto mais completo, menos chance de erro.</p>
        <div className="row wrap" style={{ gap: 10, justifyContent: 'center' }}>{ORDEM.map((a) => <div key={a} className="col" style={{ alignItems: 'center', gap: 4 }}><AgentAvatar id={a} size={44} /><span className="xsmall">{AGENTS[a].name}</span></div>)}</div>
        <button className="btn primary" onClick={() => setInicio(false)}>{n("Começar pelo Joe ")}<ChevronRight size={16} /></button>
        {onDepois && <button className="btn ghost sm" onClick={onDepois}>Fazer depois</button>}
        <p className="xsmall muted">{n("O Hamilton (notas fiscais) fica para depois: as regras dele você define em outro momento.")}</p>
      </div>
    );
  }

  if (fim) {
    return (
      <div className="explicar">
        <h2 className="onboard-title">Equipe personalizada</h2>
        <p className="small text2">{feitos.length ? `Personalizados: ${feitos.map((a) => AGENTS[a].name).join(', ')}.` : 'Nenhum agente foi personalizado agora.'} Dá para refazer quando quiser em Ajustes.</p>
        <label className="card tight row" style={{ gap: 10, textAlign: 'left', maxWidth: 520, cursor: 'pointer' }}>
          <input type="checkbox" checked={aceite} onChange={(e) => setAceite(e.target.checked)} style={{ width: 20, height: 20, flex: 'none' }} />
          <span className="small">Revisei as instruções. Os agentes vão atender e agir conforme o que eu ensinei, e eu respondo pelas regras que passei (preços, descontos, promessas).</span>
        </label>
        <button className="btn primary" disabled={!aceite} onClick={() => { registrarAceite(); onFim(); }}><Check size={16} /> Concluir</button>
      </div>
    );
  }

  return (
    <div>
      <div className="row" style={{ gap: 6, justifyContent: 'center', marginBottom: 8 }} aria-label={`Agente ${idx + 1} de ${ORDEM.length}`}>
        {ORDEM.map((a, i) => <span key={a} className={cls('pontinho', (i < idx || feitos.includes(a)) && 'on')} style={i === idx ? { outline: '2px solid var(--ink)', outlineOffset: 2 } : undefined} />)}
      </div>
      {fase === 'gravar' && (
        <Gravador agente={agente} perguntas={lista} texto={texto} foco={foco}
          onTexto={(t, s) => { if (t.startsWith('\u0000')) setTexto(t.slice(1)); else { setTexto((x) => `${x} ${t}`.trim()); setSeg((x) => x + s); } }}
          onTerminar={() => void processar()}
          onPular={EXIGE_TODAS[agente] ? undefined : proximo} />
      )}
      {fase === 'processando' && <div className="col" style={{ alignItems: 'center', gap: 12, padding: '40px 0' }}><Spinner /><span className="small">{AGENTS[agente].name} está organizando o que você explicou…</span></div>}
      {fase === 'revisar' && (
        <div className="col" style={{ gap: 12 }}>
          <div className="row" style={{ gap: 10 }}><AgentAvatar id={agente} size={40} /><h3 style={{ fontSize: 18 }}>{AGENTS[agente].name} entendeu assim</h3></div>
          <textarea className="textarea" style={{ minHeight: 150 }} value={instr} onChange={(e) => setInstr(e.target.value)} />
          {faltando.length > 0 && (
            <div className="card tight col" style={{ gap: 8 }}>
              <b className="small">{EXIGE_TODAS[agente] ? `Para o ${AGENTS[agente].name} não errar, falta responder:` : 'Ficou faltando (opcional):'}</b>
              {faltando.map((i) => (
                <div key={i} className="row wrap" style={{ gap: 8 }}>
                  <span className={cls('small grow', na.includes(i) && 'muted')} style={na.includes(i) ? { textDecoration: 'line-through' } : undefined}>{lista[i].texto}</span>
                  <button className="btn soft sm" onClick={() => { setFoco(i); setFase('gravar'); }}><Mic size={13} /> Responder</button>
                  <button className={cls('btn sm', na.includes(i) ? 'agent' : 'ghost')} onClick={() => setNa((x) => (x.includes(i) ? x.filter((y) => y !== i) : [...x, i]))}>Não se aplica</button>
                </div>
              ))}
            </div>
          )}
          <div className="row between wrap" style={{ gap: 8 }}>
            <button className="btn ghost" onClick={() => { setFoco(undefined); setFase('gravar'); }}><Mic size={16} /> Falar mais</button>
            <button className="btn primary" disabled={!podeSalvar || !instr.trim()} onClick={() => {
              salvarPersonalizacao(agente, instr, na.map((i) => lista[i].texto), seg);
              setFeitos((f) => [...f, agente]);
              toast.ok(`${AGENTS[agente].name} aprendeu.`);
              proximo();
            }}><Check size={16} /> Salvar {AGENTS[agente].name}{idx < ORDEM.length - 1 ? ` e ir para ${AGENTS[ORDEM[idx + 1]].name}` : ''}</button>
          </div>
          {!podeSalvar && <p className="xsmall muted">Responda ou marque "Não se aplica" em cada pergunta. O {AGENTS[agente].name} fala direto com os seus clientes.</p>}
        </div>
      )}
    </div>
  );
}
