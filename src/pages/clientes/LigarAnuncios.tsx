// Ligações da revenda: a busca de anúncios do Brasil, que faz o Espião trabalhar sozinho em todos os clientes. Também a lista do que falta ligar.
import { useEffect, useState } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { Espera } from '../../components/Espera';
import { Ic } from '../../components/Ic';
import { confirmDialog, toast } from '../../components/ui';
import { cls } from '../../lib/util';
import { cApi } from '../../services/connector';
import type { Situacao } from '../../services/espiao';

const GUARDA = 'cvs-demo-anuncios', CONTA = 'https://app.scrapecreators.com';
type Ligou = Situacao & { achou?: number; guardar?: string };
export function LigarAnuncios({ demo, ondeChave, copiar, onMudou }: { demo: boolean; ondeChave?: string; copiar: (t: string, ok?: string) => void; onMudou: () => void }) {
  const [s, setS] = useState<Situacao | null>(null), [k, setK] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState('');
  const mandar = (brasil: string) => cApi<Ligou>('/api/espiao/ligar', { method: 'POST', body: JSON.stringify({ brasil }) });
  useEffect(() => { void (async () => {
    let x = await cApi<Situacao>('/api/espiao'); const g = localStorage.getItem(GUARDA);
    if (!x.brasil?.ligado && !x.brasil?.problema && g) try { x = await mandar(g); onMudou(); } catch { /* sem crédito ou fora do ar: tenta de novo na próxima vez */ } // o servidor grátis esquece quando dorme
    setS(x);
  })().catch(() => undefined); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const ligar = async () => {
    setBusy(true); setMsg('');
    try { const r = await mandar(k.trim()); if (r.guardar) try { localStorage.setItem(GUARDA, r.guardar); } catch { /* sem espaço */ } setS(r); setK(''); toast.ok(`Ligado! O teste achou ${r.achou ?? 0} anúncios no ar.`); onMudou(); }
    catch (e) { setMsg(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const desligar = async () => { if (!(await confirmDialog('Desligar a busca de anúncios de todos os clientes?', { okLabel: 'Desligar' }))) return; localStorage.removeItem(GUARDA); try { setS(await mandar('')); onMudou(); } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } };
  if (!s) return null;
  const b = s.brasil, semCredito = b?.problema === 'credito', abrir = (href: string, t: string) => <a href={href} target="_blank" rel="noreferrer">{t}</a>;
  return (
    <details className={cls('cerebro muse', b?.ligado && !semCredito && 'ligado')} open={!!msg || !!b?.problema || undefined}><summary><span aria-hidden><Ic e="🔎" /></span><span className="grow"><b>Anúncios do Brasil (Espião)</b><small>{semCredito ? 'Acabaram os créditos da busca' : b?.problema === 'chave' ? 'A chave parou de funcionar: cole outra' : b?.ligado ? `Buscando sozinho${b.saldo != null ? `. Restam ${b.saldo.toLocaleString('pt-BR')} buscas` : ' para todos os clientes'}` : 'Falta ligar. Leva uns 2 minutos'}</small></span></summary>
      <div className="col" style={{ gap: 12 }}>
        <p>Com isto, o Espião vai sozinho até os anúncios que estão no ar no Brasil. O seu cliente só diz o que vende.</p>
        {b?.ligado ? <>{semCredito && <a className="btn primary grande" href={`${CONTA}/billing`} target="_blank" rel="noreferrer">Colocar mais créditos</a>}<button type="button" className="btn soft grande" onClick={() => void desligar()}>Trocar ou desligar</button></> : <>
          <ol>
            <li>{abrir(CONTA, 'Abra o ScrapeCreators')} e entre com o seu <b>GitHub</b>. Segundo eles, conta nova ganha 10 mil buscas grátis, sem cartão.</li>
            <li>Copie a sua <b>API key</b>, que aparece na tela.</li>
            <li>Cole aqui e toque em <b>Testar e ligar</b>.</li>
          </ol>
          <form className="col" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); void ligar(); }}>
            <input className="input" type="password" autoComplete="off" placeholder="Cole a chave" aria-label="Chave da busca de anúncios" value={k} onChange={(e) => setK(e.target.value)} />
            <button className="btn primary grande" disabled={busy || k.trim().length < 12}>{busy ? <Espera id="ligar-anuncios" segundos={8} texto="Testando com uma busca" curto /> : 'Testar e ligar'}</button>
          </form></>}
        {msg && <p className="small" style={{ color: 'var(--bad)' }}>{msg}</p>}
        <p className="small">Cada pedido usa de 1 a 3 buscas, e o resultado vale por um dia. Cada cliente pode fazer até 20 pedidos por dia.</p>
        <details><summary className="small">É da Meta?</summary><p className="small">Não. A Meta não oferece uma busca automática para os anúncios comuns do Brasil. Este é um serviço de terceiros que lê a biblioteca pública de anúncios. Só a palavra procurada vai para lá, nada dos seus clientes. Não tem ligação com o seu WhatsApp nem com a sua conta da Meta.</p></details>
        {demo && <p className="small">Este aparelho religa sozinho quando o servidor grátis dorme. Para não depender disso, {ondeChave ? abrir(ondeChave, 'abra o Render') : 'abra o servidor'} e crie <button type="button" className="copiavel" onClick={() => copiar('ANUNCIOS_BRASIL_KEY', 'Nome copiado.')}>ANUNCIOS_BRASIL_KEY</button> com a chave.</p>}
      </div>
    </details>
  );
}

export interface Ligacoes { ia: boolean; servidor: boolean; anuncios: boolean; mapa: boolean; imagens: boolean; gmail: boolean }
const ITENS: [keyof Ligacoes, string, string, string][] = [
  ['ia', 'Inteligência (Claude)', 'Sem ela, os agentes usam só respostas prontas', 'essencial'],
  ['servidor', 'Servidor que não dorme', 'No grátis, as conversas somem quando ele dorme', 'essencial'],
  ['anuncios', 'Anúncios do Brasil', 'Sem ela, o Espião mostra só um exemplo', 'Espião'],
  ['imagens', 'Imagens da Jesse', 'Sem ela, as artes saem só com texto ou com as fotos da empresa', 'Jesse'],
  ['mapa', 'Google Maps', 'Sem ela, o mapa tem menos empresas e as avaliações vão por print', 'Joe e Lex'],
  ['gmail', 'Envio pelo Gmail', 'Sem ela, o cliente envia a prospecção um por um', 'Prospecção'],
];
export const quantasFaltam = (l: Ligacoes) => ITENS.filter(([k]) => !l[k]).length;
/** uma lista só, com a verdade: o que já funciona e o que ainda depende de uma chave */
export function FaltaLigar({ l }: { l: Ligacoes }) {
  const falta = quantasFaltam(l);
  const ir = (k: string) => { const d = document.getElementById(`lig-${k}`); const x = d?.querySelector('details'); if (x) x.open = true; d?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  return (
    <section><h2 className="fe-titulo">{falta ? `${falta === 1 ? 'Falta 1 ligação' : `Faltam ${falta} ligações`}` : 'Tudo ligado'}</h2>
      <div className="fe-lista lig-lista">{ITENS.map(([k, nome, sem, de]) => l[k]
        ? <div key={k} className="fe-linha"><span className="fe-mini ok"><Check size={18} aria-hidden /></span><span className="grow"><b>{nome}</b><small>Funcionando</small></span></div>
        : <button type="button" key={k} className="fe-linha" onClick={() => ir(k)}><span className="fe-mini"><i aria-hidden /></span><span className="grow"><b>{nome}</b><small>{sem}</small></span><em className={cls(de === 'essencial' && 'forte')}>{de}</em><ChevronRight size={18} aria-hidden /></button>)}</div>
    </section>
  );
}
