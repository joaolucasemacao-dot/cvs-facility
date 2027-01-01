// Colocar a logo, ou criar uma simples quando a pessoa ainda não tem. Usada no site, nos ajustes e no começo do aplicativo.
import { erroClaro } from '../lib/erroClaro.ts';
import { useEffect, useRef, useState } from 'react';
import { ImagePlus, PencilRuler } from 'lucide-react';
import { useBlobUrl } from './useBlobUrl';
import { temasPara } from '../lib/siteTemas';
import { cls } from '../lib/util';
import { desenharLogo, guardarLogo, usarLogoDesenhada, type Rascunho } from '../services/marca';
import { useApp } from '../store/store';
import { Espera } from './Espera';
import { Modal, toast } from './ui';

export function LogoDaEmpresa({ nome, ramo, nota }: { nome: string; ramo: string; nota?: string }) {
  const k = useApp((s) => s.brand.logoKey), url = useBlobUrl(k), arq = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false), [cria, setCria] = useState(false);
  const por = async (f?: File) => { if (!f) return; setBusy(true); try { await guardarLogo(f); toast.ok('Logo guardada.'); } catch (e) { toast.err(erroClaro(e)); } finally { setBusy(false); } };
  return (
    <div className="logo-cx">
      <button type="button" className={cls('lg-vaga', k && 'cheia')} disabled={busy} onClick={() => arq.current?.click()} aria-label={k ? 'Trocar a logo' : 'Colocar a logo'}>{url ? <img src={url} alt="Logo da empresa" /> : <ImagePlus size={34} />}</button>
      <input ref={arq} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void por(f); }} />
      {busy ? <Espera id="logo" segundos={2} texto="Ajustando a logo" curto /> : <button type="button" className={k ? 'btn soft grande' : 'btn primary grande'} onClick={() => arq.current?.click()}><ImagePlus size={19} /> {k ? 'Trocar a logo' : 'Colocar a minha logo'}</button>}
      {!busy && <button type="button" className="pr-link centro" onClick={() => setCria(true)}><PencilRuler size={17} /> {k ? 'Criar outra com o nome' : 'Ainda não tenho logo'}</button>}
      {nota && <small className="fe-nota">{nota}</small>}
      {cria && <CriarLogo nome={nome} ramo={ramo} onClose={() => setCria(false)} />}
    </div>
  );
}
function Amostra({ nome, r, sim, on }: { nome: string; r: Rascunho; sim: boolean; on: () => void }) {
  const [u, setU] = useState('');
  useEffect(() => { let vale = true, x = ''; void desenharLogo(nome, r).then((b) => { x = URL.createObjectURL(b); if (vale) setU(x); else URL.revokeObjectURL(x); }); return () => { vale = false; if (x) setTimeout(() => URL.revokeObjectURL(x), 500); }; }, [nome, r]);
  return <button type="button" aria-pressed={sim} className={cls(sim && 'sim')} onClick={on}>{u ? <img src={u} alt="" /> : <span className="st-espera" />}</button>;
}
const PADRAO = ['#1d4740', '#1e3a63', '#a8261b', '#26292b', '#7a4a92', '#b4441a', '#a13a5c', '#3a6a3c'];
function CriarLogo({ nome, ramo, onClose }: { nome: string; ramo: string; onClose: () => void }) {
  const ts = temasPara(ramo), cores = [...new Set([...ts.map((t) => t.cores[0].marca), ...PADRAO])].slice(0, 8), [cor, setCor] = useState(cores[0]), [sim, setSim] = useState(0), [busy, setBusy] = useState(false);
  const letras = [...new Set([...ts.map((t) => t.letra ?? 'limpa'), 'limpa', 'romana', 'galeria'] as const)].slice(0, 3);
  const [l, setL] = useState<Rascunho[]>([]);
  useEffect(() => setL(letras.flatMap((letra, i) => [{ letra, cor, forma: 'nome' as const }, { letra, cor, forma: i % 2 ? 'inicial' as const : 'selo' as const }])), [cor]); // eslint-disable-line react-hooks/exhaustive-deps
  const usar = async () => { setBusy(true); try { await usarLogoDesenhada(nome, l[sim]); toast.ok('Logo guardada.'); onClose(); } catch (e) { toast.err(erroClaro(e)); setBusy(false); } };
  return (
    <Modal open onClose={onClose} title="Uma logo com o nome" footer={<button className="btn primary verde grande" disabled={busy || !nome.trim() || !l.length} onClick={() => void usar()}>Usar esta</button>}>
      <div className="col" style={{ gap: 16 }}>
        {!nome.trim() && <p className="fe-erro">Escreva primeiro o nome da empresa.</p>}
        <div className="st-cores" role="group" aria-label="Cor da logo">{cores.map((c) => <button type="button" key={c} aria-label={`Cor ${c}`} aria-pressed={c === cor} className={cls(c === cor && 'sim')} style={{ background: c }} onClick={() => setCor(c)} />)}</div>
        <div className="lg-opcoes">{l.map((r, i) => <Amostra key={`${r.letra}${r.forma}`} nome={nome} r={r} sim={i === sim} on={() => setSim(i)} />)}</div>
        <p className="fe-nota">Serve para começar. Quando tiver a sua, é só trocar.</p>
      </div>
    </Modal>
  );
}
