import { ConversasGuardadas, MensagensAntigas } from '../../components/Antigas';
import { AoVoltar } from '../../components/voltar';
import { Espera } from '../../components/Espera';
import { n, gen } from '../../lib/nomes';
import { useShallow } from 'zustand/react/shallow';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bot, Hand, ImagePlus, MessageCircle, MessageCirclePlus, Send, Sparkles, Trash2, UserRound, CalendarCheck } from 'lucide-react';
import { falar } from '../../lib/voz';
import { SpeakButton } from '../../components/SpeakButton';
import { useApp } from '../../store/store';
import type { Conversation, LeadStage } from '../../store/types';
import { AgentHero } from '../../components/AgentHero';
import { JeitoDeAtender } from '../../components/JeitoDeAtender';
import { lerAtendimento } from '../../lib/atendimento';
import { useAiOn } from '../../lib/ai';
import { AudioTrainer } from '../../components/Voice';
import { Aos, AgentScope, Empty, Field, Modal, Person, Switch, Tabs, toast, confirmDialog } from '../../components/ui';
import { deliver, joeRespond, msg, newConversation, type FotoJoe } from '../../services/joe';
import { CanaisDoJoe, Catalogo, Comentarios, EscolherFoto, Foto } from './JoeCatalogo';
import { connectorFeatures } from '../../services/connector';
import { planoCliente, temNoPlano } from '../../agents/registry';
import { JoeSozinho } from './JoeSozinho';
import { largarParte, pegarParte } from '../../services/joeSozinho';
import { esperandoToque } from '../../lib/rotinaJoe';
import { whatsappReady } from '../../services/whatsapp';
import { friendlyError } from '../../lib/ai';
import { cls } from '../../lib/util';
import { timeAgo, toYMD } from '../../lib/dates';
import { formatPhoneBR } from '../../lib/validators';
import { irParaConexao } from '../../services/integrations';

const STAGES: { id: LeadStage; label: string }[] = [
  { id: 'novo', label: 'Novos' },
  { id: 'qualificado', label: 'Qualificados' },
  { id: 'reuniao', label: 'Reunião marcada' },
  { id: 'fechado', label: 'Fechados' },
  { id: 'perdido', label: 'Perdidos' },
];

const stageChip = (s: LeadStage) => {
  const map: Record<LeadStage, string> = { novo: '', qualificado: 'agent', reuniao: 'good', fechado: 'dark', perdido: 'bad' };
  return <span className={cls('chip', map[s])}>{STAGES.find((x) => x.id === s)?.label}</span>;
};

