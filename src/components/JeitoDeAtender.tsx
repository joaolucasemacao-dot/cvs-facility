// "Jeito de atender": o dono molda o atendente à empresa (nome, preço, objetivo, tom, ficha e respostas certas).
import { Ic } from './Ic';
import { useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { AGENTS, AGENT_ORDER, planoCliente, type AgentId } from '../agents/registry';
import { useApp } from '../store/store';
import { FICHA, faltaNaFicha, lerAtendimento, ordensDoDono, type ConfigAtendimento, type FichaId } from '../lib/atendimento';
import { limparNome, n, NOMES_PADRAO, nomeDe, type Genero, gen } from '../lib/nomes';
import { syncNow } from '../services/sync';
import { cls, uid } from '../lib/util';
import { AgentAvatar } from './AgentAvatar';
import { Switch, toast } from './ui';

/** Grava o nome e reabre o app: assim todas as telas (e o aviso no celular) já saem com o nome novo. */
export async function salvarNome(id: AgentId, nome: string, genero: Genero, reabrir = true) {
  const limpo = limparNome(nome) || NOMES_PADRAO[id].nome;
  const atual = nomeDe(useApp.getState().nomes, id);
  if (atual.nome === limpo && atual.genero === genero) return false;
  useApp.setState((s) => ({ nomes: { ...s.nomes, [id]: { nome: limpo, genero } } }));
  if (reabrir) { await Promise.race([syncNow().catch(() => undefined), new Promise((r) => setTimeout(r, 2500))]); window.location.reload(); }
  return true;
}

export function NomeDoAgente({ id, compacto, onSalvo }: { id: AgentId; compacto?: boolean; onSalvo?: () => void }) {
  const atual = nomeDe(useApp((s) => s.nomes), id);
  const [nome, setNome] = useState(atual.nome);
  const [gen, setGen] = useState<Genero>(atual.genero);
  const [busy, setBusy] = useState(false);
  const mudou = !!limparNome(nome) && (limparNome(nome) !== atual.nome || gen !== atual.genero);
  return (
    <div className="ja-nome">
      <AgentAvatar id={id} size={compacto ? 44 : 64} />
      <div className="grow" style={{ minWidth: 0 }}>
        <input className="input" value={nome} maxLength={24} onChange={(e) => setNome(e.target.value)} aria-label={`Nome de ${atual.nome}`} placeholder={NOMES_PADRAO[id].nome} />
        <div className="row mt8 wrap" style={{ gap: 6 }}>
          {(['a', 'o'] as Genero[]).map((g) => <button type="button" key={g} className={cls('chip', gen === g && 'agent')} onClick={() => setGen(g)} aria-pressed={gen === g}>{g} {limparNome(nome) || NOMES_PADRAO[id].nome}</button>)}
          {mudou && <button type="button" className="btn primary sm" disabled={busy} onClick={async () => { setBusy(true); toast.ok('Nome salvo. Atualizando o app…'); onSalvo?.(); await salvarNome(id, nome, gen); }}><Check size={14} /> Salvar nome</button>}
        </div>
      </div>
    </div>
  );
}

/** Ajustes: o nome de cada agente contratado */
export function NomesDaEquipe() {
  const ids = AGENT_ORDER.filter((a) => !planoCliente() || planoCliente()!.includes(a));
  return <div className="col" style={{ gap: 14 }}>{ids.map((a) => <div key={a}><small className="muted">{AGENTS[a].role}</small><NomeDoAgente id={a} compacto /></div>)}</div>;
}

function Opcoes<T extends string>({ valor, onChange, itens }: { valor: T; onChange: (v: T) => void; itens: { id: T; emoji: string; titulo: string; texto: string }[] }) {
  return (
    <div className="ja-opcoes" role="radiogroup">
      {itens.map((i) => <button type="button" key={i.id} role="radio" aria-checked={valor === i.id} className={cls(valor === i.id && 'sim')} onClick={() => onChange(i.id)}><span aria-hidden><Ic e={i.emoji} /></span><b>{i.titulo}</b><small>{i.texto}</small></button>)}
    </div>
  );
}

export function JeitoDeAtender({ onTestar }: { onTestar?: () => void }) {
  const bruto = useApp((s) => s.atendimento);
  const cfg = lerAtendimento(bruto);
  const treinos = useApp((s) => s.training.joe);
  const company = useApp((s) => s.company);
  const [aberta, setAberta] = useState<FichaId | null>(faltaNaFicha(cfg)[0]?.id ?? null);
  const [perg, setPerg] = useState('');
  const [resp, setResp] = useState('');
  // grava na hora: nada de "esqueci de salvar"
  const mudar = (p: Partial<ConfigAtendimento>) => useApp.setState({ atendimento: { ...lerAtendimento(useApp.getState().atendimento), ...p } });
  const ficha = (id: FichaId, t: string) => useApp.setState((s) => ({ atendimento: { ...s.atendimento, ficha: { ...s.atendimento.ficha, [id]: t } } }));
  const cheias = FICHA.filter((f) => cfg.ficha[f.id]).length;
  const o = ordensDoDono([...treinos.filter((t) => t.active).map((t) => t.transcript), company.sobre ?? '', cfg.ficha.funciona ?? '', cfg.ficha.regras ?? '']);
  const ordens = [...o.inicio.map((x) => `Começa as respostas com "${x}"`), ...o.fim.map((x) => `Fala "${x}" em toda resposta`), o.chamarDe && `Chama o cliente de "${o.chamarDe}"`, o.saudacao && `Cumprimenta com "${o.saudacao}"`].filter(Boolean) as string[];
  return (
    <div className="ja">
      <section className="card">
        <h3>Como vai se chamar?</h3>
        <p className="small text2 mt8">É com este nome que o seu cliente vai conversar.</p>
        <NomeDoAgente id="joe" />
      </section>

      <section className="card">
        <h3>Quando perguntarem o preço</h3>
        <Opcoes valor={cfg.preco} onChange={(preco) => mudar({ preco })} itens={[
          { id: 'falar', emoji: '🗣️', titulo: 'Fala o valor', texto: 'Diz o preço que está na ficha.' },
          { id: 'ideia', emoji: '🤏', titulo: 'Só dá uma ideia', texto: '"A partir de…" e o resto na conversa.' },
          { id: 'reuniao', emoji: '🤝', titulo: 'Deixa para a reunião', texto: 'Explica do que depende e não fala valor.' },
        ]} />
        <h3 className="mt16">O que você mais quer que aconteça?</h3>
        <Opcoes valor={cfg.objetivo} onChange={(objetivo) => mudar({ objetivo })} itens={[
          { id: 'agendar', emoji: '📅', titulo: 'Marcar horário', texto: 'Consulta, visita, reunião.' },
          { id: 'vender', emoji: '🛒', titulo: 'Fechar o pedido', texto: 'Ajuda a escolher e fecha na conversa.' },
          { id: 'informar', emoji: '💬', titulo: 'Tirar dúvidas', texto: 'Responde bem, sem empurrar nada.' },
        ]} />
        <h3 className="mt16">Jeito de falar</h3>
        <Opcoes valor={cfg.tom} onChange={(tom) => mudar({ tom })} itens={[
          { id: 'amigo', emoji: '😊', titulo: 'Próximo', texto: 'Simpático, como quem conhece a casa.' },
          { id: 'profissional', emoji: '👔', titulo: 'Profissional', texto: 'Cordial, sem gíria.' },
          { id: 'divertido', emoji: '😄', titulo: 'Descontraído', texto: 'Leve e bem-humorado.' },
        ]} />
        <div className="row mt16 wrap" style={{ gap: 14 }}>
          <label className="row small" style={{ gap: 8 }}><Switch on={cfg.emojis} onChange={(emojis) => mudar({ emojis })} label="Usar emojis" /> Usar emojis</label>
          {cfg.objetivo === 'agendar' && <label className="row small" style={{ gap: 8 }}>Cada horário dura <select className="select" style={{ width: 'auto' }} value={cfg.duracaoMin} onChange={(e) => mudar({ duracaoMin: Number(e.target.value) })}>{[...new Set([15, 30, 45, 60, 90, 120, 180, cfg.duracaoMin])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`}</option>)}</select></label>}
        </div>
      </section>

      <section className="card">
        <div className="row between"><h3>Ficha da sua empresa</h3><span className={cls('chip', cheias >= 5 && 'good')}>{cheias} de {FICHA.length}</span></div>
        <p className="small text2 mt8">Tudo o que estiver aqui vira resposta. O que não estiver, {gen('joe', 'ele', 'ela')} não inventa: chama você.</p>
        <div className="ja-ficha">
          {FICHA.map((f) => {
            const ok = !!cfg.ficha[f.id], ab = aberta === f.id;
            return (
              <div key={f.id} className={cls(ok && 'ok', ab && 'aberta')}>
                <button type="button" aria-expanded={ab} onClick={() => setAberta(ab ? null : f.id)}><span aria-hidden><Ic e={f.emoji} /></span><span className="grow"><b>{f.titulo}</b>{!ab && <small className="ellipsis">{ok ? cfg.ficha[f.id]!.split('\n')[0] : 'toque para contar'}</small>}</span>{ok ? <Check size={18} /> : <Plus size={18} />}</button>
                {ab && <textarea className="textarea" rows={4} value={bruto?.ficha?.[f.id] ?? ''} onChange={(e) => ficha(f.id, e.target.value)} placeholder={`Ex.: ${f.exemplo}`} aria-label={f.titulo} />}
              </div>
            );
          })}
        </div>
        {ordens.length > 0 && <div className="wa-dica mt16"><b>Ordens suas que {gen('joe', 'ele', 'ela')} vai cumprir:</b><ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{ordens.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      </section>

      <section className="card">
        <h3>Respostas certas</h3>
        <p className="small text2 mt8">Ensine a resposta de uma pergunta que sempre aparece. No teste, toque em <b>Corrigir</b> para criar uma daqui.</p>
        <div className="ja-faq">
          {cfg.faq.map((q) => <div key={q.id}><div className="grow"><b className="small">{q.pergunta}</b><p className="small text2">{q.resposta}</p></div><button type="button" className="icon-btn sm plain" aria-label={`Apagar: ${q.pergunta}`} onClick={() => mudar({ faq: cfg.faq.filter((x) => x.id !== q.id) })}><Trash2 size={15} /></button></div>)}
        </div>
        <input className="input mt8" value={perg} onChange={(e) => setPerg(e.target.value)} placeholder="Ex.: Vocês atendem criança?" aria-label="Pergunta do cliente" />
        <textarea className="textarea mt8" rows={2} value={resp} onChange={(e) => setResp(e.target.value)} placeholder="Resposta certa. Ex.: Sim, a partir de 3 anos." aria-label="Resposta certa" />
        <button type="button" className="btn soft mt8" disabled={!perg.trim() || !resp.trim()} onClick={() => { mudar({ faq: [{ id: uid('q_'), pergunta: perg.trim().slice(0, 300), resposta: resp.trim().slice(0, 1200) }, ...cfg.faq] }); setPerg(''); setResp(''); toast.ok('Aprendi. Pode testar.'); }}><Plus size={16} /> Ensinar esta resposta</button>
      </section>
      {onTestar && <button className="btn agent block" onClick={onTestar}>{n('Testar o Joe agora')}</button>}
    </div>
  );
}
