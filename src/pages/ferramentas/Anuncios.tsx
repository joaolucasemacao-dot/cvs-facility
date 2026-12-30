// Anúncios: escolhe o que vender, onde e quanto. O app monta a arte, o texto e coloca no ar com um teto de gasto.
import { useState } from 'react';
import { Pause, Play, Plus } from 'lucide-react';
import { Fita, LevarCarrossel, LigarAnuncios } from '../../components/Carrossel';
import { Espera } from '../../components/Espera';
import { HeroiFerramenta } from '../../components/Ferramentas';
import { soltarConfete } from '../../components/Confete';
import { Field, Modal, toast } from '../../components/ui';
import { aiReady } from '../../lib/ai';
import { DIAS_OPCOES, erroDaVerba, lerCidade, VALORES } from '../../lib/anuncios';
import { getBlob } from '../../lib/blobs';
import { cls, money, parseMoneyInput } from '../../lib/util';
import { geradorPronto, paletaOk } from '../../jesse/estudio';
import { anunciar, dadosDaEmpresa, ligarConta, mudarAnuncio, useAnuncios, type Anuncio } from '../../services/anuncios';
import { fazerCarrossel, type Pronto } from '../../services/carrossel';
import { useApp } from '../../store/store';

export const LinhaAnuncio = ({ a, onMudou }: { a: Anuncio; onMudou: () => void }) => {
  const [busy, setBusy] = useState(false);
  const mudar = async () => { setBusy(true); try { await mudarAnuncio(a.id, a.estado === 'ativo' ? 'pausar' : 'ligar'); toast.ok(a.estado === 'ativo' ? 'Anúncio pausado. Não gasta mais.' : 'Anúncio de volta no ar.'); onMudou(); } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };
  return <div className="fe-linha"><span className="grow"><b>{a.nome}</b><small><em className={a.estado === 'ativo' ? 'good' : a.estado === 'pausado' ? 'warn' : ''}>{a.estado === 'ativo' ? 'No ar' : a.estado === 'pausado' ? 'Pausado' : 'Acabou'}</em>{money(a.gasto)} de {money(a.total)}{a.conversas ? ` · ${a.conversas} ${a.conversas === 1 ? 'conversa' : 'conversas'}` : ''}</small></span>{a.estado !== 'acabou' && <button className="btn soft" disabled={busy} aria-label={a.estado === 'ativo' ? `Pausar ${a.nome}` : `Ligar ${a.nome}`} onClick={() => void mudar()}>{a.estado === 'ativo' ? <Pause size={18} /> : <Play size={18} />}</button>}</div>;
};

/** quanto por dia, por quantos dias, e o total bem claro */
export function EscolherVerba({ v, set, vezes = 1 }: { v: { porDia: number; dias: number }; set: (v: { porDia: number; dias: number }) => void; vezes?: number }) {
  const [outro, setOutro] = useState(!VALORES.includes(v.porDia)), erro = erroDaVerba(v);
  return (<>
    <div className="field"><span>Quanto por dia?</span><div className="fe-chips">{VALORES.map((x) => <button type="button" key={x} aria-pressed={!outro && v.porDia === x} className={cls(!outro && v.porDia === x && 'sim')} onClick={() => { setOutro(false); set({ ...v, porDia: x }); }}>R$ {x}</button>)}<button type="button" aria-pressed={outro} className={cls(outro && 'sim')} onClick={() => setOutro(true)}>Outro</button></div>
      {outro && <input className="input grande mt12" inputMode="decimal" aria-label="Valor por dia" placeholder="Ex.: 25" defaultValue={VALORES.includes(v.porDia) ? '' : v.porDia} onChange={(e) => set({ ...v, porDia: parseMoneyInput(e.target.value) || 0 })} />}</div>
    <div className="field"><span>Por quantos dias?</span><div className="fe-chips">{DIAS_OPCOES.map((x) => <button type="button" key={x} aria-pressed={v.dias === x} className={cls(v.dias === x && 'sim')} onClick={() => set({ ...v, dias: x })}>{x}</button>)}</div></div>
    <p className={cls('fe-total', erro && 'ruim')}>{erro ?? <><b>{money(v.porDia * v.dias * vezes)}</b><small>{vezes > 1 ? `é o máximo, somando ${vezes} empresas` : 'é o máximo que pode gastar'}</small></>}</p>
  </>);
}

