import { copiarTexto } from '../lib/copiar';
import { Espera } from './Espera';
import { n } from '../lib/nomes';
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Copy, MessagesSquare, Send, Undo2 } from 'lucide-react';
import { AGENTS, type AgentId } from '../agents/registry';
import { useApp } from '../store/store';
import { PODE_FAZER, adicionarAoChat, conversar, marcarDesfeita } from '../services/agentchat';
import { desfazer } from '../services/acoesChat';
import { falar } from '../lib/voz';
import { VOZES_AGENTES } from '../lib/vozesAgentes';
import { friendlyError } from '../lib/ai';
import { cls } from '../lib/util';

const copiar = async (t: string) => { try { await copiarTexto(t); return true; } catch { return false; } };
import { MicButton } from './Voice';
import { SpeakButton } from './SpeakButton';
import { Modal, toast } from './ui';
import { blobUrl } from '../lib/blobs';
import { go } from './router';

/** Miniatura da peça da Jesse dentro da conversa, com atalho para aprovar. */
function PecaNoChat({ id }: { id: string }) {
  const post = useApp((s) => s.posts.find((p) => p.id === id));
  const [url, setUrl] = useState<string>();
  useEffect(() => { let on = true; blobUrl(post?.renderKey).then((u) => on && setUrl(u)); return () => { on = false; }; }, [post?.renderKey]);
  if (!post) return null;
  const st = { rascunho: 'Esperando sua aprovação', aprovado: 'Arte aprovada', agendado: 'Publicação autorizada', publicado: 'Publicado' }[post.status];
  return (
    <div className="chat-peca">
      {url ? <img src={url} alt={post.altText} /> : <span className="spinner" />}
      <div className="col" style={{ gap: 4 }}>
        <b className="small">{post.headline}</b>
        <span className="xsmall muted">{st}{(post.versoes?.length ?? 0) > 1 ? ` · versão ${post.versoes![post.versoes!.length - 1].n}` : ''}</span>
        <button className="btn soft sm" onClick={() => go(`/agente/mac?post=${encodeURIComponent(post.id)}`)}>Abrir para aprovar</button>
      </div>
    </div>
  );
}

/** "a Jesse", "o Joe" — artigo certo para cada agente. */
export const artigo = (agent: AgentId) => (VOZES_AGENTES[agent].genero === 'feminina' ? 'a' : 'o');
export const comAgente = (agent: AgentId) => `${VOZES_AGENTES[agent].genero === 'feminina' ? 'a' : 'o'} ${AGENTS[agent].name}`;

const SUGESTOES: Record<AgentId, string[]> = {
  joe: [n('Joe, como foram as vendas hoje?'), 'Quem precisa de resposta?'],
  mac: [n('Jesse, cria um post da promoção de clareamento'), 'Quantos posts temos agendados?'],
  finn: [n('Milton, paguei 450 de internet hoje'), 'Como está o caixa este mês?'],
  op: [n('Lex, marca reunião com o contador amanhã às 10h'), 'O que tenho hoje?'],
  harvey: [n('Harvey, posso demitir no período de experiência?'), 'Algum documento vencendo?'],
  sherlock: [n('Sherlock, abre uma vaga de recepcionista'), 'Como está o processo seletivo?'],
  espiao: ['Que tipo de anúncio funciona no meu ramo?', 'Me dá uma ideia de anúncio'],
  hamilton: [n('Hamilton, quantas notas emitimos este mês?'), 'Tem nota com erro?'],
};

