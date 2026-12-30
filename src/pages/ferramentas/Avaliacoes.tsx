// Avaliações no Google: pedir para quem comprou e responder quem avaliou.
import { useMemo, useState } from 'react';
import { Copy, ExternalLink, Send, Sparkles } from 'lucide-react';
import { HeroiFerramenta } from '../../components/Ferramentas';
import { Espera } from '../../components/Espera';
import { AGENTS, temNoPlano, rostoDa } from '../../agents/registry';
import { Field, Modal, Switch, toast } from '../../components/ui';
import { aiReady, obj, str, structured } from '../../lib/ai';
import { lerLinkGoogle, notaDe, pedidoAvaliacao, respostaAvaliacao } from '../../lib/avaliacoes';
import { cls, nowISO, waLink } from '../../lib/util';
import { useApp } from '../../store/store';

export function AvaliacoesPage() {
  const { linkGoogle, pedidos = {}, joePede } = useApp((s) => s.ferramentas), conversas = useApp((s) => s.conversations), empresa = useApp((s) => s.company.tradeName || s.company.name);
  const [link, setLink] = useState(false), [outro, setOutro] = useState(false), [resp, setResp] = useState(false);
  const { setFerramentas } = useApp.getState();
  const pessoas = useMemo(() => conversas.filter((c) => c.stage === 'fechado' && c.channel === 'whatsapp' && c.phone), [conversas]);
  const faltam = pessoas.filter((c) => !pedidos[c.id]);
  if (!linkGoogle) return <div className="page fe"><HeroiFerramenta id="avaliacoes" titulo="Quem olha, escolhe pela nota" texto="Peço avaliação para os seus clientes e ajudo a responder." /><LinkGoogle /></div>;
  const pedi = (id: string) => setFerramentas({ pedidos: { ...useApp.getState().ferramentas.pedidos, [id]: nowISO() } });
  return (
    <div className="page fe">
      <HeroiFerramenta id="avaliacoes" titulo={faltam.length ? `${faltam.length} para pedir` : 'Peça para quem comprou'} texto={faltam.length ? 'Um toque e a mensagem já vai pronta.' : 'Quem fechar com você aparece aqui.'} />
      {faltam.length > 0 && <div className="fe-lista">{faltam.slice(0, 30).map((c) => <div key={c.id} className="fe-linha"><span className="grow"><b>{c.contactName}</b><small>{c.interest || 'cliente'}</small></span><a className="btn primary verde" href={waLink(c.phone, pedidoAvaliacao(c.contactName, empresa, linkGoogle))} target="_blank" rel="noreferrer" onClick={() => pedi(c.id)}><Send size={16} /> Pedir</a></div>)}</div>}
      <button type="button" className="fe-opcao" onClick={() => setResp(true)}><span aria-hidden>💬</span><span className="grow"><b>Responder uma avaliação</b><small>Boa ou ruim, eu escrevo</small></span></button>
      <button type="button" className="fe-opcao" onClick={() => setOutro(true)}><span aria-hidden>👤</span><span className="grow"><b>Pedir para outra pessoa</b><small>É só o nome e o WhatsApp</small></span></button>
      {temNoPlano('joe') && <div className="fe-extra"><span aria-hidden>🤖</span><span className="grow"><b>{AGENTS.joe.name} pede sozinho</b><small>Logo depois do horário marcado, no WhatsApp</small></span><Switch on={!!joePede} onChange={(v) => setFerramentas({ joePede: v })} label="Pedir sozinho" /></div>}
      <p className="fe-nota">O Google não deixa dar desconto ou brinde em troca de avaliação. Por isso o pedido é igual para todos. <button type="button" className="pr-link" onClick={() => setLink(true)}>Trocar o link</button></p>
      <Modal open={link} onClose={() => setLink(false)} title="Seu link do Google"><LinkGoogle onPronto={() => setLink(false)} /></Modal>
      {outro && <Outra link={linkGoogle} empresa={empresa} onClose={() => setOutro(false)} />}
      {resp && <Responder onClose={() => setResp(false)} />}
    </div>
  );
}

function LinkGoogle({ onPronto }: { onPronto?: () => void }) {
  const [v, setV] = useState(useApp.getState().ferramentas.linkGoogle ?? ''), [erro, setErro] = useState('');
  const salvar = () => { const l = lerLinkGoogle(v); if (!l) return setErro('Este não é um link do Google. Ele começa com g.page ou maps.app.goo.gl.'); useApp.getState().setFerramentas({ linkGoogle: l }); toast.ok('Link guardado.'); onPronto?.(); };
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

function Responder({ onClose }: { onClose: () => void }) {
  const company = useApp((s) => s.company), empresa = company.tradeName || company.name;
  const [texto, setTexto] = useState(''), [nome, setNome] = useState(''), [r, setR] = useState(''), [busy, setBusy] = useState(false);
  const escrever = async () => {
    const base = respostaAvaliacao(texto, nome, empresa, company.phone);
    if (!aiReady()) return setR(base);
    setBusy(true);
    try {
      const x = await structured<{ resposta: string }>({ agent: rostoDa('avaliacoes'), ferramenta: 'avaliacoes', effort: 'low', schema: obj({ resposta: str('Até 3 frases curtas') }), master: 'Você escreve a resposta pública da empresa a uma avaliação no Google. Seja educado e breve. Responda ao que a pessoa disse. Se for reclamação: reconheça, peça desculpas, chame para conversar em particular pelo contato, sem discutir e sem prometer dinheiro ou brinde. Nunca invente fatos nem exponha dados do cliente. Só use contato que estiver nos dados da empresa.', content: `Nota provável: ${notaDe(texto)}. Nome de quem avaliou: ${nome || '(não informado)'}.\nAvaliação:\n"""${texto.slice(0, 2000)}"""` });
      setR(x.resposta?.trim() || base);
    } catch { setR(base); } finally { setBusy(false); }
  };
  const copiar = async () => { try { await navigator.clipboard.writeText(r); toast.ok('Resposta copiada. Cole no Google.'); } catch { toast.err('Não consegui copiar. Segure o dedo no texto.'); } };
  return (
    <Modal open onClose={onClose} title="Responder avaliação" footer={r ? <button className="btn primary verde grande" onClick={() => void copiar()}><Copy size={18} /> Copiar resposta</button> : <button className="btn primary verde grande" disabled={busy || texto.trim().length < 3} onClick={() => void escrever()}><Sparkles size={18} /> Escrever resposta</button>}>
      {busy ? <Espera id="resposta-avaliacao" segundos={8} texto="Escrevendo" /> : r
        ? <div className="col" style={{ gap: 12 }}><textarea className="textarea" style={{ minHeight: 170 }} value={r} onChange={(e) => setR(e.target.value)} aria-label="Resposta" /><button type="button" className="pr-link" onClick={() => setR('')}>Voltar</button></div>
        : <div className="col" style={{ gap: 14 }}><Field label="Cole aqui o que a pessoa escreveu"><textarea className="textarea" style={{ minHeight: 130 }} value={texto} maxLength={2000} onChange={(e) => setTexto(e.target.value)} /></Field><Field label="Nome dela (se quiser)"><input className="input grande" value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} /></Field></div>}
    </Modal>
  );
}