export function AnunciosPage() {
  const an = useAnuncios();
  const [novo, setNovo] = useState(false), [conta, setConta] = useState(false);
  const ativos = an.lista.filter((a) => a.estado === 'ativo');
  const gasto = ativos.reduce((s, a) => s + a.gasto, 0), conv = ativos.reduce((s, a) => s + a.conversas, 0);
  const desligar = async () => { try { await ligarConta({ token: '' }); await an.ver(); toast.info('Conta desligada. Os anúncios que já estão no ar continuam: pause antes, se quiser.'); setConta(false); } catch (e) { toast.err(String(e)); } };
  return (
    <div className="page fe">
      <HeroiFerramenta id="anuncios" titulo={conv ? `${conv} ${conv === 1 ? 'pessoa chamou' : 'pessoas chamaram'} você` : ativos.length ? 'Seu anúncio está no ar' : 'Apareça para quem está perto'} texto={ativos.length ? `Gastou ${money(gasto)} até agora.` : 'Eu faço a arte e o texto. A pessoa toca e cai no seu WhatsApp.'} />
      {an.lista.length > 0 && <div className="fe-lista">{an.lista.slice(0, 30).map((a) => <LinhaAnuncio key={a.id} a={a} onMudou={() => void an.ver()} />)}</div>}
      {an.servidor && <button type="button" className="fe-extra" onClick={() => setConta(true)}><span aria-hidden>{an.ligado ? '✅' : '🚀'}</span><span className="grow"><b>{an.ligado ? 'Conta de anúncios ligada' : 'Colocar no ar daqui mesmo'}</b><small>{an.ligado ? an.pagina || an.conta : 'Ligue a sua conta da Meta (só uma vez)'}</small></span></button>}
      <div className="pr-pe fixo"><button className="btn primary verde grande" onClick={() => setNovo(true)}><Plus size={20} /> Criar anúncio</button></div>
      {novo && <Criar ligado={an.ligado} onClose={() => { setNovo(false); void an.ver(); }} onLigar={() => { setNovo(false); setConta(true); }} />}
      {conta && (an.ligado ? <Modal open onClose={() => setConta(false)} title="Conta de anúncios" footer={<button className="btn ghost grande" onClick={() => void desligar()}>Desligar</button>}><p className="fe-grande">Ligada em {an.conta}.</p></Modal> : <LigarAnuncios onClose={() => setConta(false)} onPronto={() => { setConta(false); void an.ver(); }} />)}
    </div>
  );
}

