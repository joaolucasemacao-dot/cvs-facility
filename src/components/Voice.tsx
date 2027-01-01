import { Espera } from './Espera';
import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Play, Pause, Trash2, Pencil, Check, Plus, Lightbulb } from 'lucide-react';
import { useRecorder, falaServe, fmtDuration, type RecorderResult } from '../lib/speech';
import { CELULAR } from '../lib/aparelho';
import { AGENTS, artigo, type AgentId } from '../agents/registry';
import { useApp } from '../store/store';
import { putBlob, blobUrl, deleteBlob } from '../lib/blobs';
import { cls } from '../lib/util';
import { useHost } from '../lib/host';
import { diaDe, fmtDate } from '../lib/dates';
import { Modal, Switch, toast, Empty, confirmDialog } from './ui';

function Wave({ level }: { level: number }) {
  const bars = [0.5, 0.8, 1, 0.7, 0.9, 0.6, 0.85, 0.55];
  return (
    <span className="wave" aria-hidden>
      {bars.map((b, i) => <i key={i} style={{ height: `${Math.max(4, b * level * 28 + 4)}px` }} />)}
    </span>
  );
}

/** Botão de microfone grande: grava e devolve a transcrição. */
export function MicButton({ onResult, size = 'lg', label }: { onResult: (r: RecorderResult) => void; size?: 'lg' | 'sm'; label?: string }) {
  const rec = useRecorder();
  const toggle = async () => {
    if (rec.recording) onResult(await rec.stop());
    else await rec.start();
  };
  useEffect(() => { if (rec.error) toast.err(rec.error); }, [rec.error]);
  return (
    <div className="col" style={{ alignItems: 'center', gap: 8 }}>
      <button type="button" className={cls('mic', size === 'sm' && 'sm', rec.recording && 'rec')} onClick={toggle} aria-label={rec.recording ? 'Parar gravação' : 'Gravar áudio'}>
        {rec.recording ? <Square size={size === 'sm' ? 16 : 26} fill="currentColor" /> : <Mic size={size === 'sm' ? 20 : 32} />}
        {rec.recording && <span className="pulse" style={{ transform: `scale(${1 + rec.level * 0.25})` }} />}
      </button>
      {size === 'lg' && (
        <div className="small muted row" style={{ minHeight: 28 }}>
          {rec.recording ? (<><Wave level={rec.level} /> <b className="num" style={{ color: 'var(--bad)' }}>{fmtDuration(rec.elapsed)}</b> toque para parar</>) : (label ?? 'Toque para falar')}
        </div>
      )}
      {rec.recording && size === 'lg' && rec.live && <div className="live-transcript" style={{ width: '100%' }}>{rec.live}</div>}
    </div>
  );
}

/** Campo de comando: texto + microfone pequeno. */
export function CommandBar({ placeholder, onSubmit, busy, agent }: { placeholder: string; onSubmit: (text: string) => void; busy?: boolean; agent?: AgentId }) {
  const [text, setText] = useState('');
  const rec = useRecorder();
  const listening = rec.recording;
  const send = (t = text) => {
    if (!t.trim() || busy) return;
    onSubmit(t.trim());
    setText('');
  };
  const toggle = async () => {
    if (listening) {
      const r = await rec.stop();
      if (r.transcript) send(r.transcript);
      else toast.info('Não captei a fala. Tente de novo ou digite.');
    } else await rec.start();
  };
  useEffect(() => { if (rec.error) toast.err(rec.error); }, [rec.error]);
  return (
    <form className="row comando" onSubmit={(e) => { e.preventDefault(); send(); }} style={{ gap: 8 }}>
      <input className="input grow" value={listening ? rec.live || 'Ouvindo…' : text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} readOnly={listening} aria-label={placeholder} />
      <button type="button" className={cls('icon-btn', listening ? '' : 'agent')} style={listening ? { background: 'var(--bad)', color: '#fff', borderColor: 'transparent', width: 46, height: 46 } : { width: 46, height: 46 }} onClick={toggle} aria-label="Falar comando">
        {listening ? <Square size={16} fill="currentColor" /> : <Mic size={20} />}
      </button>
      <button className="btn agent" disabled={busy || listening || !text.trim()} type="submit">{busy ? <Espera id="comando" segundos={8} texto="Pensando" curto /> : 'Enviar'}</button>
      {agent && <span hidden>{AGENTS[agent].name}</span>}
    </form>
  );
}

function AudioPlayer({ audioKey }: { audioKey?: string }) {
  const [url, setUrl] = useState<string>();
  const [playing, setPlaying] = useState(false);
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => { blobUrl(audioKey).then(setUrl); }, [audioKey]);
  if (!url) return null;
  return (
    <>
      <audio ref={ref} src={url} onEnded={() => setPlaying(false)} onPause={() => setPlaying(false)} onPlay={() => setPlaying(true)} />
      <button className="icon-btn sm" onClick={() => (playing ? ref.current?.pause() : ref.current?.play())} aria-label="Ouvir áudio">
        {playing ? <Pause size={14} /> : <Play size={14} />}
      </button>
    </>
  );
}

