// Meu site: a Jesse cria um site de verdade, a pessoa pede mudanças falando, coloca no ar e, se quiser, compra o endereço próprio.
import { AoVoltar } from '../../components/voltar';
import { Ic } from '../../components/Ic';
import { copiarTexto } from '../../lib/copiar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Copy, Search, ExternalLink, ImagePlus, Plus, Share2, Sparkles, Undo2, X } from 'lucide-react';
import { HeroiFerramenta } from '../../components/Ferramentas';
import { Espera } from '../../components/Espera';
import { MicButton } from '../../components/Voice';
import { LogoDaEmpresa } from '../../components/LogoDaEmpresa';
import { Field, Modal, Switch, toast } from '../../components/ui';
import { aiReady } from '../../lib/ai';
import { coresDe, MIN_FOTOS, vestir, type SiteSpec } from '../../lib/site';
import { visualDe, type Cores } from '../../lib/siteVisuais';
import { TEMAS, temasPara, type Tema } from '../../lib/siteTemas';
import { cls, money } from '../../lib/util';
import { guardarFoto, novoProduto } from '../../services/catalogo';
import { acharFotos, porFotos, trazerFotoLivre, verFotoLivre, type FotoLivre, criarCapa, criarSite, dadosAgora, desfazerSite, fotosDisponiveis, guardarSite, htmlDoSite, linkDoSite, mudarSite, podeCriarFoto, site as api, siteAtual, siteNoEstilo, type SituacaoSite } from '../../services/site';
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
  return <div className="st-inteiro" role="dialog" aria-modal="true" aria-label="Prévia do site"><AoVoltar fazer={onClose} /><div className="st-barra"><b>Prévia do site</b><button type="button" className="btn soft" onClick={onClose}><X size={18} /> Fechar</button></div><iframe title="Prévia do site" sandbox="allow-same-origin" srcDoc={html} /></div>;
}