/** Conversa do dono com o agente: ele responde, faz o que foi pedido (com desfazer) e a resposta já sai falada. */
export function AgentChat({ agent, inicial }: { agent: AgentId; inicial?: string }) {
  const a = AGENTS[agent];
  const chat = useApp((s) => s.teamChat[agent]) ?? [];
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const fim = useRef<HTMLDivElement>(null);
  const enviado = useRef(false);

  const enviar = async (texto = q) => {
    const t = texto.trim();
    if (!t || busy) return;
    setQ('');
    const historico = useApp.getState().teamChat[agent] ?? [];
    adicionarAoChat(agent, 'user', t);
    setBusy(true);
    try {
      const r = await conversar(agent, t, historico);
      const m = adicionarAoChat(agent, 'assistant', r.texto, r.acoes);
      // a mesma resposta, exatamente, vira áudio (sem travar a conversa)
      void falar(agent, r.texto, m.id, { auto: true }).then((err) => err && toast.err(err));
    } catch (e) {
      const msg = friendlyError(e);
      adicionarAoChat(agent, 'assistant', `Não consegui responder agora: ${msg}`);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => { if (inicial && !enviado.current) { enviado.current = true; void enviar(inicial); } }, [inicial]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { fim.current?.scrollIntoView({ block: 'nearest' }); }, [chat.length, busy]);

  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="chat plain" style={{ minHeight: 180, maxHeight: '50vh', overflowY: 'auto' }}>
        {!chat.length && !busy && (
          <div className="bubble sys">
            Converse com {comAgente(agent)} como com um funcionário: conte, pergunte ou peça.
            {PODE_FAZER[agent] && <> Aqui {artigo(agent) === 'a' ? 'ela' : 'ele'} também consegue <b>{PODE_FAZER[agent]}</b>.</>}
            <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
              {SUGESTOES[agent].map((s) => <button key={s} className="chip chip-btn" onClick={() => void enviar(s)}>{s}</button>)}
            </div>
          </div>
        )}
        {chat.map((m) => (
          <div key={m.id} className={cls('bubble', m.role === 'user' ? 'out' : 'in')} style={{ maxWidth: '88%' }}>
            {m.text}
            {!!m.acoes?.length && (
              <div className="col" style={{ gap: 6, marginTop: 8 }}>
                {m.acoes.map((ac) => (
                  <div key={`${ac.id}-${ac.rotulo}`} className="col" style={{ gap: 6 }}>
                    {ac.tipo === 'post' && !ac.desfeito && <PecaNoChat id={ac.id} />}
                    {(ac.tipo !== 'post' || ac.rotulo.startsWith('Arte:') || ac.desfeito) && (
                      <div className={cls('acao-chat', ac.desfeito && 'off')}>
                        <CheckCircle2 size={14} /> <span className="grow">{ac.rotulo}</span>
                        {ac.desfeito ? <span className="xsmall muted">desfeito</span> : (
                          <button className="btn ghost sm" onClick={() => { desfazer(ac); marcarDesfeita(agent, m.id, ac.id); toast.ok('Desfeito.'); }}><Undo2 size={13} /> Desfazer</button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            {m.role === 'assistant' && <div className="row end" style={{ marginTop: 4 }}><button type="button" className="icon-btn sm plain" style={{ width: 28, height: 28 }} aria-label="Copiar" title="Copiar" onClick={async () => ((await copiar(m.text)) ? toast.ok('Copiado.') : toast.err('Não consegui copiar. Segure o dedo no texto para selecionar.'))}><Copy size={14} /></button><SpeakButton agent={agent} text={m.text} id={m.id} /></div>}
          </div>
        ))}
        {busy && <div className="bubble in" style={{ opacity: 0.75 }}><Espera id={`conversa-${agent}`} segundos={agent === 'mac' ? 20 : 8} texto={`${a.name} está pensando`} curto /></div>}
        <div ref={fim} />
      </div>
      <div className="composer" style={{ marginTop: 0 }}>
        <MicButton size="sm" onResult={(r) => r.transcript && enviar(r.transcript)} />
        <textarea className="textarea grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Fale ou escreva para ${comAgente(agent)}…`}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void enviar(); } }} />
        <button className="icon-btn agent" style={{ width: 46, height: 46 }} onClick={() => void enviar()} disabled={busy || !q.trim()} aria-label="Enviar"><Send size={18} /></button>
      </div>
    </div>
  );
}

/** Botão do topo de cada agente: abre a conversa. */
export function AgentChatButton({ agent }: { agent: AgentId }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn glass" onClick={() => setOpen(true)}><MessagesSquare size={18} /> Conversar com {comAgente(agent)}</button>
      <Modal open={open} onClose={() => setOpen(false)} agent={agent} title={`Conversa com ${comAgente(agent)}`} wide>
        <AgentChat agent={agent} />
      </Modal>
    </>
  );
}
