// Cibersegurança: escreve o endereço de um site e recebe a nota, o que está errado e como arrumar.
import { AoVoltar } from '../../components/voltar';
import { useEffect, useState } from 'react';
import { ChevronRight, CircleAlert, CircleCheck, Copy, Info, RefreshCw, Send, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { HeroiFerramenta } from '../../components/Ferramentas';
import { Espera } from '../../components/Espera';
import { Field, Modal, toast } from '../../components/ui';
import { timeAgo } from '../../lib/dates';
import { aiReady, friendlyError } from '../../lib/ai';
import { copiarTexto } from '../../lib/copiar';
import { cls } from '../../lib/util';
import { falhas, lerEndereco, mensagemParaOTecnico, NIVEL, PESO_NOME, type Item, type Peso, type Relatorio } from '../../lib/seguranca';
import { apagarVerificacao, codigoDoSite, perguntar, relatorioDeExemplo, verificacoes, verificarSite } from '../../services/seguranca';

const copiar = async (t: string, ok: string) => { try { await copiarTexto(t); toast.ok(ok); } catch { toast.err('Não consegui copiar: selecione e copie à mão.'); } };
const conta = (r: Relatorio) => { const n = falhas(r).length, u = r.itens.filter((i) => i.peso === 'alta').length; return u ? `${n} ${n === 1 ? 'falha' : 'falhas'}, ${u} ${u === 1 ? 'urgente' : 'urgentes'}` : n ? `${n} ${n === 1 ? 'falha' : 'falhas'} para arrumar` : 'nenhuma falha'; };

export function SegurancaPage() {
  const [site, setSite] = useState(''), [erro, setErro] = useState(''), [busy, setBusy] = useState(0), [r, setR] = useState<Relatorio | null>(null), [hist, setHist] = useState<Relatorio[]>([]), [ex, setEx] = useState(false);
  useEffect(() => { void verificacoes().then((x) => { setHist(x.historico); setEx(!!x.exemplo); }).catch(() => undefined); }, []);
  const ver = async (endereco: string, dono = false): Promise<string> => {
    if (!lerEndereco(endereco)) { setErro('Escreva o endereço do site, ex.: sualoja.com.br'); return 'erro'; }
    setErro(''); setBusy(dono ? 24 : 7);
    try { const x = await verificarSite(endereco, dono); setR(x); setHist((h) => [x, ...h].slice(0, 8)); window.scrollTo(0, 0); return ''; }
    catch (e) { const m = friendlyError(e); setErro(m); return m; } finally { setBusy(0); }
  };
  if (busy) return <div className="page fe"><Espera id={busy > 10 ? 'seguranca-dono' : 'seguranca'} segundos={busy} texto={busy > 10 ? 'Testando as portas dos fundos' : 'Verificando o site'} /></div>;
  if (r) return <><AoVoltar fazer={() => { setR(null); setErro(''); }} /><Resultado key={r.id} r={r} erro={erro} ver={ver} voltar={() => { setR(null); setErro(''); }} /></>;
  return (
    <div className="page fe">
      <HeroiFerramenta id="seguranca" titulo="O seu site está seguro?" texto="Eu confiro e digo como arrumar, sem palavra difícil." />
      <form className="fe-cartao" onSubmit={(e) => { e.preventDefault(); void ver(site); }}>
        <Field label="Endereço do site" error={erro}><input className="input grande" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={site} onChange={(e) => { setSite(e.target.value); setErro(''); }} placeholder="sualoja.com.br" /></Field>
        <button className="btn primary verde grande" type="submit">Verificar</button>
        <p className="fe-nota">Pode ser o seu ou o de outra empresa.</p>
        {ex && <button type="button" className="btn ghost grande" onClick={() => { setErro(''); setR(relatorioDeExemplo()); window.scrollTo(0, 0); }}>Ver um exemplo</button>}
      </form>
      {hist.length > 0 && <section><h2 className="fe-titulo">Já verificados</h2><div className="fe-lista">{hist.map((h) => <div key={h.id} className="se-hist"><button type="button" className="fe-linha" onClick={() => { setErro(''); setR(h); window.scrollTo(0, 0); }}><span className={cls('se-mini', NIVEL(h.nota).cor)}>{h.nota}</span><span className="grow"><b>{h.site}</b><small>{conta(h)} · {timeAgo(h.quando)}</small></span><ChevronRight size={18} /></button><button type="button" className="icon-btn plain" aria-label={`Apagar ${h.site}`} onClick={() => void apagarVerificacao(h.id).then(setHist).catch((e) => toast.err(friendlyError(e)))}><X size={16} /></button></div>)}</div></section>}
    </div>
  );
}

const ICONE: Record<Peso, typeof Info> = { alta: ShieldAlert, media: CircleAlert, baixa: Info, ok: CircleCheck };
function Linha({ i }: { i: Item }) {
  const I = ICONE[i.peso];
  return <details className={cls('se-item', i.peso)}><summary><I size={21} aria-hidden /><b className="grow">{i.titulo}</b><ChevronRight size={17} aria-hidden /></summary><div><p>{i.risco}</p>{i.prova && <p className="se-prova">{i.prova}</p>}<p><b>Como arrumar:</b> {i.arrumar}</p></div></details>;
}

function Resultado({ r, erro, ver, voltar }: { r: Relatorio; erro: string; ver: (e: string, dono?: boolean) => Promise<string>; voltar: () => void }) {
  const n = NIVEL(r.nota), [provar, setProvar] = useState(false), msg = mensagemParaOTecnico(r), problemas = r.itens.filter((i) => i.peso !== 'ok'), certos = r.itens.filter((i) => i.peso === 'ok'), certas = (r.areas ?? []).reduce((a, x) => a + x.certos, 0), feitas = (r.areas ?? []).reduce((a, x) => a + x.feitos, 0);
  return (
    <div className="page fe">
      <section className={cls('se-nota', n.cor)}>
        <span className="se-anel" style={{ ['--n' as string]: r.nota }}><b>{r.nota}</b><small>de 100</small></span>
        <div><small>{r.site}</small><h1>{n.nome}</h1><p>{conta(r)[0].toUpperCase() + conta(r).slice(1)}.{r.plataforma ? ` Feito em ${r.plataforma}.` : ''}</p></div>
      </section>
      <div className="se-numeros"><span><b>{problemas.filter((i) => i.peso === 'alta').length}</b><small>urgentes</small></span><span><b>{problemas.filter((i) => i.peso === 'media').length}</b><small>importantes</small></span><span><b>{r.areas ? `${certas}/${feitas}` : certos.length}</b><small>testes certos</small></span></div>
      {r.parcial && <p className="ja-bom">Este site bloqueia robôs na entrada, o que é bom. Testei só o que dá para ver de fora.</p>}
      {!!r.areas?.length && <section className="fe-cartao se-areas"><h2 className="fe-titulo">Parte por parte</h2>{r.areas.map((a) => <div key={a.id}><span>{a.nome}</span><b>{a.certos} de {a.feitos}</b><i aria-hidden><u style={{ width: `${Math.round(a.certos / a.feitos * 100)}%` }} className={cls(a.certos === a.feitos ? 'ok' : a.certos / a.feitos >= 0.6 ? 'media' : 'alta')} /></i></div>)}</section>}
      {(['alta', 'media', 'baixa'] as Peso[]).map((p) => { const l = problemas.filter((i) => i.peso === p); return l.length > 0 && <section key={p}><h2 className="fe-titulo">{PESO_NOME[p]}</h2><div className="fe-lista">{l.map((i) => <Linha key={i.id} i={i} />)}</div></section>; })}
      {problemas.length > 0 && <div className="fe-dois"><button type="button" className="btn ghost grande" onClick={() => void copiar(msg, 'Copiado. Mande para quem cuida do site.')}><Copy size={18} /> Copiar</button><a className="btn primary verde grande" href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer"><Send size={18} /> Enviar ao técnico</a></div>}
      {problemas.length > 0 && aiReady() && <Pergunta r={r} />}
      {certos.length > 0 && <section><h2 className="fe-titulo">O que está certo</h2><ul className="se-certos">{certos.map((i) => <li key={i.id}><CircleCheck size={18} aria-hidden /> {i.titulo}</li>)}</ul></section>}
      {!r.dono && <button type="button" className="fe-opcao" onClick={() => setProvar(true)}><span aria-hidden><ShieldCheck size={24} /></span><span className="grow"><b>Este site é seu?</b><small>Testo também /admin, senhas e cópias esquecidas</small></span><ChevronRight size={18} /></button>}
      <div className="fe-dois"><button type="button" className="btn ghost grande" onClick={voltar}>Outro site</button><button type="button" className="btn ghost grande" onClick={() => void ver(r.site, r.dono)}><RefreshCw size={17} /> De novo</button></div>
      {erro && <p className="fe-erro" role="alert">{erro}</p>}
      <p className="fe-nota">Verifico os erros mais comuns que aparecem por fora. Para um site com muitos dados, contrate também um teste completo com um especialista.</p>
      {provar && <Provar site={r.site} onClose={() => setProvar(false)} onTestar={() => { setProvar(false); void ver(r.site, true); }} />}
    </div>
  );
}

function Provar({ site, onClose, onTestar }: { site: string; onClose: () => void; onTestar: () => void }) {
  const [c, setC] = useState<Awaited<ReturnType<typeof codigoDoSite>> | null>(null), [erro, setErro] = useState('');
  useEffect(() => { void codigoDoSite(site).then(setC).catch((e) => setErro(friendlyError(e))); }, [site]);
  return (
    <Modal open onClose={onClose} title="Mostre que o site é seu" footer={<button className="btn primary verde grande" disabled={!c} onClick={onTestar}>Já coloquei, pode testar</button>}>
      <div className="col" style={{ gap: 14 }}>
        <p>Só testo as portas dos fundos com a autorização do dono. Mexer no site dos outros sem permissão é crime.</p>
        {erro && <p className="fe-erro">{erro}</p>}
        {c && <ol className="st-passos">
          <li><b>Copie este código</b><button type="button" className="st-dado" onClick={() => void copiar(c.meta, 'Código copiado.')}><span><small>Código</small><b className="se-codigo">{c.meta}</b></span><Copy size={16} aria-label="Copiar" /></button></li>
          <li><b>Cole no site</b><p>Dentro do {'<head>'} da página inicial. No WordPress, Wix e lojas prontas, procure por “código no cabeçalho”. Se outra pessoa cuida do site, mande para ela.</p></li>
          <li><b>Volte e toque em testar</b><p>Eu só leio: não altero nada e não tento senhas.</p></li>
        </ol>}
        {c && <details className="pr-ajuda"><summary>Prefiro enviar um arquivo</summary><p>Crie o arquivo <b>{c.arquivo}</b> na pasta principal do site, só com este texto: <button type="button" className="pr-link" onClick={() => void copiar(c.codigo, 'Copiado.')}>{c.codigo}</button></p></details>}
      </div>
    </Modal>
  );
}

function Pergunta({ r }: { r: Relatorio }) {
  const [q, setQ] = useState(''), [resp, setResp] = useState(''), [busy, setBusy] = useState(false);
  const enviar = async (t: string) => { if (!t.trim() || busy) return; setQ(t); setBusy(true); setResp(''); try { setResp(await perguntar(r, t)); } catch (e) { toast.err(friendlyError(e)); } finally { setBusy(false); } };
  return (
    <form className="fe-cartao" onSubmit={(e) => { e.preventDefault(); void enviar(q); }}>
      <b className="fe-titulo">Ficou com dúvida?</b>
      <div className="fe-chips">{['O que eu faço primeiro?', 'Posso arrumar sozinho?'].map((x) => <button type="button" key={x} disabled={busy} onClick={() => void enviar(x)}>{x}</button>)}</div>
      <input className="input grande" value={q} maxLength={240} onChange={(e) => setQ(e.target.value)} placeholder="Escreva a sua pergunta" aria-label="Sua pergunta" />
      {busy ? <Espera id="seguranca-pergunta" segundos={4} texto="Pensando" /> : resp && <p className="fe-balao" role="status">{resp}</p>}
      <button className="btn primary verde grande" disabled={busy || !q.trim()}>Perguntar</button>
    </form>
  );
}
