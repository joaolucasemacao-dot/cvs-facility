// O carrossel pronto na tela: passa com o dedo, copia o texto e leva para o Instagram. E a conta de anúncios.
import { erroClaro } from '../lib/erroClaro.ts';
import { copiarTexto } from '../lib/copiar';
import { useState } from 'react';
import { Copy, ExternalLink, Share2 } from 'lucide-react';
import { ligarConta, type Escolha } from '../services/anuncios';
import { levarImagens, type Pronto } from '../services/carrossel';
import { Field, Modal, toast } from './ui';

export const Fita = ({ p }: { p: Pronto }) => <div className="fe-fita" tabIndex={0} aria-label="Imagens do carrossel">{p.urls.map((u, i) => <img key={u} src={u} alt={`${i + 1}: ${p.carrossel.laminas[i].titulo}`} />)}</div>;

export function LevarCarrossel({ p, nome }: { p: Pronto; nome: string }) {
  const copiar = async () => { try { await copiarTexto(p.legenda); toast.ok('Texto copiado. Cole na legenda.'); } catch { toast.err('Não consegui copiar.'); } };
  const levar = async () => { try { await copiarTexto(p.legenda); } catch { /* o botão de copiar continua ali */ } const r = await levarImagens(p, nome); if (r === 'baixado') toast.ok('Imagens baixadas. O texto já está copiado.'); };
  return <div className="pr-decide"><button type="button" className="btn ghost grande" onClick={() => void copiar()}><Copy size={18} /> Texto</button><button type="button" className="btn primary verde grande" onClick={() => void levar()}><Share2 size={18} /> Postar</button></div>;
}

/** liga a conta de anúncios: cola uma chave e escolhe a conta e a Página pelos nomes */
export function LigarAnuncios({ onPronto, onClose, revenda }: { onPronto: (token: string, conta: string) => void; onClose: () => void; revenda?: boolean }) {
  const [token, setToken] = useState(''), [r, setR] = useState<{ contas: Escolha[]; paginas: Escolha[] } | null>(null), [conta, setConta] = useState(''), [pagina, setPagina] = useState(''), [busy, setBusy] = useState(false), [erro, setErro] = useState('');
  const ir = async () => {
    setBusy(true); setErro('');
    try {
      const x = await ligarConta(r ? { conta, pagina } : { token: token.trim() });
      if (x.ligado && (x.pagina || revenda)) { toast.ok('Conta de anúncios ligada!'); onPronto(token.trim(), conta); return; }
      if (!r && !x.paginas.length && !revenda) return setErro('A chave não tem nenhuma Página do Facebook. Dê acesso à Página para o usuário da chave.');
      setR(x); if (x.contas.length === 1) setConta(x.contas[0].id); if (x.paginas.length === 1) setPagina(x.paginas[0].id);
    } catch (e) { setErro(erroClaro(e)); } finally { setBusy(false); }
  };
  const lista = (titulo: string, l: Escolha[], v: string, set: (x: string) => void) => l.length > 1 && <div className="field"><span>{titulo}</span><div className="fe-chips coluna">{l.slice(0, 40).map((x) => <button type="button" key={x.id} aria-pressed={v === x.id} className={v === x.id ? 'sim' : ''} onClick={() => set(x.id)}>{x.nome}</button>)}</div></div>;
  return (
    <Modal open onClose={onClose} title="Conta de anúncios" footer={<button className="btn primary verde grande" disabled={busy || (r ? !conta || (!revenda && !pagina) : token.trim().length < 30)} onClick={() => void ir()}>{busy ? 'Conferindo…' : r ? 'Usar esta' : 'Continuar'}</button>}>
      {!r ? <div className="col" style={{ gap: 14 }}>
        <p className="text2">Com a conta ligada, eu coloco o anúncio no ar daqui mesmo. Quem cobra é a Meta, no cartão dessa conta{revenda ? ' (o seu)' : ''}.</p>
        <ol className="pr-guia">
          <li><span>1</span><div>Abra os <a href="https://business.facebook.com/settings/system-users" target="_blank" rel="noreferrer">Usuários do sistema da Meta <ExternalLink size={13} /></a>.</div></li>
          <li><span>2</span><div>Dê a ele a <b>conta de anúncios</b> e a <b>Página</b>{revenda ? ' de cada cliente' : ''}.</div></li>
          <li><span>3</span><div>Toque em <b>Gerar token</b> e marque <b>ads_management</b>, <b>pages_manage_ads</b>, <b>pages_read_engagement</b> e <b>pages_show_list</b>.</div></li>
        </ol>
        <Field label="Cole o token aqui"><input className="input grande" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="EAA…" /></Field>
      </div> : <div className="col" style={{ gap: 16 }}>{lista('Qual conta de anúncios?', r.contas, conta, setConta)}{!revenda && lista('Qual é a sua Página?', r.paginas, pagina, setPagina)}{!revenda && !r.paginas.length && <p>Nenhuma Página encontrada nesta chave.</p>}</div>}
      {erro && <p className="fe-erro" role="alert">{erro}</p>}
    </Modal>
  );
}
