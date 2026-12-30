// Meu site: a Jesse cria um site de verdade, a pessoa pede mudanças falando, coloca no ar e, se quiser, compra o endereço próprio.
import { copiarTexto } from '../../lib/copiar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Copy, ExternalLink, ImagePlus, Plus, Share2, Sparkles, Undo2, X } from 'lucide-react';
import { HeroiFerramenta } from '../../components/Ferramentas';
import { Espera } from '../../components/Espera';
import { MicButton } from '../../components/Voice';
import { soltarConfete } from '../../components/Confete';
import { Field, Modal, Switch, toast } from '../../components/ui';
import { aiReady } from '../../lib/ai';
import { coresDe, type SiteSpec } from '../../lib/site';
import { VISUAIS, visualDe, type Cores } from '../../lib/siteVisuais';
import { cls, money } from '../../lib/util';
import { guardarFoto, novoProduto } from '../../services/catalogo';
import { criarCapa, criarSite, dadosAgora, desfazerSite, fotosDisponiveis, guardarSite, htmlDoSite, linkDoSite, mudarSite, podeCriarFoto, site as api, siteAtual, type SituacaoSite } from '../../services/site';
import { EditarProduto, Foto } from '../agents/JoeCatalogo';
import { useApp } from '../../store/store';
import type { Produto } from '../../store/types';
import { EnderecoProprio, falaDominio } from './EnderecoProprio';

const LARGURA = 390;
/** a página de verdade em miniatura, do tamanho que couber */
function Mini({ spec, abertura, altura, rotulo }: { spec: SiteSpec; abertura?: boolean; altura: number; rotulo: string }) {
  const caixa = useRef<HTMLSpanElement>(null), [html, setHtml] = useState(''), [w, setW] = useState(0);
  useEffect(() => { let vale = true; void htmlDoSite(spec, abertura, true).then((h) => { if (vale) setHtml(h); }); return () => { vale = false; }; }, [spec, abertura]);
  useEffect(() => { const o = new ResizeObserver(([e]) => setW(e.contentRect.width)); if (caixa.current) o.observe(caixa.current); return () => o.disconnect(); }, []);
  const k = w / LARGURA || 0.1;
  return <span ref={caixa} className="st-mini" style={{ height: altura }}>{html && w > 0 && <iframe title={rotulo} aria-hidden tabIndex={-1} sandbox="allow-same-origin" srcDoc={html} style={{ width: LARGURA, height: altura / k, transform: `scale(${k})` }} />}</span>;
}
function Inteiro({ spec, onClose }: { spec: SiteSpec; onClose: () => void }) {
  const [html, setHtml] = useState('');
  useEffect(() => { void htmlDoSite(spec).then(setHtml); }, [spec]);
  return <div className="st-inteiro" role="dialog" aria-modal="true" aria-label="Prévia do site"><div className="st-barra"><b>Prévia do site</b><button type="button" className="btn soft" onClick={onClose}><X size={18} /> Fechar</button></div><iframe title="Prévia do site" sandbox="allow-same-origin" srcDoc={html} /></div>;
}

