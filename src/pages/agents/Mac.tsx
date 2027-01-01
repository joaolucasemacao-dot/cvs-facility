import { useBlobUrl } from '../../components/useBlobUrl';
import { guardarLogo } from '../../services/marca';
import { copiarTexto } from '../../lib/copiar';
import { Espera } from '../../components/Espera';
import { n } from '../../lib/nomes';
import { useEffect, useRef, useState } from 'react';
import { CarrosselDaFoto } from '../../components/CarrosselDaFoto';
import { GalleryHorizontal, ImagePlus, Images, Share2, Copy, Trash2, CalendarClock, CheckCircle2, Wand2, Download, RefreshCw, MessageSquareText, ShieldCheck, ShieldAlert, Send, History, Sparkles, Palette, Upload, X } from 'lucide-react';
import { SpeakButton } from '../../components/SpeakButton';
import { useApp } from '../../store/store';
import type { Post, PostLook, ReferenciaMarca } from '../../store/types';
import { AgentHero } from '../../components/AgentHero';
import { AudioTrainer, MicButton } from '../../components/Voice';
import { AgentScope, Empty, Field, Modal, Tabs, toast, confirmDialog } from '../../components/ui';
import { fullCaption, sharePost } from '../../services/mac';
import { LOOKS } from '../../lib/postStudio';
import { deleteBlob, putBlob } from '../../lib/blobs';
import { aiReady, arr, enm, friendlyError, obj, str, structured } from '../../lib/ai';
import { cls, downloadBlob, nowISO } from '../../lib/util';
import { fmtDate, relativeDay, toLocalISO } from '../../lib/dates';
import { cancelOnInstagram, instagramReady, scheduleOnInstagram } from '../../services/instagram';
import { takePendingCommand } from '../../services/command';
import { irParaConexao } from '../../services/integrations';
import { FORMATOS, type FormatoId } from '../../jesse/roteador';
import { PARES } from '../../jesse/compositor';
import { BIBLIOTECA } from '../../jesse/biblioteca';
import { NOMES_CRITERIOS, alterarPost, aprovarArte, coresDominantes, criarPecas, exportarFormato, outraVersao, usarVersao, versaoAtual, type ResultadoJesse } from '../../jesse/estudio';
import { downscaleForAI } from '../../lib/postStudio';
import { MAC_PROMPT } from '../../agents/prompts';
import { conversar } from '../../services/agentchat';
import { pedeSoPrompt } from '../../lib/limites';


const proporcao = (p: Post) => {
  const f = FORMATOS[(versaoAtual(p)?.plano.formato as FormatoId) ?? (p.format === 'story' ? 'story' : 'feed45')] ?? FORMATOS.feed45;
  return `${f.w} / ${f.h}`;
};
const nomeStatus: Record<Post['status'], string> = { rascunho: 'Aguardando aprovação', aprovado: 'Arte aprovada', agendado: 'Publicação autorizada', publicado: 'Publicado' };

function PostThumb({ post, onClick }: { post: Post; onClick: () => void }) {
  const url = useBlobUrl(post.renderKey);
  return (
    <button className="arte-card" onClick={onClick}>
      <span className="thumb" style={{ aspectRatio: proporcao(post), display: 'block', width: '100%' }}>{url ? <img src={url} alt={post.altText} /> : <span className="row" style={{ justifyContent: 'center', height: '100%' }}><span className="spinner" /></span>}</span>
      <span className="row wrap" style={{ gap: 6, padding: '10px 4px 2px' }}>
        <span className={cls('chip', post.status === 'agendado' ? 'good' : post.status === 'publicado' ? 'dark' : post.status === 'aprovado' ? 'agent' : '')}>{nomeStatus[post.status]}</span>
        {post.scheduledFor && post.status !== 'publicado' && <span className="chip"><CalendarClock size={12} />{relativeDay(post.scheduledFor)} {post.scheduledFor.slice(11, 16)}</span>}
        {(post.versoes?.length ?? 0) > 1 && <span className="chip"><History size={12} /> v{post.versoes![post.versoes!.length - 1].n}</span>}
      </span>
    </button>
  );
}

function VersaoMini({ k, ativa, aprovada, n, onClick }: { k: string; ativa: boolean; aprovada: boolean; n: number; onClick: () => void }) {
  const url = useBlobUrl(k);
  return (
    <button className={cls('versao-mini', ativa && 'on')} onClick={onClick} title={`Versão ${n}`}>
      {url ? <img src={url} alt={`Versão ${n}`} /> : <span className="spinner" />}
      <span className="xsmall">v{n}{aprovada ? ' aprovada' : ''}</span>
    </button>
  );
}

const FORMATOS_EXPORT: FormatoId[] = ['feed45', 'feed11', 'story', 'tiktok', 'youtube', 'linkedin', 'pinterest', 'outdoor', 'flyer', 'revista'];

