// Avaliações no Google: pedir para quem comprou e responder quem avaliou.
import { Ic } from '../../components/Ic';
import { copiarTexto } from '../../lib/copiar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, ChevronRight, Copy, Download, ExternalLink, Send, Sparkles, X } from 'lucide-react';
import { HeroiFerramenta } from '../../components/Ferramentas';
import { Espera } from '../../components/Espera';
import { AGENTS, temFerramenta, temNoPlano } from '../../agents/registry';
import { Field, Modal, Switch, toast } from '../../components/ui';
import { aiReady, friendlyError } from '../../lib/ai';
import { lerLinkGoogle, linkParaAvaliar, notaDe, pedidoAvaliacao, type Avaliacao } from '../../lib/avaliacoes';
import { fazerPlaquinha } from '../../lib/plaquinha';
import { acharEmpresa, buscaNoGoogle, lerPrints, responderTexto, ultimasDoGoogle, type DoGoogle, type EmpresaNoGoogle } from '../../services/avaliacoes';
import { cls, nowISO, waLink } from '../../lib/util';
import { useApp } from '../../store/store';

export function AvaliacoesPage() {
  const { linkGoogle, lugarGoogle, pedidos = {}, joePede, avaliacoes = [] } = useApp((s) => s.ferramentas), conversas = useApp((s) => s.conversations), empresa = useApp((s) => s.company.tradeName || s.company.name);
  const [link, setLink] = useState(false), [outro, setOutro] = useState(false), [ler, setLer] = useState(false), [placa, setPlaca] = useState(false);
  const { setFerramentas } = useApp.getState();
  const pessoas = useMemo(() => conversas.filter((c) => c.stage === 'fechado' && c.channel === 'whatsapp' && c.phone), [conversas]);
  const faltam = pessoas.filter((c) => !pedidos[c.id]);
  if (!linkGoogle) return <div className="page fe"><HeroiFerramenta id="avaliacoes" titulo="Quem olha, escolhe pela nota" texto="Peço avaliação para os seus clientes e ajudo a responder." /><LinkGoogle /></div>;
  const pedi = (id: string) => setFerramentas({ pedidos: { ...useApp.getState().ferramentas.pedidos, [id]: nowISO() } });
  return (
    <div className="page fe">
      <HeroiFerramenta id="avaliacoes" titulo={faltam.length ? `${faltam.length} para pedir` : 'Peça para quem comprou'} texto={faltam.length ? 'Um toque e a mensagem já vai pronta.' : 'Quem fechar com você aparece aqui.'} />
      {faltam.length > 0 && <div className="fe-lista">{faltam.slice(0, 30).map((c) => <div key={c.id} className="fe-linha"><span className="grow"><b>{c.contactName}</b><small>{c.interest || 'cliente'}</small></span><a className="btn primary verde" href={waLink(c.phone, pedidoAvaliacao(c.contactName, empresa, linkGoogle))} target="_blank" rel="noreferrer" onClick={() => pedi(c.id)}><Send size={16} /> Pedir</a></div>)}</div>}
      {lugarGoogle && <DiretoDoGoogle lugar={lugarGoogle} />}
      <button type="button" className="fe-opcao" onClick={() => setLer(true)}><span aria-hidden><Ic e="💬" /></span><span className="grow"><b>{lugarGoogle ? 'Responder outra' : 'Responder avaliações'}</b><small>{aiReady() ? 'Mande o print e eu respondo todas' : 'Boa ou ruim, eu escrevo'}</small></span></button>
      {avaliacoes.map((a) => <Cartao key={a.id} a={a} />)}
      <button type="button" className="fe-opcao" onClick={() => setPlaca(true)}><span aria-hidden><Ic e="🪧" /></span><span className="grow"><b>Plaquinha do balcão</b><small>Com QR code, pronta para imprimir</small></span></button>
      <button type="button" className="fe-opcao" onClick={() => setOutro(true)}><span aria-hidden><Ic e="👤" /></span><span className="grow"><b>Pedir para outra pessoa</b><small>É só o nome e o WhatsApp</small></span></button>
      {temNoPlano('joe') && <div className="fe-extra"><span aria-hidden><Ic e="🤖" /></span><span className="grow"><b>{AGENTS.joe.name} pede sozinho</b><small>Depois do horário marcado, no WhatsApp</small></span><Switch on={!!joePede} onChange={(v) => setFerramentas({ joePede: v })} label="Pedir sozinho" /></div>}
      <p className="fe-nota">O Google não deixa dar desconto ou brinde em troca de avaliação. Por isso o pedido é igual para todos. <button type="button" className="pr-link" onClick={() => setLink(true)}>Trocar o link</button></p>
      <Modal open={link} onClose={() => setLink(false)} title="Seu link do Google"><LinkGoogle onPronto={() => setLink(false)} /></Modal>
      {outro && <Outra link={linkGoogle} empresa={empresa} onClose={() => setOutro(false)} />}
      {ler && <Ler onClose={() => setLer(false)} />}
      {placa && <Plaquinha link={linkGoogle} empresa={empresa} onClose={() => setPlaca(false)} />}
    </div>
  );
}

