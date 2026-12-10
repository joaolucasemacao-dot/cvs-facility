import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Images, Share2, Copy, Trash2, CalendarClock, RefreshCw, CheckCircle2, Wand2, Palette } from 'lucide-react';
import { SpeakButton } from '../../components/SpeakButton';
import { useApp } from '../../store/store';
import type { Post, PostLook } from '../../store/types';
import { AgentHero } from '../../components/AgentHero';
import { AudioTrainer, MicButton } from '../../components/Voice';
import { AgentScope, Empty, Field, Modal, Tabs, toast, confirmDialog } from '../../components/ui';
import { createFromBrief, createFromPhotos, fullCaption, rerender, sharePost, type ResultadoCriacao } from '../../services/mac';
import { LOOKS } from '../../lib/postStudio';
import { blobUrl, deleteBlob } from '../../lib/blobs';
import { friendlyError } from '../../lib/ai';
import { cls } from '../../lib/util';
import { fmtDate, relativeDay, toLocalISO } from '../../lib/dates';
import { cancelOnInstagram, instagramReady, scheduleOnInstagram } from '../../services/instagram';
import { takePendingCommand } from '../../services/command';
import { irParaConexao } from '../../services/integrations';

function useBlobUrl(key?: string) {
  const [url, setUrl] = useState<string>();
  useEffect(() => { let on = true; blobUrl(key).then((u) => on && setUrl(u)); return () => { on = false; }; }, [key]);
  return url;
}

function PostThumb({ post, onClick }: { post: Post; onClick: () => void }) {
  const url = useBlobUrl(post.renderKey);
  const ratio = post.format === 'feed' ? '4 / 5' : '9 / 16';
  return (
    <button className="thumb" style={{ aspectRatio: ratio, padding: 0, cursor: 'pointer', width: '100%' }} onClick={onClick}>
      {url ? <img src={url} alt={post.altText} /> : <div className="row" style={{ justifyContent: 'center', height: '100%' }}><span className="spinner" /></div>}
      <div className="col" style={{ position: 'absolute', left: 8, top: 8, gap: 6, alignItems: 'flex-start' }}>
      <span className={cls('chip', post.status === 'agendado' ? 'good' : post.status === 'publicado' ? 'dark' : '')}>
        {post.status === 'rascunho' ? 'Rascunho' : post.status === 'agendado' ? 'Agendado' : post.status === 'publicado' ? 'Publicado' : 'Aprovado'}
      </span>
      {post.scheduledFor && <span className="chip"><CalendarClock size={12} />{relativeDay(post.scheduledFor)} {post.scheduledFor.slice(11, 16)}</span>}
      </div>
    </button>
  );
}