function ChatView({ conv, onBack }: { conv: Conversation; onBack: () => void }) {
  const upsert = useApp((s) => s.upsertConversation);
  const remove = useApp((s) => s.removeConversation);
  const events = useApp(useShallow((s) => s.events.filter((e) => e.conversationId === conv.id && e.status === 'confirmado')));
  const [text, setText] = useState('');
  const [as, setAs] = useState<'cliente' | 'humano'>(conv.channel === 'simulacao' ? 'cliente' : 'humano');
  const [thinking, setThinking] = useState(false);
  const [suggestion, setSuggestion] = useState('');
  const [sugFotos, setSugFotos] = useState<FotoJoe[]>([]);
  const [escolher, setEscolher] = useState(false);
  const canalNome = conv.channel === 'simulacao' ? 'Simulação' : conv.channel === 'instagram' ? 'Direct do Instagram' : 'WhatsApp';
  const aiOn = useAiOn();
  const [corrigir, setCorrigir] = useState<{ id: string; pergunta: string; resposta: string } | null>(null);
  const abrirCorrecao = (id: string, texto: string) => {
    const i = conv.messages.findIndex((x) => x.id === id);
    setCorrigir({ id, pergunta: conv.messages.slice(0, i).filter((x) => x.from === 'cliente').at(-1)?.text ?? '', resposta: texto });
  };
  // a correção vira uma "resposta certa", some com a mensagem ruim e ele responde de novo na hora
  const salvarCorrecao = () => {
    if (!corrigir?.pergunta.trim() || !corrigir.resposta.trim()) return;
    const at = lerAtendimento(useApp.getState().atendimento);
    const q = { id: `q_${Date.now()}`, pergunta: corrigir.pergunta.trim().slice(0, 300), resposta: corrigir.resposta.trim().slice(0, 1200) };
    useApp.setState({ atendimento: { ...at, faq: [q, ...at.faq.filter((x) => x.pergunta.toLowerCase() !== q.pergunta.toLowerCase())] } });
    const fresh = useApp.getState().conversations.find((c) => c.id === conv.id)!;
    upsert({ ...fresh, messages: fresh.messages.map((x) => (x.id === corrigir.id ? { ...x, text: q.resposta } : x)) });
    setCorrigir(null);
    toast.ok('Aprendi. Da próxima vez respondo assim.');
  };
  const endRef = useRef<HTMLDivElement>(null);
  // rola só a caixa da conversa (rolar a página inteira empurrava a tela para o lado no celular)
  useEffect(() => { const c = endRef.current?.parentElement; c?.scrollTo({ top: c.scrollHeight, behavior: 'smooth' }); }, [conv.messages.length, thinking]);

  const askJoe = async () => {
    setThinking(true);
    try {
      const r = await joeRespond(conv.id);
      if (!r.sent && (r.text || r.fotos.length)) { setSuggestion(r.text); setSugFotos(r.fotos); }
      if (r.sent && r.text && !planoCliente()) { // no app do cliente o tocador cobriria a conversa: fica só o botão de ouvir
        const ultima = useApp.getState().conversations.find((c) => c.id === conv.id)?.messages.filter((m) => m.from === 'agente').at(-1);
        void falar('joe', r.text, ultima?.id ?? `joe-${Date.now()}`, { auto: true });
      }
    } catch (e) {
      toast.err(friendlyError(e));
    } finally {
      setThinking(false);
    }
  };

  const send = async (pronto?: string) => {
    const t = (pronto ?? text).trim();
    if (!t) return;
    setText('');
    const m = msg(as, t);
    if (as === 'humano') {
      await deliver(conv, m);
      return;
    }
    const fresh = useApp.getState().conversations.find((c) => c.id === conv.id)!;
    upsert({ ...fresh, messages: [...fresh.messages, m], updatedAt: m.at });
    await askJoe();
  };

  return (
    <div className="card conversa" style={{ padding: 0, overflow: 'hidden' }}>
      <div className="row chat-cab" style={{ padding: '14px 16px', borderBottom: '1px solid var(--line)', gap: 12 }}>
        <AoVoltar fazer={onBack} /><button className="icon-btn plain hide-desktop" onClick={onBack} aria-label="Voltar"><ArrowLeft size={18} /></button>
        <Person name={conv.contactName} />
        <div className="grow" style={{ minWidth: 0 }}>
          <b className="ellipsis" style={{ display: 'block' }}>{conv.contactName}</b>
          <div className="xsmall muted ellipsis">{conv.channel === 'instagram' ? (conv.igUser ? `@${conv.igUser}` : 'Instagram') : conv.phone ? formatPhoneBR(conv.phone) : conv.waUser ? 'número escondido pelo cliente' : 'sem número'} · {canalNome}</div>
        </div>
        <span className="hide-mobile">{stageChip(conv.stage)}</span>
        <div className="row hide-mobile" style={{ gap: 6 }} title={n(`Quando ligado, o Joe responde ${gen('joe', 'sozinho', 'sozinha')}`)}>
          <span className="xsmall muted">{n(`Joe responde ${gen('joe', 'sozinho', 'sozinha')}`)}</span>
          <Switch on={conv.autopilot} onChange={(v) => upsert({ ...conv, autopilot: v, needsHuman: v ? false : conv.needsHuman })} />
        </div>
        <button className="icon-btn sm plain" onClick={async () => { if (await confirmDialog('Apagar esta conversa?')) { remove(conv.id); onBack(); } }} aria-label="Apagar"><Trash2 size={15} /></button>
      </div>
      <div className="chat-liga"><span>{conv.autopilot ? n(`O Joe responde ${gen('joe', 'sozinho', 'sozinha')}`) : n('Joe desligado: quem responde é você')}</span><Switch on={conv.autopilot} label={n(`O Joe responde ${gen('joe', 'sozinho', 'sozinha')} nesta conversa`)} onChange={(v) => upsert({ ...conv, autopilot: v, needsHuman: v ? false : conv.needsHuman })} /></div>
      {conv.parouEm && <div className="banner" style={{ borderRadius: 0 }}><Hand size={16} /> <span className="grow">{n("Este cliente pediu para não receber mais mensagens. O Joe só responde se ele chamar.")}</span></div>}
      {conv.needsHuman && <div className="banner" style={{ borderRadius: 0 }}><Hand size={16} /> <span className="grow">{n("O Joe pediu um responsável nesta conversa (ex.: desconto). Ele continua atendendo; responda como você se quiser.")}</span><button className="btn ghost sm" onClick={() => upsert({ ...conv, needsHuman: false })}>Resolvido</button></div>}
      {events.length > 0 && <div className="banner good" style={{ borderRadius: 0 }}><CalendarCheck size={16} />{temNoPlano('op') ? n(' Na agenda da Lex: ') : ' Marcado: '}{events.map((e) => `${e.start.slice(8, 10)}/${e.start.slice(5, 7)} às ${e.start.slice(11, 16)}`).join(', ')}</div>}
      {!aiOn && conv.channel === 'simulacao' && <details className="sem-ia"><summary><b>Modo básico</b> · só responde com a ficha</summary><p>A inteligência ainda não foi ligada neste sistema. {planoCliente() ? 'Fale com quem te vendeu o app para ligar.' : <a href="#/integracoes" onClick={(e) => { e.preventDefault(); irParaConexao('claude'); }}>Ligar agora</a>}</p></details>}
      <div className="chat" style={{ borderRadius: 0 }}>
        <MensagensAntigas id={conv.id} nome={conv.contactName} quantas={conv.antigas} />
        {!conv.messages.length && <div className="bubble sys">{conv.channel === 'simulacao' ? n('Escreva como se fosse o cliente para ver o Joe atendendo.') : 'Aguardando mensagens.'}</div>}
        {conv.messages.map((m) => (
          <div key={m.id} className={cls('bubble', m.from === 'cliente' ? 'in' : m.from === 'agente' ? 'out' : m.from === 'humano' ? 'owner' : 'sys')}>
            {m.from === 'humano' && <div className="xsmall bold" style={{ color: '#1e3a8a' }}>Você</div>}
            {m.imagem && <Foto k={m.imagem} alt={m.from === 'cliente' ? 'Foto enviada pelo cliente' : 'Foto do produto'} className="bubble-foto" />}
            {m.text}
            <div className="meta row" style={{ gap: 4, justifyContent: 'flex-end' }}>{m.from === 'agente' && m.text && conv.channel === 'simulacao' && <button type="button" className="corrigir" onClick={() => abrirCorrecao(m.id, m.text)}>Corrigir</button>}{m.from === 'agente' && m.text && <SpeakButton agent="joe" text={m.text} id={m.id} />}{m.at.slice(11, 16)}{m.from === 'agente' ? n(' · Joe') : ''}</div>
          </div>
        ))}
        {thinking && <div className="bubble out" style={{ opacity: 0.7 }}><Espera id="joe-responde" segundos={8} texto={n("Joe está digitando")} curto /></div>}
        <div ref={endRef} />
      </div>
      {suggestion && (
        <div style={{ padding: 12, borderTop: '1px solid var(--line)', background: 'var(--agent-soft)' }}>
          <div className="xsmall bold" style={{ color: 'var(--agent)' }}><Sparkles size={12} />{n(" Sugestão do Joe (piloto automático desligado)")}</div>
          {sugFotos.length > 0 && <div className="row mt8" style={{ gap: 6 }}>{sugFotos.map((f) => <Foto key={f.key} k={f.key} alt="Foto sugerida" className="sug-foto" />)}<span className="xsmall muted">vai junto</span></div>}
          <textarea className="textarea mt8" value={suggestion} onChange={(e) => setSuggestion(e.target.value)} style={{ minHeight: 70 }} />
          <div className="row mt8"><button className="btn agent sm" onClick={async () => { for (const f of sugFotos) await deliver(conv, msg('agente', f.legenda, { imagem: f.key, produtoId: f.produtoId })); if (suggestion.trim()) await deliver(conv, msg('agente', suggestion)); setSuggestion(''); setSugFotos([]); }}><Send size={14} /> Enviar</button><button className="btn ghost sm" onClick={() => { setSuggestion(''); setSugFotos([]); }}>Descartar</button></div>
        </div>
      )}
      <div className="chat-pe">
        <div className="row chat-acoes" style={{ gap: 6, marginBottom: 8 }}>
          {conv.channel === 'simulacao' && <button className={cls('chip', as === 'cliente' && 'agent')} onClick={() => setAs('cliente')}><UserRound size={12} /> Escrever como cliente</button>}
          <button className={cls('chip', as === 'humano' && 'agent')} onClick={() => setAs('humano')}><Hand size={12} /> Responder como você</button>
          <button className="chip" onClick={askJoe} disabled={thinking}><Bot size={12} />{n(" Pedir resposta ao Joe")}</button>
          <button className="chip" onClick={() => setEscolher(true)}><ImagePlus size={12} /> Foto do catálogo</button>
        </div>
        <Modal open={!!corrigir} onClose={() => setCorrigir(null)} agent="joe" title="Qual é a resposta certa?" footer={<><button className="btn ghost" onClick={() => setCorrigir(null)}>Cancelar</button><button className="btn agent" onClick={salvarCorrecao}>Ensinar</button></>}>
          {corrigir && <div className="col" style={{ gap: 12 }}><Field label="Quando o cliente perguntar algo como"><input className="input" value={corrigir.pergunta} onChange={(e) => setCorrigir({ ...corrigir, pergunta: e.target.value })} /></Field><Field label="Responda assim"><textarea className="textarea" rows={5} value={corrigir.resposta} onChange={(e) => setCorrigir({ ...corrigir, resposta: e.target.value })} /></Field></div>}
        </Modal>
        <EscolherFoto open={escolher} onClose={() => setEscolher(false)} onEscolher={async (f) => {
          // na simulação, quem "manda" a foto depende de quem está escrevendo; nas conversas reais é sempre você
          const de = conv.channel === 'simulacao' && as === 'cliente' ? 'cliente' : 'humano';
          const m = msg(de, f.legenda, { imagem: f.key, ...(de === 'humano' ? { produtoId: f.produtoId } : {}) });
          if (de === 'humano') await deliver(conv, m);
          else { const fresh = useApp.getState().conversations.find((c) => c.id === conv.id)!; upsert({ ...fresh, messages: [...fresh.messages, m], updatedAt: m.at }); await askJoe(); }
        }} />
        {conv.channel === 'simulacao' && as === 'cliente' && !text && <div className="chat-ideias">{['Quanto custa?', 'Como funciona?', 'Tem horário amanhã?', 'E outro dia?', 'Achei caro', 'Onde vocês ficam?'].map((x) => <button type="button" key={x} className="chip" disabled={thinking} onClick={() => void send(x)}>{x}</button>)}</div>}
        <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }} style={{ marginTop: 0 }}>
          <textarea className="textarea grow" value={text} onChange={(e) => setText(e.target.value)} placeholder={as === 'cliente' ? 'Mensagem do cliente…' : 'Sua mensagem…'} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
          <button className="icon-btn agent" style={{ width: 46, height: 46 }} type="submit" aria-label="Enviar"><Send size={18} /></button>
        </form>
      </div>
    </div>
  );
}

