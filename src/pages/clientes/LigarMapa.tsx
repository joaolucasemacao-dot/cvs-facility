// Ligações da revenda: a chave do Google Maps, uma só para todos os clientes.
import { useEffect, useState } from 'react';
import { Espera } from '../../components/Espera';
import { Ic } from '../../components/Ic';
import { confirmDialog, toast } from '../../components/ui';
import { cls } from '../../lib/util';
import { cApi } from '../../services/connector';

const GUARDA = 'cvs-demo-mapa';
interface S { ligado: boolean; guardar?: string }
export function LigarMapa({ demo, ondeChave, copiar }: { demo: boolean; ondeChave?: string; copiar: (t: string, ok?: string) => void }) {
  const [s, setS] = useState<S | null>(null), [k, setK] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const mandar = (chave: string) => cApi<S>('/api/mapa/ligar', { method: 'POST', body: JSON.stringify({ chave }) });
  useEffect(() => { void (async () => {
    let x = await cApi<S>('/api/mapa'); const g = localStorage.getItem(GUARDA);
    if (!x.ligado && g) try { x = await mandar(g); } catch { localStorage.removeItem(GUARDA); } // o servidor grátis esquece quando dorme
    setS(x);
  })().catch(() => undefined); }, []);
  const ligar = async () => { setBusy(true); setMsg(''); try { const r = await mandar(k.trim()); if (r.guardar) try { localStorage.setItem(GUARDA, r.guardar); } catch { /* sem espaço */ } setS(r); setK(''); toast.ok('Google Maps ligado para todos os clientes!'); } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };
  if (!s) return null;
  const abrir = (href: string, t: string) => <a href={href} target="_blank" rel="noreferrer">{t}</a>;
  return (
    <details className={cls('cerebro muse', s.ligado && 'ligado')} open={!!msg || undefined}><summary><span aria-hidden><Ic e="📍" /></span><span className="grow"><b>Google Maps do Joe</b><small>{s.ligado ? 'Ligado para todos os clientes' : 'Falta a chave. Sem ela, usa um mapa com menos empresas'}</small></span></summary>
      <div className="col" style={{ gap: 12 }}>
        {s.ligado ? <button type="button" className="btn soft grande" onClick={async () => { if (!(await confirmDialog('Desligar o Google Maps de todos os clientes?', { okLabel: 'Desligar' }))) return; localStorage.removeItem(GUARDA); try { setS(await mandar('')); } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } }}>Trocar ou desligar</button> : <>
          <ol>
            <li>{abrir('https://console.cloud.google.com/projectcreate', 'Crie um projeto no Google Cloud')} e {abrir('https://console.cloud.google.com/billing', 'ative o faturamento')} com um cartão.</li>
            <li>{abrir('https://console.cloud.google.com/apis/library/places.googleapis.com', 'Abra a Places API (New)')} e toque em <b>Ativar</b>.</li>
            <li>{abrir('https://console.cloud.google.com/apis/credentials', 'Em Credenciais')}, toque em <b>Criar credenciais, Chave de API</b>. Em <b>Restrições de API</b>, deixe só a <b>Places API (New)</b>.</li>
            <li>Cole a chave aqui.</li>
          </ol>
          <form className="col" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); void ligar(); }}>
            <input className="input" type="password" autoComplete="off" placeholder="AIza…" aria-label="Chave do Google Maps" value={k} onChange={(e) => setK(e.target.value)} />
            <button className="btn primary grande" disabled={busy || k.trim().length < 30}>{busy ? <Espera id="ligar-mapa" segundos={4} texto="Testando com uma busca" curto /> : 'Testar e ligar'}</button>
          </form></>}
        {msg && <p className="small" style={{ color: 'var(--bad)' }}>{msg}</p>}
        <p className="small">O Google cobra por busca depois de uma cota grátis no mês. Cada cliente seu pode fazer até 40 buscas por dia. {abrir('https://mapsplatform.google.com/pricing/', 'Veja o preço no Google')}.</p>
        {demo && <p className="small">Este aparelho religa sozinho quando o servidor grátis dorme. Para não depender disso, {ondeChave ? abrir(ondeChave, 'abra o Render') : 'abra o servidor'} e crie <button type="button" className="copiavel" onClick={() => copiar('GOOGLE_MAPS_KEY', 'Nome copiado.')}>GOOGLE_MAPS_KEY</button> com a chave.</p>}
      </div>
    </details>
  );
}