function PostEditor({ post, onClose }: { post: Post | null; onClose: () => void }) {
  const updatePost = useApp((s) => s.updatePost);
  const removePost = useApp((s) => s.removePost);
  const live = useApp((s) => s.posts.find((p) => p.id === post?.id)) ?? post;
  const [draft, setDraft] = useState<Post | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setDraft(live ? { ...live } : null); }, [post?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const url = useBlobUrl(live?.renderKey);
  if (!live || !draft) return null;
  const dirtyArt = draft.look !== live.look || draft.headline !== live.headline || draft.subline !== live.subline;

  const refresh = async () => {
    setBusy(true);
    try {
      const key = await rerender(draft);
      if (key) { await deleteBlob(live.renderKey); updatePost(live.id, { look: draft.look, headline: draft.headline, subline: draft.subline, renderKey: key }); }
    } catch (e) { toast.err(friendlyError(e)); }
    setBusy(false);
  };
  const saveText = () => updatePost(live.id, { caption: draft.caption, hashtags: draft.hashtags, scheduledFor: draft.scheduledFor });

  return (
    <Modal open={!!post} onClose={() => { saveText(); onClose(); }} wide agent="mac" title={live.format === 'feed' ? 'Post do feed' : 'Story'}
      footer={
        <>
          <button className="btn danger" onClick={async () => { if (await confirmDialog('Excluir este post?')) { void cancelOnInstagram(live.id); removePost(live.id); onClose(); } }}><Trash2 size={16} /></button>
          <button className="btn ghost" onClick={async () => { saveText(); const r = await sharePost({ ...live, caption: draft.caption, hashtags: draft.hashtags }); if (r === 'shared') toast.ok('Pronto! Legenda copiada — cole no Instagram.'); else if (r === 'downloaded') toast.ok('Arte baixada e legenda copiada.'); }}><Share2 size={16} /> Compartilhar</button>
          <button className="btn agent" disabled={busy} onClick={async () => {
            saveText();
            const fresh = { ...live, caption: draft.caption, hashtags: draft.hashtags, scheduledFor: draft.scheduledFor };
            if (fresh.scheduledFor && fresh.scheduledFor < toLocalISO(new Date())) return toast.err('O horário de publicação já passou. Escolha outro.');
            if (instagramReady()) {
              setBusy(true);
              const r = await scheduleOnInstagram(fresh);
              setBusy(false);
              if (!r.ok) return toast.err(r.message);
              updatePost(live.id, { status: 'agendado' });
              toast.ok(r.message);
            } else {
              updatePost(live.id, { status: 'aprovado' });
              toast.ok('Aprovado. Ligue o Instagram no servidor para a Jesse publicar sozinha — ou use Compartilhar.');
            }
            onClose();
          }}><CheckCircle2 size={16} /> {instagramReady() ? 'Aprovar e agendar' : 'Aprovar'}</button>
        </>
      }>
      <div className="grid g2">
        <div>
          <div className="thumb" style={{ aspectRatio: live.format === 'feed' ? '4 / 5' : '9 / 16', maxHeight: '62vh', margin: '0 auto' }}>
            {url ? <img src={url} alt={live.altText} /> : <span className="spinner" />}
            {busy && <div className="row" style={{ position: 'absolute', inset: 0, background: 'rgba(255,255,255,0.6)', justifyContent: 'center' }}><span className="spinner" /></div>}
          </div>
        </div>
        <div className="col" style={{ gap: 14 }}>
          <div>
            <div className="small bold row" style={{ gap: 6 }}><Palette size={15} /> Tratamento de cinema</div>
            <div className="row wrap mt8" style={{ gap: 6 }}>
              {LOOKS.map((l) => (
                <button key={l.id} className={cls('chip', draft.look === l.id && 'agent')} title={l.hint} onClick={() => setDraft({ ...draft, look: l.id as PostLook })}>{l.name}</button>
              ))}
            </div>
          </div>
          <Field label="Título na arte"><input className="input" value={draft.headline} onChange={(e) => setDraft({ ...draft, headline: e.target.value })} /></Field>
          <Field label="Linha de apoio"><input className="input" value={draft.subline} onChange={(e) => setDraft({ ...draft, subline: e.target.value })} /></Field>
          {dirtyArt && <button className="btn soft" onClick={refresh} disabled={busy}><RefreshCw size={16} /> Atualizar arte</button>}
          {live.format === 'feed' && (
            <>
              <Field label={<span className="row" style={{ gap: 6 }}>Legenda<SpeakButton agent="mac" text={draft.caption} id={`cap-${live.id}`} /></span>}><textarea className="textarea" style={{ minHeight: 160 }} value={draft.caption} onChange={(e) => setDraft({ ...draft, caption: e.target.value })} /></Field>
              <Field label="Hashtags"><input className="input" value={draft.hashtags.join(' ')} onChange={(e) => setDraft({ ...draft, hashtags: e.target.value.split(/\s+/).filter(Boolean) })} /></Field>
              <button className="btn ghost sm" onClick={() => { navigator.clipboard?.writeText(fullCaption(draft)); toast.ok('Legenda copiada.'); }}><Copy size={14} /> Copiar legenda</button>
            </>
          )}
          <Field label="Publicar em"><input className="input" type="datetime-local" value={draft.scheduledFor ?? ''} onChange={(e) => setDraft({ ...draft, scheduledFor: e.target.value })} /></Field>
        </div>
      </div>
    </Modal>
  );
}