/** o agente procura a empresa no Google sozinho; a pessoa só confirma. Sem a busca ligada, cola o link. */
function LinkGoogle({ onPronto }: { onPronto?: () => void }) {
  const c = useApp.getState().company, [modo, setModo] = useState<'vendo' | 'achar' | 'colar'>('vendo'), [nome, setNome] = useState(c.tradeName || c.name), [l, setL] = useState<EmpresaNoGoogle[] | null>(null), [busy, setBusy] = useState(false);
  const procurar = async (n: string) => { setBusy(true); try { setL(await acharEmpresa(n, c.city ?? '')); } catch (e) { toast.err(friendlyError(e)); setModo('colar'); } finally { setBusy(false); } };
  useEffect(() => { let on = true; void buscaNoGoogle().then((ok) => { if (!on) return; if (!ok) return setModo('colar'); setModo('achar'); if (nome.trim()) void procurar(nome); }); return () => { on = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (modo === 'vendo') return <Espera id="google-ligado" segundos={2} texto="Abrindo" />;
  if (modo === 'colar') return <ColarLink onPronto={onPronto} />;
  if (busy) return <Espera id="google-empresa" segundos={3} texto="Procurando a sua empresa no Google" />;
  return (
    <section className="fe-cartao">
      <h2 className="fe-titulo" style={{ margin: 0 }}>{l?.length ? 'Qual é a sua?' : l ? 'Não achei com este nome' : 'Como a empresa aparece no Google?'}</h2>
      {!!l?.length && <div className="fe-lista">{l.map((x) => <button type="button" key={x.id} className="fe-linha" onClick={() => { useApp.getState().setFerramentas({ lugarGoogle: x.id, linkGoogle: linkParaAvaliar(x.id) }); toast.ok('Pronto! Já fiz o seu link.'); onPronto?.(); }}><span className="grow"><b>{x.nome}</b><small>{x.endereco}{x.avaliacoes ? ` · nota ${x.nota.toLocaleString('pt-BR')}` : ''}</small></span><ChevronRight size={18} aria-hidden /></button>)}</div>}
      <form className="col" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); void procurar(nome); }}><Field label={l?.length ? 'Não é nenhuma? Procure por outro nome' : 'Nome da empresa'}><input className="input grande" value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} /></Field><button className={cls('btn grande', l?.length ? 'soft' : 'primary verde')} disabled={nome.trim().length < 2}>Procurar</button></form>
      <button type="button" className="pr-link" onClick={() => setModo('colar')}>Prefiro colar o link</button>
    </section>
  );
}

