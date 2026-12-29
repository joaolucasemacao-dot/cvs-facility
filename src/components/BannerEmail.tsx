// Banner da empresa nos e-mails da Prospecção: manda uma imagem pronta ou o app monta um na hora, com as cores e a foto da empresa.
import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Sparkles } from 'lucide-react';
import { blobUrl } from '../lib/blobs';
import type { Banner } from '../lib/prospeccao';
import { cls } from '../lib/util';
import { salvarBanner, tirarBanner } from '../services/prospeccao';
import { useApp } from '../store/store';
import { Field, Modal, Spinner, toast } from './ui';

const L = 1200, A = 400;
const CORES = [['#0f5132', '#22a55b'], ['#0b3a6e', '#2f7ff0'], ['#4a1d6e', '#a855f7'], ['#7a1d1d', '#ef5a3c'], ['#111827', '#475569'], ['#7a4a06', '#eab308']] as const;
const abrir = (url: string) => new Promise<HTMLImageElement>((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => erro(new Error('Não consegui abrir essa imagem. Use JPG ou PNG.')); i.src = url; });
/** foto do aparelho vira um JPG leve, com fundo branco se for transparente */
async function reduzir(f: File): Promise<string> {
  const url = URL.createObjectURL(f);
  try {
    const i = await abrir(url), k = Math.min(1, L / i.naturalWidth, 900 / i.naturalHeight), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(i.naturalWidth * k)); c.height = Math.max(1, Math.round(i.naturalHeight * k));
    const x = c.getContext('2d')!; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(i, 0, 0, c.width, c.height);
    for (const q of [0.88, 0.75, 0.6]) { const d = c.toDataURL('image/jpeg', q); if (d.length < 900_000) return d; }
    throw new Error('A imagem ficou pesada demais. Use uma menor.');
  } finally { URL.revokeObjectURL(url); }
}
function linhas(x: CanvasRenderingContext2D, t: string, larg: number, max: number): string[] {
  const out: string[] = []; let l = '';
  for (const p of t.split(/\s+/)) { if (l && x.measureText(`${l} ${p}`).width > larg) { out.push(l); l = p; } else l = l ? `${l} ${p}` : p; }
  if (l) out.push(l);
  if (out.length > max) { out.length = max; while (x.measureText(`${out[max - 1]}…`).width > larg) out[max - 1] = out[max - 1].slice(0, -1); out[max - 1] = `${out[max - 1].trimEnd()}…`; }
  return out;
}
async function montar(o: { nome: string; frase: string; contato: string; cor: readonly [string, string]; foto?: string }): Promise<string> {
  await document.fonts?.load('800 80px Inter').catch(() => undefined);
  const c = document.createElement('canvas'); c.width = L; c.height = A;
  const x = c.getContext('2d')!, g = x.createLinearGradient(0, 0, L, A); g.addColorStop(0, o.cor[0]); g.addColorStop(1, o.cor[1]);
  x.fillStyle = g; x.fillRect(0, 0, L, A);
  const foto = o.foto ? await abrir(o.foto).catch(() => null) : null;
  if (foto) {
    x.save(); x.beginPath(); x.moveTo(760, 0); x.lineTo(L, 0); x.lineTo(L, A); x.lineTo(680, A); x.closePath(); x.clip();
    const k = Math.max((L - 680) / foto.naturalWidth, A / foto.naturalHeight), w = foto.naturalWidth * k, h = foto.naturalHeight * k;
    x.drawImage(foto, 680 + (L - 680 - w) / 2, (A - h) / 2, w, h); x.restore();
    x.strokeStyle = '#ffffff'; x.lineWidth = 10; x.beginPath(); x.moveTo(760, -10); x.lineTo(680, A + 10); x.stroke();
  } else { x.fillStyle = '#ffffff14'; for (const [a, b, r] of [[1080, 60, 210], [960, 380, 150], [1190, 330, 120]]) { x.beginPath(); x.arc(a, b, r, 0, 7); x.fill(); } }
  const larg = foto ? 570 : 900, fonte = (p: number, t: number) => { x.font = `${p} ${t}px Inter, Arial, sans-serif`; };
  x.fillStyle = '#fff'; x.textBaseline = 'top';
  let t = 78; fonte(800, t); while (t > 40 && linhas(x, o.nome, larg, 9).length > 2) fonte(800, t -= 4);
  const nome = linhas(x, o.nome, larg, 2); fonte(500, 42); const fr = linhas(x, o.frase, larg, 2);
  const alt = nome.length * t * 1.08 + (fr.length ? 18 + fr.length * 52 : 0) + (o.contato ? 78 : 0);
  let y = (A - alt) / 2; fonte(800, t); for (const l of nome) { x.fillText(l, 60, y); y += t * 1.08; }
  y += fr.length ? 18 : 0; fonte(500, 42); x.globalAlpha = 0.94; for (const l of fr) { x.fillText(l, 60, y); y += 52; } x.globalAlpha = 1;
  if (o.contato) { fonte(700, 34); const w = x.measureText(o.contato).width + 44; y += 16; x.fillStyle = '#ffffff'; x.beginPath(); x.roundRect(60, y, w, 62, 31); x.fill(); x.fillStyle = o.cor[0]; x.fillText(o.contato, 82, y + 14); }
  return c.toDataURL('image/jpeg', 0.9);
}