/** Painel de treinamento por áudio de um agente. */
export function AudioTrainer({ agent }: { agent: AgentId }) {
  const a = AGENTS[agent];
  const items = useApp((s) => s.training[agent]) ?? [];
  useHost((h) => h.dictation);
  const art = artigo(agent);
  const { addTraining, updateTraining, removeTraining, log } = useApp.getState();
  const [draft, setDraft] = useState<{ result: RecorderResult; title: string; transcript: string } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');

  const onResult = (r: RecorderResult) => {
    if (!r.blob && !r.transcript) return;
    setDraft({ result: r, title: '', transcript: r.transcript });
  };

  const save = async () => {
    if (!draft) return;
    if (!draft.transcript.trim()) {
      toast.err('Escreva ou corrija o texto da instrução antes de salvar — é ele que o agente lê.');
      return;
    }
    const audioKey = draft.result.blob ? await putBlob(draft.result.blob, 'au_') : undefined;
    addTraining(agent, {
      title: draft.title.trim() || `Instrução ${items.length + 1}`,
      transcript: draft.transcript.trim(),
      audioKey,
      durationSec: draft.result.durationSec,
      active: true,
    });
    log(agent, `${a.name} aprendeu uma nova instrução por áudio.`);
    toast.ok(`${a.name} aprendeu! A instrução já vale nas próximas conversas.`);
    setDraft(null);
  };

  return (
    <div className="grid g2">
      <div className="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, textAlign: 'center' }}>
        <div>
          <h3 style={{ fontSize: 18 }}>Fale com {art} {a.name}</h3>
          <p className="muted small mt8">Explique em áudio como {art} {a.name} deve trabalhar. Fale como se estivesse treinando um funcionário novo.</p>
        </div>
        <MicButton onResult={onResult} label={`Toque e diga: "${a.name}, você tem que…"`} />
        {!falaServe() && (
          <p className="xsmall muted">{CELULAR ? 'Neste celular, toque em "Escrever em vez de falar" e use o microfone do teclado para ditar.' : 'Este navegador não transforma a fala em texto. Toque em "Escrever em vez de falar".'}</p>
        )}
        <button className="btn ghost sm" onClick={() => setDraft({ result: { blob: null, transcript: '', durationSec: 0 }, title: '', transcript: '' })}>
          <Plus size={16} /> Escrever em vez de falar
        </button>
        <div className="divider" style={{ width: '100%', margin: '4px 0' }} />
        <div style={{ textAlign: 'left', width: '100%' }}>
          <div className="row small bold" style={{ gap: 6, marginBottom: 6 }}><Lightbulb size={16} color="var(--agent)" /> Ideias do que gravar</div>
          <ul className="small text2" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>
            {a.trainingHints.map((h) => <li key={h}>{h}</li>)}
          </ul>
        </div>
      </div>

      <div className="card">
        <div className="card-title">
          <h3>O que {art} {a.name} já aprendeu</h3>
          <span className="chip agent">{((q) => `${q} ${q === 1 ? 'ativa' : 'ativas'}`)(items.filter((i) => i.active).length)}</span>
        </div>
        {!items.length ? (
          <Empty icon={<Mic size={24} />} title="Nenhuma instrução ainda" text={`Grave o primeiro áudio para ${art} ${a.name} trabalhar do seu jeito.`} />
        ) : (
          <div className="list">
            {items.map((t) => (
              <div key={t.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                <AudioPlayer audioKey={t.audioKey} />
                <div className="grow">
                  <div className="row between">
                    <b className="small">{t.title}</b>
                    <span className="xsmall muted">{fmtDate(diaDe(t.createdAt))}{t.durationSec ? ` · ${fmtDuration(t.durationSec)}` : ''}</span>
                  </div>
                  {editing === t.id ? (
                    <div className="col mt8">
                      <textarea className="textarea" value={editText} onChange={(e) => setEditText(e.target.value)} />
                      <div className="row">
                        <button className="btn agent sm" onClick={() => { updateTraining(agent, t.id, { transcript: editText }); setEditing(null); toast.ok('Instrução atualizada.'); }}><Check size={14} /> Salvar</button>
                        <button className="btn ghost sm" onClick={() => setEditing(null)}>Cancelar</button>
                      </div>
                    </div>
                  ) : (
                    <p className="small text2 mt8" style={{ opacity: t.active ? 1 : 0.5 }}>{t.transcript}</p>
                  )}
                </div>
                <div className="col" style={{ gap: 6, alignItems: 'center' }}>
                  <Switch on={t.active} onChange={(v) => updateTraining(agent, t.id, { active: v })} label="Ativa" />
                  <button className="icon-btn sm plain" onClick={() => { setEditing(t.id); setEditText(t.transcript); }} aria-label="Editar"><Pencil size={14} /></button>
                  <button className="icon-btn sm plain" onClick={async () => { if (await confirmDialog('Apagar esta instrução?')) { deleteBlob(t.audioKey); removeTraining(agent, t.id); } }} aria-label="Apagar"><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={!!draft}
        onClose={() => setDraft(null)}
        agent={agent}
        title={`Nova instrução para ${a.name}`}
        footer={<><button className="btn ghost" onClick={() => setDraft(null)}>Descartar</button><button className="btn agent" onClick={save}><Check size={16} /> Ensinar {a.name}</button></>}
      >
        {draft && (
          <div className="col" style={{ gap: 14 }}>
            {draft.result.blob && <audio controls src={URL.createObjectURL(draft.result.blob)} style={{ width: '100%' }} />}
            <label className="field"><span>Título (opcional)</span>
              <input className="input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Ex.: Como responder preço" />
            </label>
            <label className="field"><span>O que {a.name} entendeu — confira e corrija se precisar</span>
              <textarea className="textarea" style={{ minHeight: 140 }} value={draft.transcript} onChange={(e) => setDraft({ ...draft, transcript: e.target.value })} placeholder={`Ex.: ${a.name}, sempre que…`} />
            </label>
            <p className="xsmall muted">{a.name} segue este texto como regra da casa. Você pode pausar ou editar quando quiser.</p>
          </div>
        )}
      </Modal>
    </div>
  );
}