/** as últimas avaliações, trazidas na hora, com a resposta já escrita */
function DiretoDoGoogle({ lugar }: { lugar: string }) {
  const [r, setR] = useState<{ nota: number; total: number; lista: DoGoogle[] } | null>(null), [erro, setErro] = useState('');
  const feitas = useApp((s) => s.ferramentas.respondidas) ?? [];
  useEffect(() => { let on = true; void ultimasDoGoogle(lugar).then((x) => on && setR(x)).catch((e) => on && setErro(friendlyError(e))); return () => { on = false; }; }, [lugar]);
  const feita = (m: string) => { const f = useApp.getState().ferramentas.respondidas ?? []; if (!f.includes(m)) useApp.getState().setFerramentas({ respondidas: [m, ...f].slice(0, 200) }); };
  if (erro) return <p className="fe-erro">{erro}</p>;
  if (!r) return <Espera id="google-ultimas" segundos={aiReady() ? 9 : 2} texto="Buscando as suas avaliações no Google" />;
  const l = r.lista.filter((a) => !feitas.includes(a.marca));
  return (
    <section className="col" style={{ gap: 12 }}>
      <h2 className="fe-titulo" style={{ margin: 0 }}>{l.length ? `${l.length} ${l.length === 1 ? 'resposta pronta' : 'respostas prontas'}` : 'Tudo respondido'}</h2>
      <p className="fe-nota" style={{ marginTop: -6 }}>{r.total ? `Nota ${r.nota.toLocaleString('pt-BR')} em ${r.total.toLocaleString('pt-BR')} avaliações. ` : 'Ainda sem avaliações. '}O Google me mostra até 5 por vez.</p>
      {l.map((a) => <DoGoogleCartao key={a.marca} a={a} onFeita={() => feita(a.marca)} />)}
    </section>
  );
}
function DoGoogleCartao({ a, onFeita }: { a: DoGoogle; onFeita: () => void }) {
  const [t, setT] = useState(a.resposta), [copiou, setCopiou] = useState(false);
  const responder = async () => { try { await copiarTexto(t); setCopiou(true); toast.ok('Resposta copiada. No Google, toque em Responder e cole.'); } catch { toast.err('Não consegui copiar. Segure o dedo no texto.'); } };
  return (
    <article className="fe-cartao av-carta">
      <div className="row" style={{ gap: 8 }}><span className="grow"><b>{a.nome || 'Cliente'}</b>{a.quando && <small className="muted" style={{ display: 'block' }}>{a.quando}, no Google</small>}</span>{a.nota > 0 && <span className="av-estrelas" role="img" aria-label={`${a.nota} de 5 estrelas`}>{'★'.repeat(a.nota)}<i>{'★'.repeat(5 - a.nota)}</i></span>}</div>
      {a.texto && <p>“{a.texto}”</p>}
      <textarea className="textarea" aria-label="Resposta" value={t} onChange={(e) => setT(e.target.value)} />
      <div className="fe-dois av-dois"><a className={cls('btn grande', copiou ? 'soft' : 'primary verde')} href="https://business.google.com/reviews" target="_blank" rel="noreferrer" onClick={() => void responder()}><Copy size={17} /> Copiar e abrir</a><button type="button" className={cls('btn grande', copiou ? 'primary verde' : 'ghost')} onClick={onFeita}><Check size={17} /> Já respondi</button></div>
    </article>
  );
}
function ColarLink({ onPronto }: { onPronto?: () => void }) {
  const [v, setV] = useState(useApp.getState().ferramentas.linkGoogle ?? ''), [erro, setErro] = useState('');
  const salvar = () => { const l = lerLinkGoogle(v); if (!l) return setErro('Não achei um link do Google aqui. Ele começa com g.page ou maps.app.goo.gl.'); useApp.getState().setFerramentas({ linkGoogle: l, lugarGoogle: undefined }); toast.ok('Link guardado.'); onPronto?.(); };
  return (
    <form className="fe-cartao" onSubmit={(e) => { e.preventDefault(); salvar(); }}>
      <ol className="pr-guia"><li><span>1</span><div>Abra o <a href="https://business.google.com/reviews" target="_blank" rel="noreferrer">Perfil da Empresa no Google <ExternalLink size={13} /></a>.</div></li><li><span>2</span><div>Toque em <b>Receber mais avaliações</b> e copie o link.</div></li><li><span>3</span><div>Cole aqui.</div></li></ol>
      <Field label="Link para avaliar" error={erro}><input className="input grande" inputMode="url" autoCapitalize="none" value={v} onChange={(e) => { setV(e.target.value); setErro(''); }} placeholder="https://g.page/r/…" /></Field>
      <button className="btn primary verde grande" type="submit">Guardar</button>
    </form>
  );
}