export function BannerEmail({ open, onClose, banner, oferta, onBanner }: { open: boolean; onClose: () => void; banner: Banner | null; oferta: string; onBanner: (b: Banner | null) => void }) {
  const co = useApp((s) => s.company), arq = useRef<HTMLInputElement>(null);
  const [img, setImg] = useState(''), [onde, setOnde] = useState<Banner['onde']>('topo'), [criar, setCriar] = useState(false), [busy, setBusy] = useState(false);
  const [nome, setNome] = useState(''), [frase, setFrase] = useState(''), [cor, setCor] = useState(0);
  useEffect(() => { if (!open) return; setImg(banner?.imagem ?? ''); setOnde(banner?.onde ?? 'topo'); setCriar(false); setNome(co.tradeName || co.name || ''); setFrase(oferta.split(/[.,;]/)[0].slice(0, 90)); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open || !criar) return;
    let vivo = true;
    const i = setTimeout(() => { void (async () => { const foto = await blobUrl(co.capa).catch(() => undefined); const d = await montar({ nome: nome.trim() || 'Sua empresa', frase: frase.trim(), contato: [co.city, co.phone].filter(Boolean).join(' · '), cor: CORES[cor], foto }); if (vivo) setImg(d); })(); }, 150);
    return () => { vivo = false; clearTimeout(i); };
  }, [open, criar, nome, frase, cor, co.capa, co.city, co.phone]);
  const fazer = async (f: () => Promise<{ banner: Banner | null }>, ok: string) => { setBusy(true); try { onBanner((await f()).banner); toast.ok(ok); onClose(); } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };
  return (
    <Modal open={open} onClose={onClose} title="Banner da empresa" footer={img
      ? <>{banner && !criar && <button className="btn ghost" disabled={busy} onClick={() => void fazer(tirarBanner, 'Banner tirado.')}>Tirar</button>}<button className="btn primary verde grow" disabled={busy} onClick={() => void fazer(() => salvarBanner({ imagem: img, onde }), 'Banner guardado! Vai em todos os e-mails.')}>{busy ? <Spinner /> : 'Usar este banner'}</button></>
      : undefined}>
      <div className="col bn" style={{ gap: 14 }}>
        <input ref={arq} type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { setImg(await reduzir(f)); setCriar(false); } catch (x) { toast.err(x instanceof Error ? x.message : String(x)); } }} />
        {img ? <img className="bn-ver" src={img} alt="Como fica o banner" /> : <p className="text2">Uma imagem larga com o nome da sua empresa. Aparece dentro de cada e-mail e passa mais confiança.</p>}
        {criar && <>
          <div className="bn-cores" role="radiogroup" aria-label="Cor do banner">{CORES.map((c, i) => <button type="button" key={c[0]} role="radio" aria-checked={i === cor} aria-label={`Cor ${i + 1}`} className={cls(i === cor && 'sim')} style={{ background: `linear-gradient(135deg,${c[0]},${c[1]})` }} onClick={() => setCor(i)} />)}</div>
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
