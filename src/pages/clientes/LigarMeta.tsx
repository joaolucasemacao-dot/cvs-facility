// Ligações da revenda: a chave da Biblioteca de Anúncios da Meta, que faz o Espião buscar sozinho em todos os clientes.
import { useEffect, useState } from 'react';
import { Espera } from '../../components/Espera';
import { Ic } from '../../components/Ic';
import { toast } from '../../components/ui';
import { cls } from '../../lib/util';
import { cApi } from '../../services/connector';
import type { Situacao } from '../../services/espiao';

const GUARDA = 'cvs-demo-meta';
type Ligou = Situacao & { dias?: number; achou?: number; guardar?: string };
export function LigarMeta({ demo, ondeChave, copiar }: { demo: boolean; ondeChave?: string; copiar: (t: string, ok?: string) => void }) {
  const [s, setS] = useState<Situacao | null>(null), [token, setToken] = useState(''), [app, setApp] = useState(''), [segredo, setSegredo] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState(''), [trocar, setTrocar] = useState(false);
  const mandar = (b: unknown) => cApi<Ligou>('/api/espiao/ligar', { method: 'POST', body: JSON.stringify(b) });
  useEffect(() => { void (async () => {
    let x = await cApi<Situacao>('/api/espiao'); const k = localStorage.getItem(GUARDA);
    if (!x.ligado && !x.venceu && k) try { x = await mandar({ token: k }); } catch { localStorage.removeItem(GUARDA); } // o servidor grátis esquece quando dorme
    setS(x);
  })().catch(() => undefined); }, []);
  const ligar = async () => {
    setBusy(true); setMsg('');
    try {
      const r = await mandar({ token: token.trim(), appId: app.trim(), segredo: segredo.trim() });
      if (r.guardar) try { localStorage.setItem(GUARDA, r.guardar); } catch { /* sem espaço */ }
      setS(r); setToken(''); setSegredo(''); setTrocar(false); toast.ok(r.dias ? `Ligado por ${r.dias} dias para todos os clientes!` : 'Ligado para todos os clientes!');
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  if (!s) return null;
  const abrir = (href: string, t: string) => <a href={href} target="_blank" rel="noreferrer">{t}</a>;
  return (
    <details className={cls('cerebro muse', s.ligado && 'ligado')} open={!!msg || s.venceu || undefined}><summary><span aria-hidden><Ic e="🔎" /></span><span className="grow"><b>Anúncios do Espião (Meta)</b><small>{s.ligado ? 'Buscando sozinho para todos os clientes' : s.venceu ? 'A chave venceu: gere outra' : 'Falta ligar a busca automática. É grátis'}</small></span></summary>
      <div className="col" style={{ gap: 12 }}>
        <p>Com isto, o Espião busca sozinho os anúncios em português que estão no ar em Portugal e no resto da Europa. A Meta não entrega por aqui os que rodam só no Brasil: para esses, o cliente abre a biblioteca com um toque e manda o print.</p>
        {(!s.ligado || trocar) ? <><ol>
          <li>{abrir('https://www.facebook.com/ID', 'Confirme a sua identidade na Meta')} com um documento. É a sua conta pessoal do Facebook. Costuma levar de 1 a 3 dias.</li>
          <li>{abrir('https://www.facebook.com/ads/library/api', 'Abra a página da API da Biblioteca de Anúncios')} e aceite os termos.</li>
          <li>{abrir('https://developers.facebook.com/apps/', 'Crie um app na Meta')} com o nome <b>CVS Facility</b>. Se já tem um, use o mesmo.</li>
          <li>{abrir('https://developers.facebook.com/tools/explorer/', 'Abra o gerador de chaves')}, escolha o seu app e toque em <b>Generate Access Token</b>. Se ele pedir uma permissão, marque <b>ads_read</b>.</li>
          <li>Cole a chave aqui. Ela dura poucas horas. Para durar semanas, cole também o <b>número do app</b> e a <b>chave secreta</b>, que ficam no app, em <b>Configurações, Básico</b>.</li>
        </ol>
        <form className="col" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); void ligar(); }}>
          <input className="input" type="password" autoComplete="off" placeholder="Chave de acesso (EAA…)" aria-label="Chave de acesso da Meta" value={token} onChange={(e) => setToken(e.target.value)} />
          <input className="input" inputMode="numeric" autoComplete="off" placeholder="Número do app" aria-label="Número do app da Meta" value={app} onChange={(e) => setApp(e.target.value)} />
          <input className="input" type="password" autoComplete="off" placeholder="Chave secreta do app" aria-label="Chave secreta do app da Meta" value={segredo} onChange={(e) => setSegredo(e.target.value)} />
          <button className="btn primary grande" disabled={busy || token.trim().length < 30}>{busy ? <Espera id="meta-biblioteca" segundos={5} texto="Testando com uma busca" curto /> : 'Testar e ligar'}</button>
        </form></> : <button type="button" className="btn soft grande" onClick={() => setTrocar(true)}>Trocar a chave</button>}
        {msg && <p className="small" style={{ color: 'var(--bad)' }}>{msg}</p>}
        {demo && <details><summary className="small">Deixar ligado mesmo quando o servidor grátis dormir</summary><p className="small">Este aparelho religa sozinho quando você abre o painel. Para não depender disso, {ondeChave ? abrir(ondeChave, 'abra esta página do Render') : 'nas variáveis do servidor'} {ondeChave ? 'e crie' : 'crie'} <button type="button" className="copiavel" onClick={() => copiar('META_BIBLIOTECA_TOKEN', 'Nome copiado.')}>META_BIBLIOTECA_TOKEN</button> com a chave.</p></details>}
      </div>
    </details>
  );
}