type Janela = '' | 'logo' | 'mudar' | 'visual' | 'fotos' | 'produtos' | 'endereco' | 'ver';
export function VitrinePage() {
  const v = useApp((s) => s.ferramentas.vitrine), company = useApp((s) => s.company), todos = useApp((s) => s.produtos), dizem = useApp((s) => s.ferramentas.dizem), marca = useApp((s) => s.brand), jeito = useApp((s) => s.atendimento);
  const produtos = todos.filter((p) => p.ativo !== false), spec = useMemo(() => siteAtual(), [v, company, todos, dizem, marca, jeito]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sit, setSit] = useState<SituacaoSite | null>(null), [criando, setCriando] = useState(false), [abre, setAbre] = useState<Janela>(''), [edita, setEdita] = useState<Produto | null>(null);
  const { setFerramentas } = useApp.getState();
  const ver = useCallback(async () => { try { setSit(await api.ver()); } catch { /* sem internet: segue com o que tem */ } }, []);
  useEffect(() => { void ver(); }, [ver]);
  const nome = company.tradeName || company.name, temZap = company.phone.replace(/\D/g, '').length >= 10;
  const [oque, setOque] = useState(company.segment || ''), link = linkDoSite(sit);

  const noSite = spec ? new Set([spec.capa, ...spec.fotos.chaves].filter(Boolean)).size : 0;
  const criar = async (estilo: string) => {
    setCriando(true); window.scrollTo(0, 0);
    const t0 = Date.now();
    try { const r = await criarSite(estilo); await new Promise((ok) => setTimeout(ok, Math.max(0, 2500 - (Date.now() - t0)))); guardarSite(r.site); if (r.aviso) toast.info(r.aviso); }
    catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } finally { setCriando(false); }
  };
  const noAr = async (on: boolean) => {
    if (on && !temZap) return toast.err('Escreva o seu WhatsApp com DDD primeiro.');
    if (on && !marca.logoKey) { toast.err('Falta a logo da empresa.'); return setAbre('logo'); }
    if (on && noSite < MIN_FOTOS) { toast.err(`O site precisa de ${MIN_FOTOS} fotos. Agora tem ${noSite}.`); return setAbre('fotos'); }
    setFerramentas({ vitrine: { ...v, site: spec!, ligada: on } });
    if (!on) return toast.info('Site fora do ar. Só você vê.');
    toast.ok('Seu site está no ar!');
    try { setSit(await api.endereco()); } catch { /* o endereço comprido continua valendo */ }
  };
  const mandar = async () => {
    if (!link) return toast.info('Aqui é a demonstração. No seu aplicativo, o link do site aparece aqui.');
    const texto = `${nome}: veja o nosso site.`;
    if (navigator.share) { try { await navigator.share({ title: nome, text: texto, url: link }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    try { await copiarTexto(link); toast.ok('Link copiado.'); } catch { toast.err('Não consegui copiar.'); }
  };

  if (criando) return <div className="page fe"><HeroiFerramenta id="vitrine" titulo="Criando o seu site" texto="Escolho o visual, as cores e escrevo os textos." /><div className="fe-cartao"><Espera id={aiReady() ? 'site-ia' : 'site'} segundos={aiReady() ? 40 : 3} texto="Desenhando a página" /></div></div>;
  if (!spec) return <Comecar oque={oque} setOque={setOque} onCriar={(e) => void criar(e)} />;
  const ligada = !!v?.ligada, d = sit?.dominio, m = sit?.mes;
  return (
    <div className="page fe">
      <button type="button" className="st-previa" onClick={() => setAbre('ver')}><Mini spec={spec} altura={500} rotulo="Seu site" /><em><ExternalLink size={16} /> Ver inteiro</em></button>
      {ligada && m && <div className="st-numeros"><span><b>{m.visitas}</b><small>{m.visitas === 1 ? 'pessoa visitou' : 'pessoas visitaram'}</small></span><span><b>{m.toques}</b><small>{m.toques === 1 ? 'chamou no WhatsApp' : 'chamaram no WhatsApp'}</small></span><small className="mes">neste mês{api.exemplo() ? ' (exemplo)' : ''}</small></div>}
      <div className="fe-lista">
        <Linha emoji="🗣️" t="Pedir uma mudança" s="Fale ou escreva o que quer diferente" on={() => setAbre('mudar')} />
        <Linha emoji="🎨" t="Estilo e cores" s={`Agora: ${spec.tema ?? visualDe(spec.visual).nome}`} on={() => setAbre('visual')} />
        <Linha emoji="🏷️" t="Logo" s={marca.logoKey ? 'Trocar a logo' : 'Falta colocar a sua logo'} on={() => setAbre('logo')} />
        <Linha emoji="📷" t="Fotos" s={noSite < MIN_FOTOS ? `Tem ${noSite}. O site precisa de ${MIN_FOTOS}` : `${noSite} no site. Trocar ou colocar mais`} on={() => setAbre('fotos')} />
        <Linha emoji="🏷️" t="Produtos e preços" s={produtos.length ? `${produtos.length} no site` : 'Coloque o primeiro'} on={() => setAbre('produtos')} />
        {sit?.revenda && <Linha emoji="🌐" t="Endereço próprio" s={falaDominio(d, sit.preco)} on={() => setAbre('endereco')} />}
      </div>
      {!!v?.antes?.length && <button type="button" className="pr-link centro" onClick={() => { desfazerSite(); toast.ok('Voltei como estava antes.'); }}><Undo2 size={16} /> Desfazer a última mudança</button>}
      {ligada && <div className="fe-extra"><span aria-hidden><Ic e="🟢" /></span><span className="grow"><b>Site no ar</b><small className="st-link">{link ? link.replace(/^https?:\/\//, '') : 'o link aparece no seu aplicativo'}</small></span><Switch on onChange={(on) => void noAr(on)} label="Site no ar" /></div>}
      <div className="pr-pe fixo">{ligada ? <button className="btn primary verde grande" onClick={() => void mandar()}>{typeof navigator.share === 'function' ? <Share2 size={19} /> : <Copy size={19} />} Enviar meu site</button> : <button className="btn primary verde grande" onClick={() => void noAr(true)}>Colocar no ar</button>}</div>

      {abre === 'ver' && <Inteiro spec={spec} onClose={() => setAbre('')} />}
      {abre === 'mudar' && <Mudar onClose={() => setAbre('')} />}
      {abre === 'visual' && <Visuais spec={spec} onClose={() => setAbre('')} />}
      {abre === 'logo' && <Modal open onClose={() => setAbre('')} title="A logo da empresa" footer={<button className="btn primary verde grande" onClick={() => setAbre('')}>Pronto</button>}><LogoDaEmpresa nome={nome} ramo={company.segment || ''} nota="Ela aparece no site, nas artes da Jesse e nos e-mails." /></Modal>}
      {abre === 'fotos' && <Fotos spec={spec} onClose={() => setAbre('')} />}
      {abre === 'endereco' && sit && <EnderecoProprio sit={sit} nome={nome} noAr={ligada} onSit={setSit} onClose={() => setAbre('')} />}
      {abre === 'produtos' && <Modal open onClose={() => setAbre('')} title="Produtos e preços" footer={<button className="btn primary verde grande" onClick={() => setAbre('')}>Pronto</button>}>
        <div className="col" style={{ gap: 14 }}>
          {produtos.length > 0 && <div className="fe-lista">{produtos.slice(0, 60).map((p) => <button type="button" key={p.id} className="fe-linha" onClick={() => setEdita(p)}>{p.fotos[0] ? <Foto k={p.fotos[0].key} alt="" className="fe-mini" /> : <span className="fe-mini" aria-hidden><Ic e="📦" /></span>}<span className="grow"><b>{p.nome}</b><small>{p.preco ? money(p.preco) : 'preço a combinar'}</small></span><ChevronRight size={18} /></button>)}</div>}
          <button type="button" className="btn soft grande" onClick={() => setEdita(novoProduto())}><Plus size={18} /> {produtos.length ? 'Colocar outro' : 'Colocar o primeiro'}</button>
        </div>
      </Modal>}
      {edita && <EditarProduto inicial={edita} onClose={() => setEdita(null)} />}
    </div>
  );
}
const PASSOS = ['Sua empresa', 'Sua logo', 'Fotos', 'Estilo'];
/** quatro perguntas, uma por vez. Só a logo é obrigatória; foto que falta a Jesse escolhe */
function Comecar({ oque, setOque, onCriar }: { oque: string; setOque: (x: string) => void; onCriar: (estilo: string) => void }) {
  const company = useApp((s) => s.company), logo = useApp((s) => s.brand.logoKey), prod = useApp((s) => s.produtos), { setCompany } = useApp.getState(), nome = company.tradeName || company.name, temZap = company.phone.replace(/\D/g, '').length >= 10;
  const [p, setP] = useState(nome && company.segment && temZap ? (logo ? 2 : 1) : 0), [estilo, setEstilo] = useState(''), [tema, setTema] = useState(''), nFotos = useMemo(() => fotosDisponiveis(dadosAgora()).length, [company, prod]); // eslint-disable-line react-hooks/exhaustive-deps
  const ir = (n: number) => { setP(n); window.scrollTo(0, 0); };
  const seguir = () => {
    if (p === 0) {
      if (!nome.trim()) return toast.err('Escreva o nome da empresa.');
      if (!oque.trim()) return toast.err('Escreva o que a empresa faz.');
      if (!temZap) return toast.err('Escreva o seu WhatsApp com DDD. É para lá que o site leva as pessoas.');
      if (company.segment !== oque.trim()) setCompany({ segment: oque.trim() });
    }
    if (p === 1 && !logo) return toast.err('Coloque a logo, ou toque em "Ainda não tenho logo".');
    if (p === 3) return onCriar(estilo.trim() || tema);
    ir(p + 1);
  };
  const pronto = [!!nome.trim() && !!oque.trim() && temZap, !!logo, true, !!(estilo.trim() || tema)][p];
  return (
    <div className="page fe">
      <div className="st-passos" role="progressbar" aria-valuemin={1} aria-valuemax={4} aria-valuenow={p + 1} aria-label={`Passo ${p + 1} de 4`}>{PASSOS.map((x, i) => <i key={x} className={cls(i <= p && 'sim')} />)}</div>
      {p === 0 && <HeroiFerramenta id="vitrine" titulo="Um site com a cara da sua empresa" texto="Quatro perguntas rápidas e a página fica pronta." />}
      {p > 0 && <div className="st-cabeca"><AoVoltar fazer={() => ir(p - 1)} /><button type="button" className="btn soft" aria-label="Voltar" onClick={() => ir(p - 1)}><ArrowLeft size={20} /></button><h1>{['', 'Qual é a sua logo?', 'Tem fotos suas?', 'Que estilo você quer?'][p]}</h1></div>}
      {p === 0 && <div className="fe-cartao">
        <Field label="Nome da empresa"><input className="input grande" maxLength={60} value={nome} onChange={(e) => setCompany({ tradeName: e.target.value })} /></Field>
        <Field label="O que vocês fazem?"><input className="input grande" maxLength={60} value={oque} onChange={(e) => setOque(e.target.value)} placeholder="Ex.: pizzaria, imobiliária, clínica" /></Field>
        <Field label="Seu WhatsApp"><input className="input grande" type="tel" inputMode="tel" maxLength={20} value={company.phone} onChange={(e) => setCompany({ phone: e.target.value })} placeholder="DDD + número" /></Field>
      </div>}
      {p === 1 && <div className="fe-cartao"><LogoDaEmpresa nome={nome} ramo={oque} nota="Ela vai no alto do site. As cores dela também ajudam a escolher o visual." /></div>}
      {p === 2 && <PorFotos ramo={oque} />}
      {p === 3 && <Estilo ramo={oque} estilo={estilo} setEstilo={(x) => { setEstilo(x); if (x) setTema(''); }} tema={tema} setTema={(x) => { setTema(x); setEstilo(''); }} />}
      <div className="pr-pe fixo"><button className={cls('btn primary verde grande', !pronto && p !== 3 && 'desligado-leve')} onClick={seguir}>{p === 3 ? <><Sparkles size={19} /> {pronto ? 'Criar meu site' : 'Escolher por mim'}</> : p === 2 && nFotos < MIN_FOTOS ? 'Seguir, a Jesse escolhe as fotos' : 'Seguir'}</button></div>
    </div>
  );
}
/** a pessoa fala do jeito dela, ou toca num estilo e vê a própria empresa nele */
function Estilo({ ramo, estilo, setEstilo, tema, setTema }: { ramo: string; estilo: string; setEstilo: (x: string) => void; tema: string; setTema: (x: string) => void }) {
  return <>
    <div className="fe-cartao">
      <div className="fe-fale" style={{ padding: 0 }}><MicButton size="sm" onResult={(r) => { if (r.transcript.trim()) setEstilo(r.transcript.trim()); }} label="Fale como imagina o site" /><b>Fale como você imagina</b></div>
      <textarea className="textarea" rows={2} maxLength={300} value={estilo} onChange={(e) => setEstilo(e.target.value)} placeholder="Ex.: quero um site mais italiano, com cara de cantina" aria-label="Estilo do site" />
    </div>
    <GradeDeEstilos ramo={ramo} sim={(t) => t.nome === tema} on={(t) => setTema(t.nome === tema ? '' : t.nome)} />
  </>;
}
function GradeDeEstilos({ ramo, spec, sim, on }: { ramo: string; spec?: SiteSpec; sim: (t: Tema) => boolean; on: (t: Tema) => void }) {
  const [n, setN] = useState(4), company = useApp((s) => s.company), l = useMemo(() => [...new Set([...temasPara(ramo), ...TEMAS])].filter((t) => !t.comida || temasPara(ramo).includes(t) || /restaur|bar|comida|lanch|buffet|hotel|pousad|mercad/i.test(ramo)), [ramo]);
  const base = useMemo(() => spec ?? siteNoEstilo(dadosAgora(), '').site, [spec, company.fotos]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>
    <div className="st-visuais">{l.slice(0, n).map((t) => <button type="button" key={t.id} aria-pressed={sim(t)} className={cls(sim(t) && 'sim')} onClick={() => on(t)}><MiniEstilo base={base} t={t} /><b>{t.nome}</b><small>{t.jeito}</small></button>)}</div>
    {n < l.length && <button type="button" className="btn soft grande" onClick={() => setN(n + 6)}>Ver mais estilos</button>}
  </>;
}
function MiniEstilo({ base, t }: { base: SiteSpec; t: Tema }) {
  const s = useMemo(() => vestir(base, t), [base, t]);
  return <Mini spec={s} abertura altura={200} rotulo={`Estilo ${t.nome}`} />;
}
const Linha = ({ emoji, t, s, on }: { emoji: string; t: string; s: string; on: () => void }) => <button type="button" className="fe-linha" onClick={on}><span className="fe-mini" aria-hidden><Ic e={emoji} /></span><span className="grow"><b>{t}</b><small>{s}</small></span><ChevronRight size={18} /></button>;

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
function PorFotos({ ramo }: { ramo: string }) {
  const c = useApp((s) => s.company), prod = useApp((s) => s.produtos), todas = useMemo(() => fotosDisponiveis(dadosAgora()), [c, prod]), [achar, setAchar] = useState(false), f = useMandarFotos((k) => porFotos(k)); // eslint-disable-line react-hooks/exhaustive-deps
  const minhas = new Set(c.fotos ?? []), vazios = Math.max(0, MIN_FOTOS - todas.length), tirar = (k: string) => useApp.getState().setCompany({ fotos: (c.fotos ?? []).filter((x) => x !== k) });
  return (
    <div className="fe-cartao">
      <div className="st-conta"><b>Fotos do site</b><small className={cls(vazios === 0 && 'ok')}>{todas.length ? `${todas.length} ${todas.length === 1 ? 'escolhida' : 'escolhidas'}` : 'nenhuma ainda'}</small></div>
      <div className="st-fotos grande">{todas.slice(0, 9).map((k) => <span key={k} className="st-uma"><Foto k={k} alt="Foto do site" />{minhas.has(k) && <button type="button" aria-label="Tirar esta foto" onClick={() => tirar(k)}><X size={16} /></button>}</span>)}{Array.from({ length: vazios }, (_, i) => <button type="button" key={i} className="st-vaga" aria-label="Colocar uma foto" disabled={f.busy} onClick={f.abrir}><ImagePlus size={24} /></button>)}</div>
      {f.campo}<button type="button" className="btn soft grande" disabled={f.busy} onClick={f.abrir}>{f.busy ? <Espera id="fotos-site" segundos={2} texto="Guardando" curto /> : <><ImagePlus size={19} /> Colocar as minhas</>}</button>
      <button type="button" className="btn soft grande" disabled={f.busy} onClick={() => setAchar(true)}><Search size={18} /> Achar fotos para mim</button>
      <small className="fe-nota">Foto sua convence mais: o lugar, quem faz e o trabalho pronto. Se não tiver, a Jesse escolhe as que combinam.</small>
      {achar && <AcharFotos ramo={ramo} faltam={vazios} onClose={() => setAchar(false)} onPronto={(k) => { porFotos(k); setAchar(false); }} />}
    </div>
  );
}
function Livre({ f, sim, on }: { f: FotoLivre; sim: boolean; on: () => void }) {
  const [u, setU] = useState(''), [ruim, setRuim] = useState(false);
  useEffect(() => { let vale = true; verFotoLivre(f.id).then((x) => vale && setU(x)).catch(() => vale && setRuim(true)); return () => { vale = false; }; }, [f.id]);
  if (ruim) return null;
  return <button type="button" aria-pressed={sim} aria-label={f.titulo || 'Foto'} className={cls(sim && 'sim')} disabled={!u} onClick={on}>{u ? <img src={u} alt="" /> : <span className="st-espera" />}{sim && <em><Check size={14} /></em>}</button>;
}
/** banco de fotos livres: a Jesse procura pelo ramo, a pessoa só escolhe */
function AcharFotos({ ramo, faltam, onClose, onPronto }: { ramo?: string; faltam: number; onClose: () => void; onPronto: (k: string[]) => void }) {
  const [l, setL] = useState<FotoLivre[] | null>(null), [sim, setSim] = useState<string[]>([]), [erro, setErro] = useState(''), [q, setQ] = useState(''), [traz, setTraz] = useState(-1), vez = useRef(0);
  const ir = useCallback(async (busca: string) => { const eu = ++vez.current; setL(null); setErro(''); setSim([]); try { const r = await acharFotos(busca, ramo); if (eu === vez.current) { setL(r); setSim(busca ? [] : r.slice(0, Math.max(faltam, 4)).map((x) => x.id)); } } catch (e) { if (eu === vez.current) { setL([]); setErro(e instanceof Error ? e.message : String(e)); } } }, [faltam, ramo]);
  useEffect(() => { void ir(''); return () => { vez.current++; }; }, [ir]);
  const usar = async () => {
    const k: string[] = []; setTraz(0);
    for (const id of sim) { try { k.push(await trazerFotoLivre(id)); } catch { /* segue com as outras */ } setTraz((n) => n + 1); }
    if (k.length < sim.length) toast.err(k.length ? `${sim.length - k.length} não abriu. Escolha outra no lugar.` : 'As fotos não abriram. Tente outras.');
    if (k.length) onPronto(k); else setTraz(-1);
  };
  return (
    <Modal open onClose={traz >= 0 ? () => undefined : onClose} title="Fotos para o seu site" footer={traz >= 0 ? <Espera id="foto-livre" segundos={sim.length * 3} texto="Trazendo as fotos" progresso={traz / sim.length * 100} /> : <button className="btn primary verde grande" disabled={!sim.length} onClick={() => void usar()}>{sim.length ? `Usar ${sim.length === 1 ? 'esta foto' : `estas ${sim.length}`}` : faltam ? `Escolha ${faltam} ou mais` : 'Escolha as fotos'}</button>}>
      <div className="col" style={{ gap: 14 }}>
        <form className="st-busca" onSubmit={(e) => { e.preventDefault(); if (q.trim().length > 1) void ir(q.trim()); }}><input className="input" value={q} maxLength={40} disabled={traz >= 0} onChange={(e) => setQ(e.target.value)} placeholder="Ex.: pizza, barbearia" aria-label="O que a foto mostra" /><button className="btn soft" aria-label="Procurar" disabled={q.trim().length < 2 || traz >= 0}><Search size={18} /></button></form>
        {!l ? <Espera id="achar-fotos" segundos={4} texto="Procurando fotos do seu ramo" /> : l.length ? <div className="st-fotos grande">{l.map((f) => <Livre key={f.id} f={f} sim={sim.includes(f.id)} on={() => setSim((s) => (s.includes(f.id) ? s.filter((x) => x !== f.id) : s.length < 9 ? [...s, f.id] : s))} />)}</div> : <p className="fe-erro">{erro || 'Não achei fotos boas disso. Tente outra palavra.'}</p>}
        <p className="fe-nota">{sim.length ? 'Já marquei as que combinam. Toque para trocar. ' : ''}Uso livre, sem custo. São de banco de imagem: não diga que é o seu lugar ou a sua equipe.</p>
      </div>
    </Modal>
  );
}

const IDEIAS = ['Quero mais italiano', 'Mude o título para "…"', 'Quero as cores em azul', 'Suba os preços para o começo', 'Tire as dúvidas'];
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
  const [s, setS] = useState(spec), v = visualDe(s.visual), ramo = useApp((x) => x.company.segment) || '', logo = useApp((x) => x.brand.corLogo), mesma = (a: Cores, b: Cores) => a.marca === b.marca && a.papel === b.papel, t = TEMAS.find((x) => x.nome === s.tema);
  const op = [...(t?.cores ?? v.paletas), ...(logo ? [coresDe(logo, (t?.cores ?? v.paletas)[0])] : []), ...CORES.map((c) => coresDe(c, (t?.cores ?? v.paletas)[0]))].filter((c, i, l) => l.findIndex((x) => x.marca === c.marca) === i);
  return (
    <Modal open onClose={onClose} title="Estilo e cores" footer={<button className="btn primary verde grande" onClick={() => { if (s !== spec) guardarSite(s); onClose(); }}>{s === spec ? 'Manter assim' : 'Usar este'}</button>}>
      <div className="col" style={{ gap: 16 }}>
        <div className="st-cores" role="group" aria-label="Cores">{op.map((c) => <button type="button" key={c.marca + c.papel} aria-label={`Cor ${c.marca}`} aria-pressed={mesma(c, s.cores)} className={cls(mesma(c, s.cores) && 'sim')} style={{ background: `linear-gradient(135deg,${c.marca} 58%,${c.apoio} 58%)` }} onClick={() => setS({ ...s, cores: c })} />)}</div>
        {s !== spec && <Mini spec={s} altura={300} rotulo="Como fica" />}
        <GradeDeEstilos ramo={ramo} spec={spec} sim={(x) => x.nome === s.tema} on={(x) => setS(x.nome === spec.tema ? spec : vestir(spec, x))} />
      </div>
    </Modal>
  );
}

function Fotos({ spec, onClose }: { spec: SiteSpec; onClose: () => void }) {
  const [s, setS] = useState(spec), [cria, setCria] = useState(false), [achar, setAchar] = useState(false);
  const todas = [...new Set([...fotosDisponiveis(dadosAgora(), s), ...s.fotos.chaves])];
  const entrou = (k: string[]) => { porFotos(k); setS((x) => ({ ...x, capa: x.capa ?? k[0], fotos: { ...x.fotos, chaves: [...x.fotos.chaves, ...k.filter((y) => x.capa || y !== k[0])].slice(0, 9) } })); }, f = useMandarFotos(entrou), n = new Set([s.capa, ...s.fotos.chaves].filter(Boolean)).size;
  const tocar = (k: string) => setS((x) => (x.capa === k ? { ...x, capa: undefined } : { ...x, capa: k, fotos: { ...x.fotos, chaves: [...(x.capa ? [x.capa] : []), ...x.fotos.chaves.filter((y) => y !== k)].slice(0, 9) } }));
  const muse = async () => { setCria(true); try { const k = await criarCapa(); setS((x) => ({ ...x, capa: k, fotos: { ...x.fotos, chaves: x.capa ? [x.capa, ...x.fotos.chaves] : x.fotos.chaves } })); } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } finally { setCria(false); } };
  return (
    <Modal open onClose={cria ? () => undefined : onClose} title="Fotos do site" footer={cria ? <Espera id="capa-muse" segundos={30} texto="Criando a foto" /> : <button className="btn primary verde grande" onClick={() => { if (s !== spec) guardarSite(s); onClose(); }}>Pronto</button>}>
      <div className="col" style={{ gap: 14 }}>
        {todas.length > 0 && <><p className="fe-nota">Toque na foto que abre o site.{n < MIN_FOTOS ? ` Faltam ${MIN_FOTOS - n} para poder colocar no ar.` : ''}</p><div className="st-fotos grande">{todas.map((k) => <button type="button" key={k} aria-pressed={s.capa === k} className={cls(s.capa === k && 'sim')} onClick={() => tocar(k)}><Foto k={k} alt="Foto do site" />{s.capa === k && <em>Abertura</em>}</button>)}</div></>}
        {f.campo}<button type="button" className="btn soft grande" disabled={f.busy || cria} onClick={f.abrir}>{f.busy ? <Espera id="fotos-site" segundos={2} texto="Guardando" curto /> : <><ImagePlus size={19} /> Colocar fotos do celular</>}</button>
        <button type="button" className="btn soft grande" disabled={f.busy || cria} onClick={() => setAchar(true)}><Search size={18} /> Achar fotos para mim</button>
        {achar && <AcharFotos faltam={Math.max(0, MIN_FOTOS - n)} onClose={() => setAchar(false)} onPronto={(k) => { entrou(k); setAchar(false); }} />}
        {podeCriarFoto() && <button type="button" className="btn soft grande" disabled={f.busy || cria} onClick={() => void muse()}><Sparkles size={19} /> Criar uma foto de abertura</button>}
      </div>
    </Modal>
  );
}