/** A peça na conversa da Jesse: revisão, versões, ajustes, aprovação e publicação. */
export function PostEditor({ post, onClose, mensagem }: { post: Post | null; onClose: () => void; mensagem?: string }) {
  const updatePost = useApp((s) => s.updatePost);
  const removePost = useApp((s) => s.removePost);
  const live = useApp((s) => s.posts.find((p) => p.id === post?.id)) ?? post;
  const [legenda, setLegenda] = useState('');
  const [tags, setTags] = useState('');
  const [quando, setQuando] = useState('');
  const [ajuste, setAjuste] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [fala, setFala] = useState<string | undefined>(mensagem);
  const [ver, setVer] = useState<number | null>(null);
  const [exp, setExp] = useState<{ formato: FormatoId; tipo: 'image/jpeg' | 'image/png' }>({ formato: 'feed45', tipo: 'image/jpeg' });
  useEffect(() => {
    if (!live) return;
    setLegenda(live.caption); setTags(live.hashtags.join(' ')); setQuando(live.scheduledFor ?? ''); setFala(mensagem); setVer(null); setAjuste('');
    setExp({ formato: (versaoAtual(live)?.plano.formato as FormatoId) ?? (live.format === 'story' ? 'story' : 'feed45'), tipo: 'image/jpeg' });
  }, [post?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const atual = live ? versaoAtual(live) : undefined;
  const mostrada = live?.versoes?.find((v) => v.n === ver) ?? atual;
  const url = useBlobUrl(mostrada?.renderKey ?? live?.renderKey);
  if (!live) return null;
  const rev = mostrada?.revisao;
  const salvarTextos = () => updatePost(live.id, { caption: legenda, hashtags: tags.split(/\s+/).filter(Boolean), scheduledFor: quando || undefined });
  const rodar = async (rotulo: string, f: () => Promise<void>) => { setBusy(rotulo); try { await f(); } catch (e) { toast.err(friendlyError(e)); } finally { setBusy(null); } };

  const pedirAjuste = () => rodar('Ajustando…', async () => {
    if (!ajuste.trim()) { toast.err('Escreva ou fale o que quer mudar.'); return; }
    salvarTextos();
    const r = await alterarPost(useApp.getState().posts.find((p) => p.id === live.id) ?? live, ajuste.trim(), setBusy);
    setFala(`${r.resposta} Gostou ou quer ajustar?`);
    setAjuste(''); setVer(null);
  });
  const novaVersao = () => rodar('Criando outra versão…', async () => {
    salvarTextos();
    await outraVersao(useApp.getState().posts.find((p) => p.id === live.id) ?? live, setBusy);
    setFala('Fiz outra versão. Gostou ou quer ajustar?');
    setVer(null);
  });
  const aprovar = () => {
    salvarTextos();
    if (ver && atual && ver !== atual.n) { toast.info('Você está vendo uma versão antiga. Toque em "Usar esta versão" antes de aprovar.'); return; }
    if (rev && rev.graves.length && !rev.aprovadaNaRevisao) toast.info('Aprovado, mas a revisão encontrou pontos de atenção — confira antes de publicar.');
    aprovarArte(useApp.getState().posts.find((p) => p.id === live.id) ?? live);
    setFala(instagramReady() ? 'Arte aprovada. Quando quiser, toque em "Publicar no Instagram" para autorizar a publicação.' : 'Arte aprovada. O Instagram não está conectado: baixe o arquivo final abaixo e publique, ou conecte o Instagram para eu publicar.');
  };
  const autorizar = () => rodar('Enviando para publicação…', async () => {
    salvarTextos();
    const p = useApp.getState().posts.find((x) => x.id === live.id) ?? live;
    if (p.status !== 'aprovado') { toast.err('Aprove a arte antes de autorizar a publicação.'); return; }
    if (!instagramReady()) { toast.info('O Instagram não está conectado. Baixe o arquivo final e publique, ou conecte em Conexões.'); return; }
    if (p.scheduledFor && p.scheduledFor < toLocalISO(new Date())) { toast.err('O horário de publicação já passou. Escolha outro.'); return; }
    const ok = await confirmDialog(p.scheduledFor ? `Autoriza publicar este ${p.format === 'story' ? 'story' : 'post'} no Instagram em ${fmtDate(p.scheduledFor.slice(0, 10))} às ${p.scheduledFor.slice(11, 16)}?` : `Autoriza publicar este ${p.format === 'story' ? 'story' : 'post'} no Instagram agora?`);
    if (!ok) return;
    const r = await scheduleOnInstagram(p);
    if (!r.ok) { updatePost(p.id, { erroPublicacao: r.message }); toast.err(r.message); return; }
    updatePost(p.id, { status: 'agendado', autorizadoEm: nowISO(), erroPublicacao: undefined });
    setFala(`${r.message} Eu aviso aqui quando o Instagram confirmar a publicação.`);
  });
  const baixar = () => rodar('Preparando o arquivo…', async () => {
    const b = await exportarFormato(useApp.getState().posts.find((x) => x.id === live.id) ?? live, exp.formato, exp.tipo);
    downloadBlob(b, `cvs-${exp.formato}-${live.id}.${exp.tipo === 'image/png' ? 'png' : 'jpg'}`);
    const copiou = !!live.caption && await copiarTexto(fullCaption({ ...live, caption: legenda, hashtags: tags.split(/\s+/).filter(Boolean) })).then(() => true, () => false);
    toast.ok(`Arquivo ${FORMATOS[exp.formato].nome} (${exp.tipo === 'image/png' ? 'PNG' : 'JPEG'}) salvo${copiou ? ' e legenda copiada' : ''}.`);
  });

  return (
    <Modal open={!!post} onClose={() => { salvarTextos(); onClose(); }} wide agent="mac" title={`${live.format === 'feed' ? 'Post' : 'Story'} · ${nomeStatus[live.status]}`}
      footer={
        <>
          <button className="btn danger" disabled={!!busy} onClick={async () => { if (await confirmDialog('Excluir esta peça e todas as versões?')) { void cancelOnInstagram(live.id); removePost(live.id); onClose(); } }} aria-label="Excluir"><Trash2 size={16} /></button>
          <button className="btn ghost" disabled={!!busy} onClick={async () => { salvarTextos(); const r = await sharePost({ ...live, caption: legenda, hashtags: tags.split(/\s+/).filter(Boolean) }); if (r === 'shared') toast.ok('Pronto! Legenda copiada — cole no Instagram.'); else if (r === 'downloaded') toast.ok('Arte baixada e legenda copiada.'); }}><Share2 size={16} /> Compartilhar</button>
          {live.status === 'rascunho' && <button className="btn agent" disabled={!!busy} onClick={aprovar}><CheckCircle2 size={16} /> Aprovar arte</button>}
          {live.status === 'aprovado' && <button className="btn agent" disabled={!!busy} onClick={autorizar}><Send size={16} /> {instagramReady() ? 'Publicar no Instagram' : 'Publicar (Instagram desligado)'}</button>}
        </>
      }>
      <div className="grid g2">
        <div className="col" style={{ gap: 10 }}>
          <div className="thumb" style={{ aspectRatio: proporcao(live), maxHeight: '60vh', margin: '0 auto', width: '100%' }}>
            {url ? <img src={url} alt={live.altText} /> : <span className="spinner" />}
            {busy && <div className="col" style={{ position: 'absolute', inset: 0, background: 'rgba(255,255,255,0.72)', justifyContent: 'center', alignItems: 'center', gap: 8 }}><Espera id="arte-ajuste" segundos={18} texto={busy.replace(/…$/, '')} className="colada" /></div>}
          </div>
          {(live.versoes?.length ?? 0) > 1 && (
            <div>
              <div className="xsmall muted row" style={{ gap: 6 }}><History size={13} /> Versões {ver && atual && ver !== atual.n && <button className="btn soft sm" disabled={!!busy} onClick={() => rodar('Voltando…', async () => { await usarVersao(live, ver); setVer(null); toast.ok(`Versão ${ver} voltou a ser a atual.`); })}>Usar esta versão</button>}</div>
              <div className="row wrap mt8" style={{ gap: 6 }}>
                {live.versoes!.map((v) => <VersaoMini key={v.n} k={v.renderKey} n={v.n} ativa={(ver ?? atual?.n) === v.n} aprovada={live.versaoAprovada === v.n} onClick={() => setVer(v.n)} />)}
              </div>
            </div>
          )}
        </div>
        <div className="col" style={{ gap: 14 }}>
          <div className="jesse-fala">
            <b className="small">{n("Jesse")}</b>
            <p className="small">{fala || (live.status === 'rascunho' ? 'Gostou ou quer ajustar?' : live.status === 'aprovado' ? 'Arte aprovada. A publicação só acontece quando você autorizar.' : live.status === 'agendado' ? 'Publicação autorizada e enviada ao Instagram. Eu mostro aqui quando ele confirmar.' : 'Publicado no Instagram (confirmado pelo próprio Instagram).')}</p>
            {live.erroPublicacao && <p className="xsmall" style={{ color: 'var(--bad)' }}>Última tentativa de publicar: {live.erroPublicacao}</p>}
          </div>
          {mostrada && (
            <div className={cls('revisao', rev?.graves.length ? 'ruim' : 'boa')}>
              <div className="row" style={{ gap: 8 }}>
                {rev?.graves.length ? <ShieldAlert size={18} /> : <ShieldCheck size={18} />}
                <b className="small grow">{FORMATOS[mostrada.plano.formato as FormatoId]?.nome ?? 'Arte'} · {rev ? (rev.graves.length ? 'Revisão encontrou problema' : 'Passou na revisão') : 'Sem revisão registrada'}</b>
                {rev && rev.media > 0 && <span className="chip">{String(rev.media).replace('.', ',')}/10</span>}
              </div>
              {rev && <p className="xsmall muted mt8">{rev.inspecaoVisual ? `A IA olhou a imagem final e deu notas (${rev.tentativas} desenho${rev.tentativas > 1 ? 's' : ''}).` : 'Revisão técnica automática (contraste, corte de texto, resolução e números). Sem IA ligada, ninguém olhou a imagem por você.'}</p>}
              {!!rev?.graves.length && <ul className="xsmall">{rev.graves.map((g) => <li key={g}><b>Grave:</b> {g}</li>)}</ul>}
              {!!rev?.avisos.length && <ul className="xsmall muted">{rev.avisos.slice(0, 4).map((g) => <li key={g}>{g}</li>)}</ul>}
              {rev?.inspecaoVisual && (
                <details className="xsmall mt8"><summary>Ver as 10 notas</summary>
                  <div className="grid mt8" style={{ gridTemplateColumns: '1fr auto', gap: '2px 12px' }}>
                    {Object.entries(rev.notas).flatMap(([k, v]) => [<span key={`${k}n`}>{NOMES_CRITERIOS[k] ?? k}</span>, <b key={`${k}v`}>{String(v).replace('.', ',')}</b>])}
                  </div>
                </details>
              )}
            </div>
          )}
          {live.status !== 'publicado' && (
            <div className="col" style={{ gap: 8 }}>
              <div className="small bold row" style={{ gap: 6 }}><MessageSquareText size={15} /> Pedir ajuste</div>
              <div className="composer" style={{ marginTop: 0 }}>
                <MicButton size="sm" onResult={(r) => r.transcript && setAjuste((a) => (a ? `${a} ${r.transcript}` : r.transcript))} />
                <textarea className="textarea grow" value={ajuste} onChange={(e) => setAjuste(e.target.value)} placeholder='Ex.: fundo azul, título "Sorria sem medo", logo maior, mais claro' />
              </div>
              <div className="row wrap" style={{ gap: 8 }}>
                <button className="btn soft" disabled={!!busy || !ajuste.trim()} onClick={pedirAjuste}><Wand2 size={16} /> Fazer o ajuste</button>
                <button className="btn ghost" disabled={!!busy} onClick={novaVersao}><RefreshCw size={16} /> Gerar outra versão</button>
              </div>
            </div>
          )}
          <div className="col" style={{ gap: 8 }}>
            <div className="small bold row" style={{ gap: 6 }}><Download size={15} /> Salvar imagem</div>
            <div className="row wrap" style={{ gap: 8 }}>
              <select className="select" style={{ flex: '1 1 160px' }} value={exp.formato} onChange={(e) => setExp({ ...exp, formato: e.target.value as FormatoId })}>
                {FORMATOS_EXPORT.map((f) => <option key={f} value={f}>{FORMATOS[f].nome} — {FORMATOS[f].w}×{FORMATOS[f].h}</option>)}
              </select>
              <select className="select" style={{ width: 96 }} value={exp.tipo} onChange={(e) => setExp({ ...exp, tipo: e.target.value as 'image/jpeg' })}><option value="image/jpeg">JPEG</option><option value="image/png">PNG</option></select>
              <button className="btn ghost" disabled={!!busy} onClick={baixar}><Download size={16} /> Baixar</button>
            </div>
            <p className="xsmall muted">{n("Em outro formato a Jesse redesenha a peça e reenquadra a foto pelo ponto de interesse — nada é esticado.")}</p>
          </div>
          {live.format === 'feed' && (
            <>
              <Field label={<span className="row" style={{ gap: 6 }}>Legenda<SpeakButton agent="mac" text={legenda} id={`cap-${live.id}`} /></span>}><textarea className="textarea" style={{ minHeight: 140 }} value={legenda} onChange={(e) => setLegenda(e.target.value)} /></Field>
              <Field label="Hashtags"><input className="input" value={tags} onChange={(e) => setTags(e.target.value)} /></Field>
              <button className="btn ghost sm" onClick={() => { void copiarTexto(fullCaption({ ...live, caption: legenda, hashtags: tags.split(/\s+/).filter(Boolean) })).then(() => toast.ok('Legenda copiada.'), () => toast.err('Não deu para copiar. Segure o dedo no texto e copie.')); }}><Copy size={14} /> Copiar legenda</button>
            </>
          )}
          <Field label="Publicar em"><input className="input" type="datetime-local" value={quando} onChange={(e) => setQuando(e.target.value)} disabled={live.status === 'agendado' || live.status === 'publicado'} /></Field>
        </div>
      </div>
    </Modal>
  );
}

function Soltar({ titulo, dica, arquivos, setArquivos, max, icone }: { titulo: string; dica: string; arquivos: File[]; setArquivos: (f: File[]) => void; max: number; icone: React.ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => { const u = arquivos.map((f) => URL.createObjectURL(f)); setUrls(u); return () => u.forEach((x) => URL.revokeObjectURL(x)); }, [arquivos]);
  const add = (list: FileList | null) => {
    if (!list) return;
    const imgs = Array.from(list).filter((f) => f.type.startsWith('image/'));
    if (imgs.length !== list.length) toast.info('Só imagens são aceitas.');
    setArquivos([...arquivos, ...imgs].slice(0, max));
  };
  return (
    <div>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      <div className={cls('drop', over && 'over')} style={{ padding: 16 }} onClick={() => input.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}>
        {icone}
        <div className="bold small mt8">{titulo}</div>
        <div className="xsmall muted">{dica}</div>
      </div>
      {urls.length > 0 && (
        <div className="grid mt8" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(70px, 1fr))', gap: 6 }}>
          {urls.map((u, i) => (
            <div key={u} className="thumb" style={{ aspectRatio: '1' }}>
              <img src={u} alt="" />
              <button className="icon-btn sm" style={{ position: 'absolute', right: 3, top: 3, width: 24, height: 24 }} onClick={() => setArquivos(arquivos.filter((_, k) => k !== i))} aria-label="Remover"><X size={12} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const SCHEMA_REF = obj({ papel: enm(['logo', 'referencia', 'produto', 'ambiente', 'pessoa']), analise: str('Cores, luz, enquadramento, estilo e como usar, em 1 a 2 frases'), cores: arr(str('#RRGGBB')) });

function MarcaVisual() {
  const brand = useApp((s) => s.brand);
  const patch = useApp((s) => s.patch);
  const logoUrl = useBlobUrl(brand.logoKey);
  const [busy, setBusy] = useState(false);
  const logoIn = useRef<HTMLInputElement>(null);
  const refIn = useRef<HTMLInputElement>(null);
  const set = (p: Partial<typeof brand>) => patch({ brand: { ...useApp.getState().brand, ...p } });
  const cores = brand.cores ?? { fundo: '#F5F2EC', texto: '#1A1A1A', acento: '#7B5CFF' };
  const addRefs = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    try {
      const novas: ReferenciaMarca[] = [];
      for (const f of Array.from(list).filter((x) => x.type.startsWith('image/')).slice(0, 6)) {
        const key = await putBlob(f, 'rf_');
        const medidas = await coresDominantes(f);
        let ref: ReferenciaMarca = { key, papel: 'referencia', analise: `Cores medidas: ${medidas.join(', ')}.`, cores: medidas, em: nowISO() };
        if (aiReady()) {
          try {
            const r = await structured<{ papel: ReferenciaMarca['papel']; analise: string; cores: string[] }>({ agent: 'mac', master: MAC_PROMPT, schema: SCHEMA_REF, effort: 'low', content: [
              { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await downscaleForAI(f, 768) } },
              { type: 'text', text: 'Analise esta imagem que o cliente salvou na memória visual da marca. Diga o papel dela e descreva a linguagem visual (para inspirar, sem copiar).' },
            ] });
            ref = { ...ref, papel: ['logo', 'referencia', 'produto', 'ambiente', 'pessoa'].includes(r.papel) ? r.papel : 'referencia', analise: String(r.analise || ref.analise).slice(0, 300) };
          } catch { /* fica com as cores medidas */ }
        }
        novas.push(ref);
      }
      set({ referencias: [...(useApp.getState().brand.referencias ?? []), ...novas].slice(-12) });
      toast.ok(aiReady() ? 'Referências analisadas e guardadas na memória da marca.' : 'Referências guardadas (sem IA, só as cores foram medidas).');
    } catch (e) { toast.err(friendlyError(e)); }
    setBusy(false);
  };
  return (
    <div className="card mt16">
      <div className="card-title"><h3>Memória visual</h3><span className="hint">{n("só desta empresa — a Jesse consulta antes de cada peça")}</span></div>
      <div className="grid g2">
        <div className="col" style={{ gap: 10 }}>
          <span className="small bold">Logotipo oficial</span>
          <div className="row" style={{ gap: 12 }}>
            <div className="thumb logo-vaga">{logoUrl ? <img src={logoUrl} alt="Logotipo" style={{ objectFit: 'contain' }} /> : <span className="xsmall muted">sem logo</span>}</div>
            <div className="col" style={{ gap: 6 }}>
              <input ref={logoIn} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { await guardarLogo(f); } catch (x) { toast.err(x instanceof Error ? x.message : String(x)); return; } toast.ok(n('Logo guardado. A Jesse coloca ele nas artes sem redesenhar.')); }} />
              <button className="btn soft sm" onClick={() => logoIn.current?.click()}><Upload size={14} /> {brand.logoKey ? 'Trocar logo' : 'Enviar logo'}</button>
              {brand.logoKey && <button className="btn ghost sm" onClick={() => set({ logoKey: undefined, corLogo: undefined })}>Tirar logo das artes</button>}
            </div>
          </div>
          <span className="small bold mt8">Cores da marca</span>
          <div className="row wrap" style={{ gap: 12 }}>
            {(['fundo', 'texto', 'acento'] as const).map((k) => (
              <label key={k} className="col xsmall" style={{ gap: 4, alignItems: 'center' }}>
                <input type="color" value={cores[k]} onChange={(e) => set({ cores: { ...cores, [k]: e.target.value } })} style={{ width: 46, height: 36, border: 'none', background: 'none' }} />
                {k === 'fundo' ? 'Fundo' : k === 'texto' ? 'Texto' : 'Destaque'}
              </label>
            ))}
            {brand.cores ? <button className="btn ghost sm" onClick={() => set({ cores: undefined })}>{n("Deixar a Jesse escolher")}</button> : <span className="xsmall muted">{n("Sem cores definidas: a Jesse usa uma paleta do seu segmento.")}</span>}
          </div>
        </div>
        <div className="col" style={{ gap: 10 }}>
          <Field label="Tipografia preferida">
            <select className="select" value={brand.fontes ?? ''} onChange={(e) => set({ fontes: e.target.value || undefined })}>
              <option value="">{n("A Jesse escolhe por peça")}</option>
              {Object.entries(PARES).map(([id, p]) => <option key={id} value={id}>{p.nome}</option>)}
            </select>
          </Field>
          <Field label="Estilo preferido">
            <select className="select" value={brand.direcao ?? ''} onChange={(e) => set({ direcao: e.target.value || undefined })}>
              <option value="">Combinar com o segmento</option>
              {BIBLIOTECA.filter((s) => s.categoria === 'direcao').map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
            </select>
          </Field>
          <Field label="Estilo das fotos"><input className="input" value={brand.estiloFoto ?? ''} onChange={(e) => set({ estiloFoto: e.target.value })} placeholder="Ex.: luz natural, sem pose" /></Field>
        </div>
      </div>
      <div className="divider" />
      <div className="row between wrap" style={{ gap: 8 }}>
        <span className="small bold">Referências e campanhas que você gosta</span>
        <input ref={refIn} type="file" accept="image/*" multiple hidden onChange={(e) => { void addRefs(e.target.files); e.target.value = ''; }} />
        <button className="btn soft sm" disabled={busy} onClick={() => refIn.current?.click()}>{busy ? <Espera id="referencia" segundos={4} texto="Guardando" curto /> : <><Images size={14} /> Adicionar referências</>}</button>
      </div>
      {!brand.referencias?.length ? <p className="xsmall muted mt8">{n("Mande prints de posts, fotos de produto ou do ambiente. A Jesse entende a linguagem visual sem copiar.")}</p> : (
        <div className="list mt8">
          {brand.referencias.map((r) => <RefItem key={r.key} r={r} onRemove={() => { void deleteBlob(r.key); set({ referencias: (useApp.getState().brand.referencias ?? []).filter((x) => x.key !== r.key) }); }} />)}
        </div>
      )}
      {!!brand.preferencias?.length && (
        <>
          <div className="divider" />
          <span className="small bold">{n("O que a Jesse aprendeu com seus ajustes")}</span>
          <div className="row wrap mt8" style={{ gap: 6 }}>
            {brand.preferencias.map((p) => <span key={p} className="chip">{p} <button className="plain" aria-label="Esquecer" onClick={() => set({ preferencias: (useApp.getState().brand.preferencias ?? []).filter((x) => x !== p) })}><X size={11} /></button></span>)}
          </div>
        </>
      )}
    </div>
  );
}

function RefItem({ r, onRemove }: { r: ReferenciaMarca; onRemove: () => void }) {
  const url = useBlobUrl(r.key);
  return (
    <div className="list-item" style={{ alignItems: 'flex-start' }}>
      <div className="thumb" style={{ width: 56, height: 56, flex: 'none' }}>{url && <img src={url} alt="" />}</div>
      <div className="grow"><span className="chip">{r.papel}</span><p className="xsmall text2 mt8">{r.analise}</p>
        <div className="row" style={{ gap: 4 }}>{r.cores.slice(0, 5).map((c) => <span key={c} title={c} style={{ width: 14, height: 14, borderRadius: 4, background: c, border: '1px solid var(--line)' }} />)}</div>
      </div>
      <button className="icon-btn sm plain" onClick={onRemove} aria-label="Apagar referência"><Trash2 size={14} /></button>
    </div>
  );
}

const ESCOLHA_FORMATO: { id: '' | FormatoId; nome: string }[] = [
  { id: '', nome: 'Automático (pelo pedido)' }, { id: 'feed45', nome: 'Feed 4:5' }, { id: 'feed11', nome: 'Feed quadrado' }, { id: 'story', nome: 'Story' },
  { id: 'tiktok', nome: 'TikTok' }, { id: 'youtube', nome: 'Miniatura do YouTube' }, { id: 'linkedin', nome: 'LinkedIn' }, { id: 'pinterest', nome: 'Pinterest' },
  { id: 'outdoor', nome: 'Outdoor (prévia)' }, { id: 'flyer', nome: 'Flyer (prévia)' }, { id: 'revista', nome: 'Capa de revista' },
];

const IDEIAS = [
  { e: '🏷️', t: 'Promoção com 20% de desconto até sexta' }, { e: '🆕', t: 'Produto novo por R$ 99' }, { e: '💡', t: '3 dicas para os clientes' }, { e: '🙏', t: 'Obrigado pela confiança' }, { e: '🕐', t: 'Avisar que abrimos no sábado' },
];

export function MacPage() {
  const [tab, setTab] = useState<'criar' | 'feed' | 'stories' | 'calendario' | 'marca' | 'treinar'>('criar');
  const posts = useApp((s) => s.posts);
  const brand = useApp((s) => s.brand);
  const patch = useApp((s) => s.patch);
  const [fotos, setFotos] = useState<File[]>([]);
  const [refs, setRefs] = useState<File[]>([]);
  const [pedido, setPedido] = useState('');
  const [formato, setFormato] = useState<'' | FormatoId>('');
  const [step, setStep] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ post: Post; msg?: string } | null>(null);

  useEffect(() => { const c = takePendingCommand('mac'); if (c) setPedido(c); }, []);
  useEffect(() => {
    // link #/agente/mac?post=ID (vindo da conversa) abre a peça para aprovar
    const abrir = () => { const id = new URLSearchParams(location.hash.split('?')[1] ?? '').get('post'); const p = id && useApp.getState().posts.find((x) => x.id === id); if (p) setEdit({ post: p }); };
    abrir();
    window.addEventListener('hashchange', abrir);
    return () => window.removeEventListener('hashchange', abrir);
  }, []);

  const [prompt, setPrompt] = useState('');
  const querPrompt = !fotos.length && pedeSoPrompt(pedido);
  const [carr, setCarr] = useState<File | null>(null);
  const [quantas, setQuantas] = useState(1);
  const criar = async (qtd = 1) => {
    setQuantas(qtd);
    setPrompt('');
    // "me dá um prompt…": entrega o texto do prompt, não uma arte
    if (querPrompt) {
      setStep('Escrevendo o prompt…');
      try { setPrompt((await conversar('mac', pedido.trim(), [])).texto); } catch (e) { toast.err(friendlyError(e)); }
      setStep(null);
      return;
    }
    if (!fotos.length && !pedido.trim()) return toast.err('Diga o que você quer (ex.: "post de clareamento dental para a clínica") ou mande fotos.');
    let r: ResultadoJesse;
    try {
      r = await criarPecas({ pedido: pedido.trim(), fotos, referencias: refs, formato: formato || undefined, qtd }, setStep);
    } catch (e) { toast.err(friendlyError(e)); setStep(null); return; }
    setStep(null);
    for (const a of r.avisos) toast.info(a);
    const principal = r.posts.find((p) => p.format === 'feed') ?? r.posts[0];
    const v = principal ? versaoAtual(principal) : undefined;
    const problema = v?.revisao?.graves[0];
    const msg = `${r.resumo || 'Pronto.'}${problema ? ` Atenção: ${problema}` : ''} Gostou ou quer ajustar?`;
    setFotos([]); setRefs([]); setPedido(''); setFormato('');
    const opcoes = r.posts.filter((p) => p.format === principal?.format).length;
    if (opcoes > 1) { toast.ok(`Pronto! São ${opcoes} opções. Toque na que você mais gostou.`); window.scrollTo({ top: 0 }); setTimeout(() => document.querySelector('.arte-card')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 350); }
    else if (principal) setEdit({ post: principal, msg });
    setTab(principal?.format === 'story' ? 'stories' : 'feed');
  };

  const feed = posts.filter((p) => p.format === 'feed');
  const stories = posts.filter((p) => p.format === 'story');
  const scheduled = [...posts].filter((p) => p.scheduledFor && p.status !== 'publicado').sort((a, b) => (a.scheduledFor! < b.scheduledFor! ? -1 : 1));

  return (
    <AgentScope agent="mac" className="page">
      <AgentHero id="mac" stats={[
        { label: 'aguardando aprovação', value: posts.filter((p) => p.status === 'rascunho').length },
        { label: 'aprovados', value: posts.filter((p) => p.status === 'aprovado').length },
        { label: 'publicação autorizada', value: posts.filter((p) => p.status === 'agendado').length },
      ]}>
        <button className="btn white" onClick={() => setTab('criar')}><Sparkles size={18} /> Pedir uma arte</button>
        {!instagramReady() && <a href="#/integracoes" className="btn glass" onClick={(e) => { e.preventDefault(); irParaConexao('instagram'); }}>Conectar Instagram</a>}
      </AgentHero>
      <Tabs value={tab} onChange={setTab} items={[
        { id: 'criar', label: 'Criar' }, { id: 'feed', label: 'Feed', count: feed.filter((p) => p.status === 'rascunho').length },
        { id: 'stories', label: 'Stories', count: stories.filter((p) => p.status === 'rascunho').length }, { id: 'calendario', label: 'Calendário' },
        { id: 'marca', label: 'Marca' }, { id: 'treinar', label: 'Treinar por áudio' },
      ]} />
      <div className="mt16">
        {tab === 'criar' && (
          <div className="grid g2">
            <div className="card col" style={{ gap: 12 }}>
              <div className="card-title" style={{ marginBottom: 0 }}><h3>O que você precisa?</h3></div>
              <div className="composer" style={{ marginTop: 0 }}>
                <MicButton size="sm" onResult={(r) => r.transcript && setPedido((b) => (b ? `${b} ${r.transcript}` : r.transcript))} />
                <textarea className="textarea grow" style={{ minHeight: 96 }} value={pedido} onChange={(e) => setPedido(e.target.value)} placeholder="Fale ou escreva. Ex.: Vestido novo por 120 reais, até sábado" />
              </div>
              {!pedido && <div className="row wrap" style={{ gap: 6 }}>{IDEIAS.map((x) => <button type="button" key={x.t} className="chip" onClick={() => setPedido(x.t)}>{x.t}</button>)}</div>}
              <div className="js-formatos" role="radiogroup" aria-label="Formato">
                {([['', 'Post', 'pf'], ['feed11', 'Quadrado', 'pq'], ['story', 'Story', 'ps']] as const).map(([id, nome, forma]) => <button type="button" key={id} role="radio" aria-checked={formato === id} className={cls(formato === id && 'sim')} onClick={() => setFormato(id as FormatoId | '')}><i className={forma} aria-hidden /><span>{nome}</span></button>)}
              </div>
              <button className="btn agent lg" disabled={!!step || (!fotos.length && !pedido.trim())} onClick={() => void criar(1)}>
                {step ? 'Criando…' : <><Wand2 size={18} /> {fotos.length ? `Criar com ${fotos.length} foto${fotos.length > 1 ? 's' : ''}` : querPrompt ? 'Escrever o prompt' : 'Criar a arte'}</>}
              </button>
              {step && <Espera key={quantas} id={quantas > 1 ? 'arte-3' : querPrompt ? 'arte-prompt' : 'arte'} segundos={quantas > 1 ? 80 : querPrompt ? 12 : 35} texto={step.replace(/…$/, '')} className="colada" />}
              {fotos.length > 0 && !step && <button type="button" className="btn ghost" onClick={() => setCarr(fotos[0])}><GalleryHorizontal size={18} /> Virar um carrossel</button>}
              {!fotos.length && !querPrompt && <button className="btn ghost sm" disabled={!!step || !pedido.trim()} onClick={() => void criar(3)}>Quero 3 opções para escolher</button>}
              {prompt && (
                <div className="card soft col" style={{ gap: 10 }} data-prompt>
                  <p className="small" style={{ margin: 0, whiteSpace: 'pre-wrap', userSelect: 'text' }}>{prompt}</p>
                  <button type="button" className="btn agent sm" onClick={() => copiarTexto(prompt).then(() => toast.ok('Prompt copiado.'), () => toast.err('Não consegui copiar. Segure o dedo no texto para selecionar.'))}>Copiar prompt</button>
                </div>
              )}
              <p className="xsmall muted">Nada é publicado sem você aprovar.{!aiReady() && ' Modo básico: a inteligência ainda não foi ligada, então os textos são mais simples e as fotos não são analisadas.'}</p>
              <details className="js-mais">
                <summary>Outros formatos (YouTube, flyer, LinkedIn…)</summary>
                <select className="select mt8" value={formato} aria-label="Outros formatos" onChange={(e) => setFormato(e.target.value as FormatoId | '')}>
                  {ESCOLHA_FORMATO.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
                </select>
              </details>
            </div>
            <div className="card col" style={{ gap: 12 }}>
              <Soltar titulo="Tem foto? Coloque aqui" dica="Sem foto também funciona: a arte sai com ilustração" arquivos={fotos} setArquivos={setFotos} max={10} icone={<ImagePlus size={28} color="var(--agent)" />} />
              <details className="js-mais"><summary>Quero me inspirar em um post que gostei</summary><div className="mt8"><Soltar titulo="Post de inspiração" dica={n("a Jesse se inspira, sem copiar")} arquivos={refs} setArquivos={setRefs} max={3} icone={<Palette size={28} color="var(--agent)" />} /></div></details>
            </div>
          </div>
        )}
        {(tab === 'feed' || tab === 'stories') && (() => {
          const list = tab === 'feed' ? feed : stories;
          return !list.length ? (
            <div className="card"><Empty icon={<ImagePlus size={24} />} title="Nada por aqui ainda" text={n("Peça uma arte para a Jesse.")} action={<button className="btn agent" onClick={() => setTab('criar')}>Pedir uma arte</button>} /></div>
          ) : (
            <div className="grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${tab === 'feed' ? 200 : 150}px, 1fr))` }}>
              {list.map((p) => <PostThumb key={p.id} post={p} onClick={() => setEdit({ post: p })} />)}
            </div>
          );
        })()}
        {tab === 'calendario' && (
          <div className="card">
            <div className="card-title"><h3>Calendário de publicações</h3></div>
            {!scheduled.length ? <Empty icon={<CalendarClock size={24} />} title="Nada programado" /> : (
              <div className="list">
                {scheduled.map((p) => (
                  <div key={p.id} className="list-item clickable" onClick={() => setEdit({ post: p })}>
                    <div style={{ width: 92 }}><b className="small">{relativeDay(p.scheduledFor!)}</b><div className="xsmall muted">{fmtDate(p.scheduledFor!.slice(0, 10))} · {p.scheduledFor!.slice(11, 16)}</div></div>
                    <span className="chip agent">{p.format === 'feed' ? 'Feed' : 'Story'}</span>
                    <div className="grow small ellipsis">{p.headline || p.caption.split('\n')[0]}</div>
                    <span className={cls('chip', p.status === 'agendado' ? 'good' : '')}>{nomeStatus[p.status]}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {tab === 'marca' && (
          <>
            <div className="card">
              <div className="card-title"><h3>Identidade da marca</h3><span className="hint">{n("A Jesse usa isso em todo conteúdo")}</span></div>
              <div className="grid g2">
                <Field label="@ do Instagram"><input className="input" value={brand.handle} onChange={(e) => patch({ brand: { ...brand, handle: e.target.value } })} placeholder="@suaempresa" /></Field>
                <Field label="Tratamento de foto padrão">
                  <select className="select" value={brand.defaultLook} onChange={(e) => patch({ brand: { ...brand, defaultLook: e.target.value as PostLook } })}>
                    {LOOKS.map((l) => <option key={l.id} value={l.id}>{l.name} — {l.hint}</option>)}
                  </select>
                </Field>
                <Field label="Tom de voz" className="span2"><input className="input" value={brand.tone} onChange={(e) => patch({ brand: { ...brand, tone: e.target.value } })} /></Field>
                <Field label="Público ideal" className="span2"><input className="input" value={brand.audience} onChange={(e) => patch({ brand: { ...brand, audience: e.target.value } })} placeholder="Ex.: mulheres de 25 a 45" /></Field>
                <Field label="Nunca mostrar ou dizer" className="span2"><textarea className="textarea" value={brand.avoid} onChange={(e) => patch({ brand: { ...brand, avoid: e.target.value } })} placeholder="Ex.: rostos de pacientes sem autorização, preços" /></Field>
              </div>
            </div>
            <MarcaVisual />
          </>
        )}
        {tab === 'treinar' && <AudioTrainer agent="mac" />}
      </div>
      {carr && <CarrosselDaFoto foto={carr} assunto={pedido} onClose={() => setCarr(null)} />}
      <PostEditor post={edit?.post ?? null} mensagem={edit?.msg} onClose={() => setEdit(null)} />
    </AgentScope>
  );
}