export function JoePage() {
  const [parte] = useState(pegarParte);
  const [dentro, setDentro] = useState(!!parte && parte !== ('lista' as string)); // com um detalhe aberto, o topo do Joe sai da frente
  useEffect(largarParte, []);
  const prontas = useApp((s) => esperandoToque(s.avisosJoe).length);
  const [tab, setTab] = useState<'conversas' | 'sozinho' | 'catalogo' | 'comentarios' | 'funil' | 'agenda' | 'jeito' | 'treinar'>(() => (parte ? 'sozinho' : 'conversas'));
  const company = useApp((s) => s.company);
  const semLex = !!planoCliente() && !planoCliente()!.includes('op'); // cliente só com o Joe: as reuniões aparecem aqui
  const produtos = useApp((s) => s.produtos.length);
  const comentPend = useApp((s) => s.comentarios.filter((c) => c.status === 'pendente' || c.status === 'erro').length);
  const conversations = useApp((s) => s.conversations);
  const upsert = useApp((s) => s.upsertConversation);
  const events = useApp((s) => s.events);
  const [openId, setOpenId] = useState<string | null>(null);
  const [newModal, setNewModal] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const open = conversations.find((c) => c.id === openId) ?? null;
  // abriu a conversa: zera as mensagens não lidas
  useEffect(() => { if (open && open.unread > 0) upsert({ ...open, unread: 0 }); }, [open?.id, open?.unread]); // eslint-disable-line react-hooks/exhaustive-deps
  const fromJoe = events.filter((e) => e.source === 'joe' && e.status === 'confirmado').length;

  useEffect(() => {
    if (!openId && conversations[0] && window.innerWidth > 920) setOpenId(conversations[0].id);
  }, [openId, conversations]);

  const create = () => {
    const c = newConversation(name || 'Cliente teste', phone);
    upsert(c);
    setOpenId(c.id);
    setNewModal(false);
    setName('');
    setPhone('');
  };

  return (
    <AgentScope agent="joe" className={cls('page', tab === 'conversas' && open && 'conversa-aberta')}>
      {!(tab === 'sozinho' && dentro) && <>
      <AgentHero id="joe" stats={planoCliente() ? undefined : [
        { label: 'conversas', value: conversations.length },
        { label: 'qualificados', value: conversations.filter((c) => c.stage === 'qualificado').length },
        { label: 'reuniões marcadas', value: fromJoe },
        { label: 'pedem você', value: conversations.filter((c) => c.needsHuman).length },
      ]}>
        <button className="btn white" onClick={() => setNewModal(true)}><MessageCirclePlus size={18} />{n(" Testar o Joe")}</button>
        {!whatsappReady() && <a href="#/integracoes" className="btn glass" onClick={(e) => { e.preventDefault(); irParaConexao('whatsapp'); }}>Conectar WhatsApp</a>}
        {!planoCliente() && !connectorFeatures()?.instagramDm && <a href="#/integracoes" className="btn glass" onClick={(e) => { e.preventDefault(); irParaConexao('instagram'); }}>Conectar Instagram</a>}
      </AgentHero>
      <Tabs value={tab} onChange={setTab} items={[{ id: 'conversas', label: 'Conversas', count: conversations.filter((c) => c.needsHuman).length }, { id: 'sozinho' as const, label: 'Sozinho', count: prontas }, { id: 'jeito' as const, label: 'Jeito de atender' }, { id: 'catalogo', label: `Catálogo${produtos ? ` (${produtos})` : ''}` }, ...(planoCliente() ? [] : [{ id: 'comentarios' as const, label: 'Comentários', count: comentPend }]), { id: 'funil', label: planoCliente() ? 'Clientes' : 'Funil de vendas' }, ...(semLex ? [{ id: 'agenda' as const, label: 'Agenda' }] : []), { id: 'treinar', label: planoCliente() ? n('Ensinar o Joe') : 'Treinar por áudio' }]} />
      </>}
      <div className="mt16">
        {tab === 'conversas' && (
          <div className="grid joe-grid">
            <div className={cls('card', open && 'hide-mobile')} style={{ padding: 10, gridColumn: open ? undefined : '1 / -1' }}>
              <div className="row between" style={{ padding: '6px 8px 10px' }}><b>Conversas</b><button className="btn soft sm" onClick={() => setNewModal(true)}><MessageCirclePlus size={15} /> Nova</button></div>
              {!conversations.length ? <Empty icon={<MessageCirclePlus size={24} />} title="Nenhuma conversa" text={n("Crie uma simulação e escreva como cliente para ver o Joe vender.")} action={<button className="btn agent" onClick={() => setNewModal(true)}>{n("Testar o Joe")}</button>} /> : (
                <div className="list">
                  <Aos itens={conversations}>{(c) => (
                    <div key={c.id} className={cls('list-item clickable')} style={{ background: c.id === openId ? 'var(--agent-soft)' : undefined }} onClick={() => setOpenId(c.id)}>
                      <Person name={c.contactName} />
                      <div className="grow">
                        <div className="row between"><b className="small ellipsis">{c.contactName}</b><span className="xsmall muted">{timeAgo(c.updatedAt)}</span></div>
                        <div className="xsmall muted ellipsis">{(() => { const u = c.messages[c.messages.length - 1]; return !u ? 'Sem mensagens' : u.text || (u.imagem ? 'Foto' : ''); })()}</div>
                        <div className="row mt8" style={{ gap: 4, marginTop: 4 }}>{stageChip(c.stage)}{c.needsHuman && <span className="chip warn">Precisa de você</span>}{c.channel === 'simulacao' ? <span className="chip">teste</span> : c.channel === 'instagram' ? <span className="chip ig">Instagram</span> : <span className="chip good">WhatsApp</span>}{c.unread > 0 && c.id !== openId && <span className="chip bad">{c.unread} nova{c.unread > 1 ? 's' : ''}</span>}</div>
                      </div>
                    </div>
                  )}</Aos>
                </div>
              )}
              <ConversasGuardadas />
            </div>
            {open && <div style={{ gridColumn: 'auto' }} className="joe-chat"><ChatView key={open.id} conv={open} onBack={() => setOpenId(null)} /></div>}
          </div>
        )}
        {tab === 'funil' && !conversations.length && <div className="card"><Empty icon={<MessageCircle size={24} />} title="Nenhum cliente ainda" text={n('Quem conversar com o Joe aparece aqui, separado por etapa: novo, interessado, reunião marcada, fechado.')} /></div>}
        {tab === 'funil' && conversations.length > 0 && (
          <div className="kanban" style={{ ['--cols' as string]: 5 }}>
            {STAGES.map((s) => {
              const list = conversations.filter((c) => c.stage === s.id);
              return (
                <div key={s.id} className="kanban-col">
                  <h4><span>{s.label}</span><span>{list.length}</span></h4>
                  <Aos itens={list} de={20}>{(c) => (
                    <div key={c.id} className="kcard" onClick={() => { setTab('conversas'); setOpenId(c.id); }} style={{ cursor: 'pointer' }}>
                      <b className="small">{c.contactName}</b>
                      <div className="xsmall muted mt8" style={{ marginTop: 4 }}>{c.interest || c.summary || 'Sem resumo ainda'}</div>
                    </div>
                  )}</Aos>
                </div>
              );
            })}
          </div>
        )}
        {tab === 'agenda' && (() => {
          const hoje = toYMD(new Date());
          const prox = events.filter((e) => e.status === 'confirmado' && e.start.slice(0, 10) >= hoje).sort((a, b) => a.start.localeCompare(b.start));
          const c = company;
          const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
          const horario = (
            <div className="card mt8" style={{ marginBottom: 12 }}>
              <b className="small">{n("Horário de atendimento (o Joe só marca dentro dele)")}</b>
              <div className="row mt8 horario-joe">
                <label className="row small" style={{ gap: 8 }}>Abre <input type="time" className="input" style={{ width: 120 }} defaultValue={c.openHour || '08:00'} onChange={(e) => e.target.value && useApp.getState().setCompany({ openHour: e.target.value })} aria-label="Abre às" /></label>
                <label className="row small" style={{ gap: 8 }}>Fecha <input type="time" className="input" style={{ width: 120 }} defaultValue={c.closeHour || '18:00'} onChange={(e) => e.target.value && useApp.getState().setCompany({ closeHour: e.target.value })} aria-label="Fecha às" /></label>
                <div className="row wrap dias" style={{ gap: 6 }}>{DIAS.map((d, i) => { const on = (c.workDays ?? [1, 2, 3, 4, 5]).includes(i); return <button key={d} className={cls('chip', on && 'agent')} onClick={() => { const w = c.workDays ?? [1, 2, 3, 4, 5]; useApp.getState().setCompany({ workDays: on ? w.filter((x) => x !== i) : [...w, i].sort() }); }}>{d}</button>; })}</div>
              </div>
            </div>
          );
          return !prox.length ? <>{horario}<Empty icon={<CalendarCheck size={24} />} title="Nenhuma reunião marcada" text={n("Quando o Joe marcar um horário com um cliente, aparece aqui.")} /></> : (<>{horario}
            <div className="card"><div className="list">{prox.map((e) => (
              <div key={e.id} className="list-item"><CalendarCheck size={18} /><div className="grow"><b className="small">{e.start.slice(8, 10)}/{e.start.slice(5, 7)} às {e.start.slice(11, 16)} · {e.title}</b><div className="xsmall muted">{e.contactName}{e.phone ? ` · ${formatPhoneBR(e.phone)}` : ''}{e.notes ? ` · ${e.notes}` : ''}</div></div>
                <button className="btn ghost sm" onClick={async () => { if (await confirmDialog(`Cancelar a reunião com ${e.contactName}?`)) useApp.setState((st) => ({ events: st.events.map((x) => (x.id === e.id ? { ...x, status: 'cancelado' as const } : x)) })); }}>Cancelar</button></div>
            ))}</div></div></>);
        })()}
        {tab === 'sozinho' && <JoeSozinho inicio={parte === ('lista' as string) ? null : parte} onParte={setDentro} />}
        {tab === 'jeito' && <JeitoDeAtender onTestar={() => { setTab('conversas'); setNewModal(true); }} />}
        {tab === 'catalogo' && <Catalogo />}
        {tab === 'comentarios' && <Comentarios />}
        {tab === 'treinar' && <AudioTrainer agent="joe" />}
        {tab === 'treinar' && planoCliente() && <div className="mt16"><CanaisDoJoe /></div>}
      </div>
      <Modal open={newModal} onClose={() => setNewModal(false)} agent="joe" title={n("Testar o Joe (simulação)")}
        footer={<><button className="btn ghost" onClick={() => setNewModal(false)}>Cancelar</button><button className="btn agent" onClick={create}>Começar conversa</button></>}>
        <p className="small text2">{n("Você vai escrever como se fosse um cliente no WhatsApp. O Joe responde usando seus treinamentos, e quando o cliente confirmar um horário, já marca na agenda.")}</p>
        <div className="grid g2 mt16">
          <Field label="Nome do cliente"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Ana Souza" /></Field>
          <Field label="WhatsApp (opcional)"><input className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(11) 99999-0000" /></Field>
        </div>
      </Modal>
    </AgentScope>
  );
}