function Outra({ link, empresa, onClose }: { link: string; empresa: string; onClose: () => void }) {
  const [nome, setNome] = useState(''), [tel, setTel] = useState(''), ok = nome.trim() && tel.replace(/\D/g, '').length >= 10;
  return (
    <Modal open onClose={onClose} title="Pedir avaliação" footer={<a className={cls('btn primary verde grande', !ok && 'desligado')} href={ok ? waLink(tel, pedidoAvaliacao(nome, empresa, link)) : undefined} target="_blank" rel="noreferrer" onClick={(e) => { if (!ok) { e.preventDefault(); toast.err('Preencha o nome e o WhatsApp com DDD.'); return; } onClose(); }}><Send size={18} /> Enviar pedido</a>}>
      <div className="col" style={{ gap: 14 }}><Field label="Nome"><input className="input grande" value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} /></Field><Field label="WhatsApp"><input className="input grande" type="tel" inputMode="tel" value={tel} maxLength={20} onChange={(e) => setTel(e.target.value)} placeholder="DDD + número" /></Field></div>
    </Modal>
  );
}

/** o print (ou o texto colado) vira a lista de avaliações com a resposta de cada uma */
function Ler({ onClose }: { onClose: () => void }) {
  const [texto, setTexto] = useState(''), [nome, setNome] = useState(''), [busy, setBusy] = useState<'' | 'print' | 'texto'>(''), arq = useRef<HTMLInputElement>(null), ia = aiReady();
  const fazer = async (o: 'print' | 'texto', f: () => Promise<number>) => {
    setBusy(o);
    try { const n = await f(); if (!n) toast.err(o === 'print' ? 'Não achei avaliação nova neste print. Mostre o nome, as estrelas e o texto.' : 'Esta avaliação já está na lista.'); else { toast.ok(n === 1 ? 'Resposta pronta!' : `${n} respostas prontas!`); onClose(); } }
    catch (e) { toast.err(friendlyError(e)); } finally { setBusy(''); }
  };
  return (
    <Modal open onClose={onClose} title="Responder avaliações" footer={busy ? undefined : <button className="btn primary verde grande" disabled={texto.trim().length < 3} onClick={() => void fazer('texto', () => responderTexto(texto, nome))}><Sparkles size={18} /> Escrever resposta</button>}>
      {busy ? <Espera id={`avaliacao-${busy}`} segundos={busy === 'print' ? 20 : 8} texto={busy === 'print' ? 'Lendo as avaliações' : 'Escrevendo'} /> : <div className="col" style={{ gap: 14 }}>
        {ia && <><input ref={arq} type="file" accept="image/*" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void fazer('print', () => lerPrints(f)); }} />
          <button type="button" className="fe-opcao" onClick={() => arq.current?.click()}><Camera size={26} /><span className="grow"><b>Mandar o print</b><small>Leio todas e respondo cada uma</small></span></button><p className="fe-nota" style={{ textAlign: 'center' }}>ou cole o texto</p></>}
        <Field label="O que a pessoa escreveu"><textarea className="textarea" style={{ minHeight: 110 }} value={texto} maxLength={1500} onChange={(e) => setTexto(e.target.value)} /></Field><Field label="Nome dela (se quiser)"><input className="input grande" value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} /></Field></div>}
    </Modal>
  );
}