function Criar({ ligado, onClose, onLigar }: { ligado: boolean; onClose: () => void; onLigar: () => void }) {
  const company = useApp((s) => s.company), produtos = useApp((s) => s.produtos).filter((p) => p.ativo !== false).slice(0, 6), brand = useApp((s) => s.brand);
  const [oq, setOq] = useState(produtos[0]?.nome ?? ''), [livre, setLivre] = useState(!produtos.length), [cidade, setCidade] = useState([company.city, company.uf].filter(Boolean).join(', '));
  const [v, setV] = useState({ porDia: 10, dias: 7 }), [p, setP] = useState<Pronto | null>(null), [texto, setTexto] = useState(''), [busy, setBusy] = useState<'' | 'arte' | 'ar'>('');
  const foto = aiReady() || geradorPronto() ? 25 : 4;
  const criar = async () => {
    setBusy('arte');
    try {
      const prod = produtos.find((x) => x.nome === oq), fotos = (await Promise.all((prod?.fotos ?? []).slice(0, 2).map((f) => getBlob(f.key)))).filter((b): b is Blob => !!b);
      const r = await fazerCarrossel({ ...dadosDaEmpresa(oq.trim() || undefined), cidade: lerCidade(cidade).cidade }, { formato: 'feed11', cores: paletaOk(brand.cores) ? brand.cores : null, handle: brand.handle, logo: brand.logoKey ? await getBlob(brand.logoKey) ?? null : null, fotos, capaIA: !fotos.length });
      setP(r); setTexto(r.legenda);
    } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } finally { setBusy(''); }
  };
  const noAr = async () => {
    setBusy('ar');
    try { await anunciar(p!, { ...v, ...lerCidade(cidade, company.uf), nome: oq.trim() || 'Anúncio', texto }); soltarConfete(70); toast.ok('Anúncio enviado! A Meta confere antes de mostrar.'); onClose(); }
    catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } finally { setBusy(''); }
  };
  if (busy === 'arte') return <Modal open onClose={() => undefined} title="Criando o anúncio"><Espera id="anuncio-arte" segundos={foto} texto="Fazendo as artes e o texto" /></Modal>;
  if (!p) return (
    <Modal open onClose={onClose} title="Novo anúncio" footer={<button className="btn primary verde grande" disabled={!oq.trim() || !cidade.trim() || !!erroDaVerba(v)} onClick={() => void criar()}>Ver como fica</button>}>
      <div className="col" style={{ gap: 18 }}>
        <div className="field"><span>O que você quer vender?</span>
          {produtos.length > 0 && <div className="fe-chips">{produtos.map((x) => <button type="button" key={x.id} aria-pressed={!livre && oq === x.nome} className={cls(!livre && oq === x.nome && 'sim')} onClick={() => { setLivre(false); setOq(x.nome); }}>{x.nome}</button>)}<button type="button" aria-pressed={livre} className={cls(livre && 'sim')} onClick={() => { setLivre(true); setOq(''); }}>Outro</button></div>}
          {livre && <input className="input grande" value={oq} maxLength={44} onChange={(e) => setOq(e.target.value)} placeholder="Ex.: Limpeza de pele" />}</div>
        <Field label="Mostrar em qual cidade?"><input className="input grande" value={cidade} maxLength={60} onChange={(e) => setCidade(e.target.value)} placeholder="Ex.: Santos, SP" /></Field>
        <EscolherVerba v={v} set={setV} />
      </div>
    </Modal>
  );
  return (
    <Modal open onClose={busy ? () => undefined : onClose} title="Ficou assim" footer={busy === 'ar' ? <Espera id="anuncio-ar" segundos={20} texto="Mandando para a Meta" /> : ligado ? <button className="btn primary verde grande" disabled={!texto.trim()} onClick={() => void noAr()}>Anunciar por até {money(v.porDia * v.dias)}</button> : <LevarCarrossel p={{ ...p, legenda: texto }} nome={oq} />}>
      <div className="col" style={{ gap: 16 }}>
        <Fita p={p} />
        <Field label="Texto do anúncio"><textarea className="textarea" rows={7} maxLength={900} value={texto} onChange={(e) => setTexto(e.target.value)} /></Field>
        {ligado ? <p className="fe-nota">Quem cobra é a Meta, no cartão da sua conta. Ela para sozinha em {money(v.porDia * v.dias)} ou em {v.dias} dias. Você pausa quando quiser.</p> : <>
          <ol className="pr-guia"><li><span>1</span><div>Toque em <b>Postar</b> e escolha o Instagram.</div></li><li><span>2</span><div>Na publicação, toque em <b>Turbinar</b>.</div></li><li><span>3</span><div>Escolha <b>WhatsApp</b>, {cidade}, {money(v.porDia)} por dia e {v.dias} dias.</div></li></ol>
          <button type="button" className="pr-link" onClick={onLigar}>Prefiro ligar minha conta e anunciar daqui</button></>}
      </div>
    </Modal>
  );
}
