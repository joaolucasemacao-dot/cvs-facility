// Banner da empresa nos e-mails da Prospecção: manda uma imagem pronta ou o app monta um na hora, com as cores e a foto da empresa.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Sparkles } from 'lucide-react';
import { blobUrl } from '../lib/blobs';
import type { Banner } from '../lib/prospeccao';
import { cls } from '../lib/util';
import { formatPhoneBR } from '../lib/validators';
import { salvarBanner, tirarBanner } from '../services/prospeccao';
import { coresDaEmpresa, fotoDaMuse, fotoDoBanner, montarBanner, abrirImagem, podeMuse, temaDaEmpresa, type Modelo } from '../services/banner';
import { temasPara } from '../lib/siteTemas';
import type { Cores } from '../lib/siteVisuais';
import { coresDe } from '../lib/site';
import { useApp } from '../store/store';
import { Espera } from './Espera';
import { Field, Modal, Spinner, toast } from './ui';

const L = 1200;
/** foto do aparelho vira um JPG leve, com fundo branco se for transparente */
async function reduzir(f: File): Promise<string> {
  const url = URL.createObjectURL(f);
  try {
    const i = await abrirImagem(url), k = Math.min(1, L / i.naturalWidth, 900 / i.naturalHeight), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(i.naturalWidth * k)); c.height = Math.max(1, Math.round(i.naturalHeight * k));
    const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(i, 0, 0, c.width, c.height);
    for (const q of [0.88, 0.75, 0.6]) { const d = c.toDataURL('image/jpeg', q); if (d.length < 900_000) return d; }
    throw new Error('A imagem ficou pesada demais. Use uma menor.');
  } finally { URL.revokeObjectURL(url); }
}
export function BannerEmail({ open, onClose, banner, oferta, onBanner }: { open: boolean; onClose: () => void; banner: Banner | null; oferta: string; onBanner: (b: Banner | null) => void }) {
  const co = useApp((s) => s.company), arq = useRef<HTMLInputElement>(null);
  const [img, setImg] = useState(''), [onde, setOnde] = useState<Banner['onde']>('topo'), [criar, setCriar] = useState(false), [busy, setBusy] = useState(false);
  const [nome, setNome] = useState(''), [frase, setFrase] = useState(''), [cor, setCor] = useState(0), [modelo, setModelo] = useState<Modelo>('lado'), [muse, setMuse] = useState(''), [fazendo, setFazendo] = useState(false);
  const marca = useApp((s) => s.brand), op = useMemo<Cores[]>(() => { const t = temaDaEmpresa(), c0 = coresDaEmpresa(); return [c0, ...(marca.corLogo ? [coresDe(marca.corLogo, c0)] : []), ...t.cores, ...temasPara(co.segment).slice(1).map((x) => x.cores[0])].filter((c, i, l) => l.findIndex((y) => y.marca === c.marca && y.papel === c.papel) === i).slice(0, 8); }, [open, marca.corLogo, co.segment]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!open) return; setImg(banner?.imagem ?? ''); setOnde(banner?.onde ?? 'topo'); setCriar(false); setNome(co.tradeName || co.name || ''); setFrase(oferta.split(/[.,;]/)[0].slice(0, 90)); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open || !criar) return;
    let vivo = true;
    const i = setTimeout(() => { void (async () => {
      const t = temaDaEmpresa(), site = useApp.getState().ferramentas.vitrine?.site, logo = marca.logoKey ? await blobUrl(marca.logoKey).catch(() => undefined) : undefined;
      const d = await montarBanner({ nome: nome.trim() || 'Sua empresa', frase: frase.trim(), contato: [co.city, co.phone ? formatPhoneBR(co.phone) : ''].filter(Boolean).join(' · '), cores: op[cor] ?? op[0], letra: site?.letra ?? t.letra, enfeite: site?.enfeite ?? t.enfeite, modelo, foto: muse || await fotoDoBanner(), logo });
      if (vivo) setImg(d);
    })().catch((e) => toast.err(e instanceof Error ? e.message : String(e))); }, 150);
    return () => { vivo = false; clearTimeout(i); };
  }, [open, criar, nome, frase, cor, modelo, muse, op, co.capa, co.city, co.phone, marca.logoKey]);
  const daMuse = async () => { setFazendo(true); try { setMuse(await fotoDaMuse()); if (modelo === 'centro') setModelo('foto'); } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } finally { setFazendo(false); } };
  const fazer = async (f: () => Promise<{ banner: Banner | null }>, ok: string) => { setBusy(true); try { onBanner((await f()).banner); toast.ok(ok); onClose(); } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };
  return (
    <Modal open={open} onClose={onClose} title="Banner da empresa" footer={img
      ? <>{banner && !criar && <button className="btn ghost" disabled={busy} onClick={() => void fazer(tirarBanner, 'Banner tirado.')}>Tirar</button>}<button className="btn primary verde grow" disabled={busy} onClick={() => void fazer(() => salvarBanner({ imagem: img, onde }), 'Banner guardado! Vai em todos os e-mails.')}>{busy ? <Spinner /> : 'Usar este banner'}</button></>
      : undefined}>
      <div className="col bn" style={{ gap: 14 }}>
        <input ref={arq} type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { setImg(await reduzir(f)); setCriar(false); } catch (x) { toast.err(x instanceof Error ? x.message : String(x)); } }} />
        {img ? <img className="bn-ver" src={img} alt="Como fica o banner" /> : <p className="text2">Uma imagem larga com o nome da sua empresa. Aparece dentro de cada e-mail e passa mais confiança.</p>}
        {criar && <>
          <div className="bn-cores" role="radiogroup" aria-label="Cor do banner">{op.map((c, i) => <button type="button" key={c.marca + c.papel} role="radio" aria-checked={i === cor} aria-label={`Cor ${i + 1}`} className={cls(i === cor && 'sim')} style={{ background: `linear-gradient(135deg,${c.marca} 58%,${c.apoio} 58%)` }} onClick={() => setCor(i)} />)}</div>
          <div className="bn-onde tres" role="radiogroup" aria-label="Modelo do banner">{([['lado', 'Foto ao lado'], ['foto', 'Foto inteira'], ['centro', 'Só a logo']] as const).map(([id, t]) => <button type="button" key={id} role="radio" aria-checked={modelo === id} className={cls(modelo === id && 'sim')} onClick={() => setModelo(id)}>{t}</button>)}</div>
          {podeMuse() && (fazendo ? <Espera id="banner-muse" segundos={30} texto="A Jesse está criando a foto" /> : <button type="button" className="btn soft grande" onClick={() => void daMuse()}><Sparkles size={18} /> Criar uma foto com a Jesse</button>)}
          <Field label="Nome"><input className="input" value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} /></Field>
          <Field label="Frase"><input className="input" value={frase} maxLength={110} onChange={(e) => setFrase(e.target.value)} placeholder="Ex.: marmitas para equipes" /></Field>
        </>}
        {img && !criar && <div className="bn-onde" role="radiogroup" aria-label="Lugar do banner">{([['topo', 'No começo'], ['fim', 'No fim']] as const).map(([id, t]) => <button type="button" key={id} role="radio" aria-checked={onde === id} className={cls(onde === id && 'sim')} onClick={() => setOnde(id)}>{t}</button>)}</div>}
        {!criar && <button type="button" className={cls('btn grande', img ? 'ghost' : 'primary verde')} onClick={() => setCriar(true)}><Sparkles size={18} /> {img ? 'Montar outro para mim' : 'Montar um para mim'}</button>}
        <button type="button" className="btn ghost grande" onClick={() => arq.current?.click()}><ImagePlus size={18} /> {img && !criar ? 'Trocar a imagem' : 'Já tenho, quero enviar'}</button>
      </div>
    </Modal>
  );
}