function Cartao({ a }: { a: Avaliacao }) {
  const temSite = temFerramenta('vitrine'), boa = a.nota ? a.nota >= 4 : notaDe(a.texto) === 'boa';
  const mudar = (p: Partial<Avaliacao>) => {
    const s = useApp.getState(), l = (s.ferramentas.avaliacoes ?? []).map((x) => (x.id === a.id ? { ...x, ...p } : x)), do_site = (x: Avaliacao) => ({ nome: x.nome, texto: x.texto });
    const v = s.ferramentas.vitrine, o = v?.site?.ordem;
    s.setFerramentas({ avaliacoes: l, ...(p.noSite && v?.site && o && !o.includes('dizem') ? { vitrine: { ...v, site: { ...v.site, ordem: [...o.slice(0, 3), 'dizem', ...o.slice(3)] } } } : {}), ...('noSite' in p ? { dizem: [...l.filter((x) => x.noSite).map(do_site), ...(s.ferramentas.dizem ?? []).filter((d) => !l.some((x) => x.texto === d.texto))].slice(0, 6) } : {}) });
  };
  const copiar = async () => { try { await copiarTexto(a.resposta); toast.ok('Copiada. Toque em Responder no Google e cole.'); mudar({ feita: true }); } catch { toast.err('Não consegui copiar. Segure o dedo no texto.'); } };
  return (
    <article className="fe-cartao av-carta">
      <div className="row" style={{ gap: 8 }}><b className="grow">{a.nome || 'Cliente'}</b>{a.nota > 0 && <span className="av-estrelas" role="img" aria-label={`${a.nota} de 5 estrelas`}>{'★'.repeat(a.nota)}<i>{'★'.repeat(5 - a.nota)}</i></span>}<button type="button" className="icon-btn plain" aria-label="Tirar da lista" onClick={() => { const s = useApp.getState(); mudar({ noSite: false }); s.setFerramentas({ avaliacoes: (useApp.getState().ferramentas.avaliacoes ?? []).filter((x) => x.id !== a.id) }); }}><X size={17} /></button></div>
      {a.texto && <p>“{a.texto}”</p>}
      <textarea className="textarea" aria-label="Resposta" value={a.resposta} onChange={(e) => mudar({ resposta: e.target.value })} />
      <div className="pr-pe"><button className={cls('btn grande', a.feita ? 'soft' : 'primary verde')} onClick={() => void copiar()}><Copy size={17} /> {a.feita ? 'Copiar de novo' : 'Copiar'}</button><a className="btn ghost grande" href="https://business.google.com/reviews" target="_blank" rel="noreferrer"><ExternalLink size={17} /> Google</a></div>
      {temSite && boa && a.texto && <div className="row" style={{ gap: 12 }}><span className="grow">Mostrar no meu site</span><Switch on={!!a.noSite} onChange={(v) => mudar({ noSite: v })} label="Mostrar no meu site" /></div>}
    </article>
  );
}

function Plaquinha({ link, empresa, onClose }: { link: string; empresa: string; onClose: () => void }) {
  const [img, setImg] = useState<{ url: string; blob: Blob } | null>(null);
  useEffect(() => { let url = '', vivo = true; void fazerPlaquinha(empresa, link).then((blob) => { if (!vivo) return; url = URL.createObjectURL(blob); setImg({ url, blob }); }).catch((e: Error) => toast.err(e.message)); return () => { vivo = false; if (url) URL.revokeObjectURL(url); }; }, [empresa, link]);
  const salvar = async () => {
    const f = new File([img!.blob], 'plaquinha-google.png', { type: 'image/png' });
    if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = img!.url; a.download = f.name; a.click(); toast.ok('Imagem salva. É só imprimir.');
  };
  return <Modal open onClose={onClose} title="Plaquinha do balcão" footer={<button className="btn primary verde grande" disabled={!img} onClick={() => void salvar()}><Download size={18} /> Salvar para imprimir</button>}>{img ? <img src={img.url} alt="Plaquinha com QR code para avaliar no Google" className="av-placa" /> : <Espera id="plaquinha" segundos={2} texto="Desenhando" />}</Modal>;
}