export function MacPage() {
  const [tab, setTab] = useState<'hoje' | 'feed' | 'stories' | 'calendario' | 'marca' | 'treinar'>('hoje');
  const posts = useApp((s) => s.posts);
  const brand = useApp((s) => s.brand);
  const patch = useApp((s) => s.patch);
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [brief, setBrief] = useState('');
  const [step, setStep] = useState<string | null>(null);
  const [edit, setEdit] = useState<Post | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { const c = takePendingCommand('mac'); if (c) setBrief(c); }, []);
  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const imgs = Array.from(list).filter((f) => f.type.startsWith('image/'));
    if (imgs.length !== list.length) toast.info('Só fotos são aceitas.');
    setFiles((prev) => [...prev, ...imgs].slice(0, 10));
  };

  const concluir = (r: ResultadoCriacao) => {
    const n = r.posts.filter((p) => p.format === 'feed').length;
    if (r.falhas) toast.info(`A Jesse criou ${n} post(s), mas ${r.falhas === n ? 'a inteligência não respondeu' : `${r.falhas} ficaram com o texto padrão`}${r.erro ? ` (${r.erro})` : ''}. Revise os textos antes de aprovar.`);
    else toast.ok(`A Jesse terminou ${n} post(s) e ${n} story(s)! Revise e aprove.`);
    setFiles([]);
    setBrief('');
    setTab('feed');
  };
  const generate = async () => {
    if (!files.length) return;
    try {
      concluir(await createFromPhotos(files, brief, setStep));
    } catch (e) {
      toast.err(friendlyError(e));
    } finally {
      setStep(null);
    }
  };
  const semFotos = async (qtd: number) => {
    if (!brief.trim()) return toast.err('Escreva ou fale o assunto do post (ex.: "promoção de clareamento até sexta").');
    try {
      concluir(await createFromBrief(brief, qtd, setStep));
    } catch (e) {
      toast.err(friendlyError(e));
    } finally {
      setStep(null);
    }
  };

  const feed = posts.filter((p) => p.format === 'feed');
  const stories = posts.filter((p) => p.format === 'story');
  const scheduled = [...posts].filter((p) => p.scheduledFor && p.status !== 'publicado').sort((a, b) => (a.scheduledFor! < b.scheduledFor! ? -1 : 1));

  return (
    <AgentScope agent="mac" className="page">
      <AgentHero id="mac" stats={[
        { label: 'posts no feed', value: feed.length },
        { label: 'stories', value: stories.length },
        { label: 'agendados', value: posts.filter((p) => p.status === 'agendado').length },
      ]}>
        <button className="btn white" onClick={() => { setTab('hoje'); setTimeout(() => input.current?.click(), 50); }}><ImagePlus size={18} /> Mandar fotos do dia</button>
        {!instagramReady() && <a href="#/integracoes" className="btn glass" onClick={(e) => { e.preventDefault(); irParaConexao('instagram'); }}>Conectar Instagram</a>}
      </AgentHero>
      <Tabs value={tab} onChange={setTab} items={[
        { id: 'hoje', label: 'Fotos do dia' }, { id: 'feed', label: 'Feed', count: feed.filter((p) => p.status === 'rascunho').length },
        { id: 'stories', label: 'Stories', count: stories.filter((p) => p.status === 'rascunho').length }, { id: 'calendario', label: 'Calendário' },
        { id: 'marca', label: 'Marca' }, { id: 'treinar', label: 'Treinar por áudio' },
      ]} />
      <div className="mt16">
        {tab === 'hoje' && (
          <div className="grid g2">
            <div className="card">
              <div className="card-title"><h3>1. Mande as fotos do dia</h3><span className="hint">até 10 fotos</span></div>
              <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
              <div className={cls('drop', over && 'over')} onClick={() => input.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); }}>
                <Images size={34} color="var(--agent)" />
                <div className="bold mt8">Toque para abrir sua galeria</div>
                <div className="small muted">ou arraste as fotos aqui</div>
              </div>
              {previews.length > 0 && (
                <div className="grid mt12" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(84px, 1fr))', gap: 8 }}>
                  {previews.map((u, i) => (
                    <div key={u} className="thumb" style={{ aspectRatio: '1' }}>
                      <img src={u} alt="" />
                      <button className="icon-btn sm" style={{ position: 'absolute', right: 4, top: 4, width: 26, height: 26 }} onClick={() => setFiles(files.filter((_, k) => k !== i))} aria-label="Remover"><Trash2 size={12} /></button>
                    </div>
                  ))}
                </div>
              )}
              <p className="xsmall muted mt12">As fotos ficam no seu aparelho. O tratamento de cinema é feito aqui mesmo; só a análise criativa vai para a IA.</p>
            </div>
            <div className="card col" style={{ gap: 14 }}>
              <div className="card-title" style={{ marginBottom: 0 }}><h3>2. Algum recado para a Jesse? (opcional)</h3></div>
              <textarea className="textarea" value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="Ex.: hoje foi o dia do clareamento da Ana; quero destacar nossa nova sala." />
              <div className="row" style={{ justifyContent: 'center' }}><MicButton size="sm" onResult={(r) => r.transcript && setBrief((b) => (b ? `${b} ${r.transcript}` : r.transcript))} /><span className="small muted">Fale o recado</span></div>
              <div className="divider" style={{ margin: 0 }} />
              <h3 style={{ fontSize: 16.5 }}>3. A Jesse cria tudo</h3>
              <ul className="small text2" style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 4 }}>
                <li>Tratamento de cinema em cada foto (color grading, grão, vinheta)</li>
                <li>Arte para o feed (4:5) e para o story (9:16)</li>
                <li>Legenda original com gancho, história e chamada</li>
                <li>Hashtags e horário ideal de publicação</li>
              </ul>
              <button className="btn agent lg" disabled={!files.length || !!step} onClick={generate}>
                {step ? <><span className="spinner" /> {step}</> : <><Wand2 size={18} /> {files.length ? `Criar posts com ${files.length} foto${files.length === 1 ? '' : 's'}` : 'Escolha as fotos (passo 1)'}</>}
              </button>
              {!files.length && (
                <div className="sem-fotos">
                  <b className="small">Sem fotos hoje?</b>
                  <p className="xsmall text2">A Jesse cria a partir do recado acima, usando as fotos do seu negócio (Ajustes) ou uma arte com as cores da marca.</p>
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <button className="btn soft" disabled={!!step || !brief.trim()} onClick={() => semFotos(1)}><Wand2 size={16} /> Criar 1 post com o recado</button>
                    <button className="btn ghost" disabled={!!step || !brief.trim()} onClick={() => semFotos(3)}>Criar 3 posts</button>
                  </div>
                  {!brief.trim() && <p className="xsmall muted">Escreva ou fale o recado no passo 2 para liberar.</p>}
                </div>
              )}
            </div>
          </div>
        )}
        {(tab === 'feed' || tab === 'stories') && (() => {
          const list = tab === 'feed' ? feed : stories;
          return !list.length ? (
            <div className="card"><Empty icon={<ImagePlus size={24} />} title="Nada por aqui ainda" text="Mande as fotos do dia e a Jesse cria os posts." action={<button className="btn agent" onClick={() => setTab('hoje')}>Mandar fotos</button>} /></div>
          ) : (
            <div className="grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${tab === 'feed' ? 200 : 150}px, 1fr))` }}>
              {list.map((p) => <PostThumb key={p.id} post={p} onClick={() => setEdit(p)} />)}
            </div>
          );
        })()}
        {tab === 'calendario' && (
          <div className="card">
            <div className="card-title"><h3>Calendário de publicações</h3></div>
            {!scheduled.length ? <Empty icon={<CalendarClock size={24} />} title="Nada programado" /> : (
              <div className="list">
                {scheduled.map((p) => (
                  <div key={p.id} className="list-item clickable" onClick={() => setEdit(p)}>
                    <div style={{ width: 92 }}><b className="small">{relativeDay(p.scheduledFor!)}</b><div className="xsmall muted">{fmtDate(p.scheduledFor!.slice(0, 10))} · {p.scheduledFor!.slice(11, 16)}</div></div>
                    <span className="chip agent">{p.format === 'feed' ? 'Feed' : 'Story'}</span>
                    <div className="grow small ellipsis">{p.headline || p.caption.split('\n')[0]}</div>
                    <span className={cls('chip', p.status === 'agendado' ? 'good' : '')}>{p.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {tab === 'marca' && (
          <div className="card">
            <div className="card-title"><h3>Identidade da marca</h3><span className="hint">A Jesse usa isso em todo conteúdo</span></div>
            <div className="grid g2">
              <Field label="@ do Instagram"><input className="input" value={brand.handle} onChange={(e) => patch({ brand: { ...brand, handle: e.target.value } })} placeholder="@suaempresa" /></Field>
              <Field label="Look padrão">
                <select className="select" value={brand.defaultLook} onChange={(e) => patch({ brand: { ...brand, defaultLook: e.target.value as PostLook } })}>
                  {LOOKS.map((l) => <option key={l.id} value={l.id}>{l.name} — {l.hint}</option>)}
                </select>
              </Field>
              <Field label="Tom de voz" className="span2"><input className="input" value={brand.tone} onChange={(e) => patch({ brand: { ...brand, tone: e.target.value } })} /></Field>
              <Field label="Público ideal" className="span2"><input className="input" value={brand.audience} onChange={(e) => patch({ brand: { ...brand, audience: e.target.value } })} placeholder="Ex.: mulheres 25–45, bairro Jardins" /></Field>
              <Field label="Nunca mostrar ou dizer" className="span2"><textarea className="textarea" value={brand.avoid} onChange={(e) => patch({ brand: { ...brand, avoid: e.target.value } })} placeholder="Ex.: rostos de pacientes sem autorização, preços" /></Field>
            </div>
          </div>
        )}
        {tab === 'treinar' && <AudioTrainer agent="mac" />}
      </div>
      <PostEditor post={edit} onClose={() => setEdit(null)} />
    </AgentScope>
  );
}