type Janela = '' | 'mudar' | 'visual' | 'fotos' | 'produtos' | 'endereco' | 'ver';
export function VitrinePage() {
  const v = useApp((s) => s.ferramentas.vitrine), company = useApp((s) => s.company), todos = useApp((s) => s.produtos), dizem = useApp((s) => s.ferramentas.dizem), marca = useApp((s) => s.brand), jeito = useApp((s) => s.atendimento);
  const produtos = todos.filter((p) => p.ativo !== false), spec = useMemo(() => siteAtual(), [v, company, todos, dizem, marca, jeito]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sit, setSit] = useState<SituacaoSite | null>(null), [criando, setCriando] = useState(false), [abre, setAbre] = useState<Janela>(''), [edita, setEdita] = useState<Produto | null>(null);
  const { setFerramentas, setCompany } = useApp.getState();
  const ver = useCallback(async () => { try { setSit(await api.ver()); } catch { /* sem internet: segue com o que tem */ } }, []);
  useEffect(() => { void ver(); }, [ver]);
  const nome = company.tradeName || company.name, temZap = company.phone.replace(/\D/g, '').length >= 10;
  const [oque, setOque] = useState(company.segment || ''), link = linkDoSite(sit);

  const criar = async () => {
    if (!(company.tradeName || company.name)) return toast.err('Escreva o nome da empresa.');
    if (!temZap) return toast.err('Escreva o seu WhatsApp com DDD. É para lá que o site leva as pessoas.');
    if (!company.segment && oque.trim()) setCompany({ segment: oque.trim() });
    setCriando(true); window.scrollTo(0, 0);
    const t0 = Date.now();
    try { const r = await criarSite(); await new Promise((ok) => setTimeout(ok, Math.max(0, 2500 - (Date.now() - t0)))); guardarSite(r.site); soltarConfete(60); }
    catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } finally { setCriando(false); }
  };
  const noAr = async (on: boolean) => {
    if (on && !temZap) return toast.err('Escreva o seu WhatsApp com DDD primeiro.');
    setFerramentas({ vitrine: { ...v, site: spec!, ligada: on } });
    if (!on) return toast.info('Site fora do ar. Só você vê.');
    soltarConfete(80); toast.ok('Seu site está no ar!');
    try { setSit(await api.endereco()); } catch { /* o endereço comprido continua valendo */ }
  };
  const mandar = async () => {
    if (!link) return toast.info('Aqui é a demonstração. No seu aplicativo, o link do site aparece aqui.');
    const texto = `${nome}: veja o nosso site.`;
    if (navigator.share) { try { await navigator.share({ title: nome, text: texto, url: link }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    try { await copiarTexto(link); toast.ok('Link copiado.'); } catch { toast.err('Não consegui copiar.'); }
  };

  if (criando) return <div className="page fe"><HeroiFerramenta id="vitrine" titulo="Criando o seu site" texto="Escolho o visual, as cores e escrevo os textos." /><div className="fe-cartao"><Espera id={aiReady() ? 'site-ia' : 'site'} segundos={aiReady() ? 40 : 3} texto="Desenhando a página" /></div></div>;
  if (!spec) return (
    <div className="page fe">
      <HeroiFerramenta id="vitrine" titulo="Um site bonito, pronto em 1 minuto" texto="Eu crio com o que você já me contou. Depois você muda o que quiser." />
      <div className="fe-cartao">
        <Field label="Nome da empresa"><input className="input grande" maxLength={60} value={company.tradeName || company.name} onChange={(e) => setCompany({ tradeName: e.target.value })} /></Field>
        {!company.segment && <Field label="O que vocês fazem?"><input className="input grande" maxLength={60} value={oque} onChange={(e) => setOque(e.target.value)} placeholder="Ex.: pizzaria, salão, advocacia" /></Field>}
        <Field label="Seu WhatsApp"><input className="input grande" type="tel" inputMode="tel" maxLength={20} value={company.phone} onChange={(e) => setCompany({ phone: e.target.value })} placeholder="DDD + número" /></Field>
      </div>
      <PorFotos />
      <div className="pr-pe fixo"><button className="btn primary verde grande" onClick={() => void criar()}><Sparkles size={19} /> Criar meu site</button></div>
    </div>
  );
  const ligada = !!v?.ligada, d = sit?.dominio, m = sit?.mes;
  return (
    <div className="page fe">
      <button type="button" className="st-previa" onClick={() => setAbre('ver')}><Mini spec={spec} altura={400} rotulo="Seu site" /><em><ExternalLink size={16} /> Ver inteiro</em></button>
      {ligada && m && <div className="st-numeros"><span><b>{m.visitas}</b><small>{m.visitas === 1 ? 'pessoa visitou' : 'pessoas visitaram'}</small></span><span><b>{m.toques}</b><small>{m.toques === 1 ? 'chamou no WhatsApp' : 'chamaram no WhatsApp'}</small></span><small className="mes">neste mês{api.exemplo() ? ' (exemplo)' : ''}</small></div>}
      <div className="fe-lista">
        <Linha emoji="🗣️" t="Pedir uma mudança" s="Fale ou escreva o que quer diferente" on={() => setAbre('mudar')} />
        <Linha emoji="🎨" t="Visual e cores" s={`Agora: ${visualDe(spec.visual).nome}`} on={() => setAbre('visual')} />
        <Linha emoji="📷" t="Fotos" s={spec.capa ? 'Trocar ou colocar mais' : 'Com fotos suas fica bem melhor'} on={() => setAbre('fotos')} />
        <Linha emoji="🏷️" t="Produtos e preços" s={produtos.length ? `${produtos.length} no site` : 'Coloque o primeiro'} on={() => setAbre('produtos')} />
        {sit?.revenda && <Linha emoji="🌐" t="Endereço próprio" s={falaDominio(d, sit.preco)} on={() => setAbre('endereco')} />}
      </div>
      {!!v?.antes?.length && <button type="button" className="pr-link centro" onClick={() => { desfazerSite(); toast.ok('Voltei como estava antes.'); }}><Undo2 size={16} /> Desfazer a última mudança</button>}
      {ligada && <div className="fe-extra"><span aria-hidden>🟢</span><span className="grow"><b>Site no ar</b><small className="st-link">{link ? link.replace(/^https?:\/\//, '') : 'o link aparece no seu aplicativo'}</small></span><Switch on onChange={(on) => void noAr(on)} label="Site no ar" /></div>}
      <div className="pr-pe fixo">{ligada ? <button className="btn primary verde grande" onClick={() => void mandar()}>{typeof navigator.share === 'function' ? <Share2 size={19} /> : <Copy size={19} />} Enviar meu site</button> : <button className="btn primary verde grande" onClick={() => void noAr(true)}>Colocar no ar</button>}</div>

      {abre === 'ver' && <Inteiro spec={spec} onClose={() => setAbre('')} />}
      {abre === 'mudar' && <Mudar onClose={() => setAbre('')} />}
      {abre === 'visual' && <Visuais spec={spec} onClose={() => setAbre('')} />}
      {abre === 'fotos' && <Fotos spec={spec} onClose={() => setAbre('')} />}
      {abre === 'endereco' && sit && <EnderecoProprio sit={sit} nome={nome} noAr={ligada} onSit={setSit} onClose={() => setAbre('')} />}
      {abre === 'produtos' && <Modal open onClose={() => setAbre('')} title="Produtos e preços" footer={<button className="btn primary verde grande" onClick={() => setAbre('')}>Pronto</button>}>
        <div className="col" style={{ gap: 14 }}>
          {produtos.length > 0 && <div className="fe-lista">{produtos.slice(0, 60).map((p) => <button type="button" key={p.id} className="fe-linha" onClick={() => setEdita(p)}>{p.fotos[0] ? <Foto k={p.fotos[0].key} alt="" className="fe-mini" /> : <span className="fe-mini" aria-hidden>📦</span>}<span className="grow"><b>{p.nome}</b><small>{p.preco ? money(p.preco) : 'preço a combinar'}</small></span><ChevronRight size={18} /></button>)}</div>}
          <button type="button" className="btn soft grande" onClick={() => setEdita(novoProduto())}><Plus size={18} /> {produtos.length ? 'Colocar outro' : 'Colocar o primeiro'}</button>
        </div>
      </Modal>}
      {edita && <EditarProduto inicial={edita} onClose={() => setEdita(null)} />}
    </div>
  );
}
const Linha = ({ emoji, t, s, on }: { emoji: string; t: string; s: string; on: () => void }) => <button type="button" className="fe-linha" onClick={on}><span className="fe-mini" aria-hidden>{emoji}</span><span className="grow"><b>{t}</b><small>{s}</small></span><ChevronRight size={18} /></button>;

/** fotos da empresa: entram na abertura e na galeria */
function useMandarFotos(depois: (chaves: string[]) => void) {
  const arq = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false);
  const campo = <input ref={arq} type="file" accept="image/*" multiple hidden onChange={async (e) => {
    const l = [...(e.target.files ?? [])].slice(0, 6); e.target.value = ''; if (!l.length) return;
    setBusy(true);
    try { depois(await Promise.all(l.map((f) => guardarFoto(f)))); } catch (x) { toast.err(x instanceof Error ? x.message : String(x)); } finally { setBusy(false); }
  }} />;
  return { campo, busy, abrir: () => arq.current?.click() };
}
function PorFotos() {
  const fotos = useApp((s) => s.company.fotos) ?? [], f = useMandarFotos((k) => { const c = useApp.getState().company; useApp.getState().setCompany({ fotos: [...(c.fotos ?? []), ...k].slice(0, 6) }); });
  return <div className="fe-cartao centro"><b>Tem fotos do lugar ou do trabalho?</b>{fotos.length > 0 && <div className="st-fotos">{fotos.map((k) => <Foto key={k} k={k} alt="" />)}</div>}{f.campo}<button type="button" className="btn soft grande" disabled={f.busy} onClick={f.abrir}>{f.busy ? <Espera id="fotos-site" segundos={2} texto="Guardando" curto /> : <><ImagePlus size={19} /> {fotos.length ? 'Colocar mais' : 'Colocar fotos'}</>}</button>{!fotos.length && <small className="fe-nota">Se não tiver, tudo bem: o site sai bonito mesmo assim.</small>}</div>;
}

const IDEIAS = ['Mude o título para "…"', 'Quero as cores em azul', 'Suba os preços para o começo', 'Tire as dúvidas'];
function Mudar({ onClose }: { onClose: () => void }) {
  const [t, setT] = useState(''), [busy, setBusy] = useState(false);
  const pedir = async () => {
    setBusy(true);
    try { const r = await mudarSite(t.trim()); guardarSite(r.site); toast.ok(r.fiz); onClose(); } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); setBusy(false); }
  };
  return (
    <Modal open onClose={busy ? () => undefined : onClose} title="O que você quer mudar?" footer={busy ? <Espera id={aiReady() ? 'site-mudar' : 'site-mudar0'} segundos={aiReady() ? 25 : 1} texto="Mudando o site" /> : <button className="btn primary verde grande" disabled={t.trim().length < 4} onClick={() => void pedir()}>Mudar</button>}>
      <div className="col" style={{ gap: 16 }}>
        {!busy && <div className="fe-fale"><MicButton onResult={(r) => { if (r.transcript.trim()) setT((x) => [x, r.transcript.trim()].filter(Boolean).join(' ')); }} label="Toque e fale" /></div>}
        <textarea className="textarea" rows={3} maxLength={600} disabled={busy} value={t} onChange={(e) => setT(e.target.value)} placeholder="Ou escreva aqui" aria-label="O que você quer mudar" />
        {!t && <div className="fe-chips">{IDEIAS.map((x) => <button type="button" key={x} onClick={() => setT(x.replace('"…"', ''))}>{x}</button>)}</div>}
      </div>
    </Modal>
  );
}

const CORES = ['#1b5fb8', '#1c7a43', '#b3202c', '#d9560b', '#c32a6b', '#6b3fa0', '#0c6a70', '#6b3f22'];
function Visuais({ spec, onClose }: { spec: SiteSpec; onClose: () => void }) {
  const [s, setS] = useState(spec), v = visualDe(s.visual), mesma = (a: Cores, b: Cores) => a.marca === b.marca && a.papel === b.papel;
  const op = [...v.paletas, ...CORES.map((c) => coresDe(c, v.paletas[0]))].filter((c, i, l) => l.findIndex((x) => x.marca === c.marca) === i);
  return (
    <Modal open onClose={onClose} title="Visual e cores" footer={<button className="btn primary verde grande" onClick={() => { if (s !== spec) guardarSite(s); onClose(); }}>{s === spec ? 'Manter assim' : 'Usar este'}</button>}>
      <div className="col" style={{ gap: 16 }}>
        <div className="st-cores" role="group" aria-label="Cores">{op.map((c) => <button type="button" key={c.marca + c.papel} aria-label={`Cor ${c.marca}`} aria-pressed={mesma(c, s.cores)} className={cls(mesma(c, s.cores) && 'sim')} style={{ background: `linear-gradient(135deg,${c.marca} 58%,${c.apoio} 58%)` }} onClick={() => setS({ ...s, cores: c })} />)}</div>
        <div className="st-visuais">{VISUAIS.map((x) => { const eu = x.id === s.visual; return <button type="button" key={x.id} aria-pressed={eu} className={cls(eu && 'sim')} onClick={() => { if (!eu) setS({ ...s, visual: x.id, cores: x.id === spec.visual ? spec.cores : x.paletas[0] }); }}><MiniVisual spec={s} id={x.id} eu={eu} /><b>{x.nome}</b></button>; })}</div>
      </div>
    </Modal>
  );
}
function MiniVisual({ spec, id, eu }: { spec: SiteSpec; id: SiteSpec['visual']; eu: boolean }) {
  const [s] = useState<SiteSpec>(() => ({ ...spec, visual: id, cores: visualDe(id).paletas[0] }));
  return <Mini spec={eu ? spec : s} abertura altura={190} rotulo={`Visual ${visualDe(id).nome}`} />;
}

function Fotos({ spec, onClose }: { spec: SiteSpec; onClose: () => void }) {
  const [s, setS] = useState(spec), [cria, setCria] = useState(false);
  const todas = [...new Set([...fotosDisponiveis(dadosAgora(), s), ...s.fotos.chaves])];
  const f = useMandarFotos((k) => { const c = useApp.getState().company; useApp.getState().setCompany({ fotos: [...(c.fotos ?? []), ...k].slice(-9) }); setS((x) => ({ ...x, capa: x.capa ?? k[0], fotos: { ...x.fotos, chaves: [...x.fotos.chaves, ...k.filter((y) => x.capa || y !== k[0])].slice(0, 9) } })); });
  const tocar = (k: string) => setS((x) => (x.capa === k ? { ...x, capa: undefined } : { ...x, capa: k, fotos: { ...x.fotos, chaves: [...(x.capa ? [x.capa] : []), ...x.fotos.chaves.filter((y) => y !== k)].slice(0, 9) } }));
  const muse = async () => { setCria(true); try { const k = await criarCapa(); setS((x) => ({ ...x, capa: k, fotos: { ...x.fotos, chaves: x.capa ? [x.capa, ...x.fotos.chaves] : x.fotos.chaves } })); } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } finally { setCria(false); } };
  return (
    <Modal open onClose={cria ? () => undefined : onClose} title="Fotos do site" footer={cria ? <Espera id="capa-muse" segundos={30} texto="Criando a foto" /> : <button className="btn primary verde grande" onClick={() => { if (s !== spec) guardarSite(s); onClose(); }}>Pronto</button>}>
      <div className="col" style={{ gap: 14 }}>
        {todas.length > 0 && <><p className="fe-nota">Toque na foto que abre o site.</p><div className="st-fotos grande">{todas.map((k) => <button type="button" key={k} aria-pressed={s.capa === k} className={cls(s.capa === k && 'sim')} onClick={() => tocar(k)}><Foto k={k} alt="Foto do site" />{s.capa === k && <em>Abertura</em>}</button>)}</div></>}
        {f.campo}<button type="button" className="btn soft grande" disabled={f.busy || cria} onClick={f.abrir}>{f.busy ? <Espera id="fotos-site" segundos={2} texto="Guardando" curto /> : <><ImagePlus size={19} /> Colocar fotos do celular</>}</button>
        {podeCriarFoto() && <button type="button" className="btn soft grande" disabled={f.busy || cria} onClick={() => void muse()}><Sparkles size={19} /> Criar uma foto de abertura</button>}
      </div>
    </Modal>
  );
}
