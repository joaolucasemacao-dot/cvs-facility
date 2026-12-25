// O dono confere o que a equipe entendeu do áudio antes de salvar.
import { n as nm } from '../lib/nomes';
import { useState } from 'react';
import { Check } from 'lucide-react';
import { AGENTS, planoCliente } from '../agents/registry';
import { AgentAvatar } from './AgentAvatar';
import { Switch } from './ui';
import { AGENTES_CONFIG, aplicarConfiguracao, type Escolhas, type PropostaConfig } from '../services/configAudio';
import { FICHA } from '../lib/atendimento';
import { money } from '../lib/util';

const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export function RevisaoConfig({ proposta, segundos, onSalvo }: { proposta: PropostaConfig; segundos: number; onSalvo: (feito: string[]) => void }) {
  const [p, setP] = useState(proposta);
  const [e, setE] = useState<Escolhas>({ agentes: {}, despesas: [], horario: true });
  const agentes = AGENTES_CONFIG.filter((a) => p.agentes[a]);
  return (
    <div className="col" style={{ gap: 14 }}>
      <div>
        <h2 className="onboard-title">Sua equipe entendeu assim</h2>
        <p className="small text2 mt8">Confira e corrija o que precisar. {p.usouIA ? '' : 'Com a inteligência ligada, a equipe resume e organiza ainda melhor.'}</p>
      </div>
      <label className="field"><span>Como a empresa funciona {planoCliente()?.length === 1 ? `(o ${AGENTS[planoCliente()![0]].name} lê)` : '(todos os agentes leem)'}</span>
        <textarea className="textarea" style={{ minHeight: 110 }} value={p.resumo} onChange={(x) => setP({ ...p, resumo: x.target.value })} />
      </label>
      {(p.horario.abre || p.horario.dias?.length) && (
        <div className="row card tight" style={{ gap: 10 }}>
          <Switch on={e.horario} onChange={(v) => setE({ ...e, horario: v })} label="Usar horário" />
          <span className="small grow">Horário: <b>{p.horario.abre && p.horario.fecha ? `${p.horario.abre} às ${p.horario.fecha}` : 'não falou'}</b>{p.horario.dias?.length ? `, ${p.horario.dias.map((d) => DIAS[d]).join(', ')}` : ''}</span>
        </div>
      )}
      {(p.nome || p.endereco || p.tom || p.emojis !== null || p.duracao > 0 || p.preco) ? <div className="card tight col" style={{ gap: 10 }}>
        <b className="small">🗣️ O que mais entendi</b>
        {p.nome && <label className="field"><span>Nome da empresa</span><input className="input" value={p.nome} onChange={(x) => setP({ ...p, nome: x.target.value })} /></label>}
        {p.endereco && <label className="field"><span>Endereço</span><input className="input" value={p.endereco} onChange={(x) => setP({ ...p, endereco: x.target.value })} /></label>}
        <div className="row wrap" style={{ gap: 6 }}>
          {p.tom && <button type="button" className="chip" onClick={() => setP({ ...p, tom: '' })}>Jeito {p.tom === 'amigo' ? 'amigável' : p.tom} ✕</button>}
          {p.emojis !== null && <button type="button" className="chip" onClick={() => setP({ ...p, emojis: null })}>{p.emojis ? 'Com emoji' : 'Sem emoji'} ✕</button>}
          {p.duracao > 0 && <button type="button" className="chip" onClick={() => setP({ ...p, duracao: 0 })}>Cada horário: {p.duracao} min ✕</button>}
          {p.preco && <button type="button" className="chip" onClick={() => setP({ ...p, preco: '' })}>{p.preco === 'falar' ? 'Pode falar o preço' : p.preco === 'ideia' ? 'Só dá uma ideia do preço' : 'Não fala preço'} ✕</button>}
        </div>
      </div> : null}
      {p.faq.length > 0 && <div className="card tight col" style={{ gap: 8 }}><b className="small">💬 Respostas certas</b>{p.faq.map((q, i) => <label key={i} className="field"><span>{q.pergunta}</span><textarea className="textarea" style={{ minHeight: 56 }} value={q.resposta} onChange={(x) => setP({ ...p, faq: p.faq.map((y, j) => (j === i ? { ...y, resposta: x.target.value } : y)) })} /></label>)}</div>}
      {FICHA.some((f) => p.ficha[f.id]) && <div className="card tight col" style={{ gap: 10 }}>
        <b className="small">📖 Ficha da empresa (é daqui que saem as respostas)</b>
        {FICHA.filter((f) => p.ficha[f.id]).map((f) => <label key={f.id} className="field"><span>{f.emoji} {f.titulo}</span><textarea className="textarea" style={{ minHeight: 64 }} value={p.ficha[f.id]} onChange={(x) => setP({ ...p, ficha: { ...p.ficha, [f.id]: x.target.value } })} /></label>)}
      </div>}
      {agentes.map((a) => (
        <div key={a} className="card tight col" style={{ gap: 8 }}>
          <div className="row" style={{ gap: 10 }}>
            <AgentAvatar id={a} size={34} />
            <b className="small grow">{AGENTS[a].name} · {AGENTS[a].role}</b>
            <Switch on={e.agentes[a] !== false} onChange={(v) => setE({ ...e, agentes: { ...e.agentes, [a]: v } })} label={`Ensinar ${AGENTS[a].name}`} />
          </div>
          <textarea className="textarea" style={{ minHeight: 80, opacity: e.agentes[a] === false ? 0.5 : 1 }} value={p.agentes[a]} onChange={(x) => setP({ ...p, agentes: { ...p.agentes, [a]: x.target.value } })} />
        </div>
      ))}
      {p.despesas.length > 0 && (
        <div className="card tight col" style={{ gap: 6 }}>
          <div className="row" style={{ gap: 10 }}><AgentAvatar id="finn" size={34} /><b className="small">{nm("Gastos fixos que o Milton vai lançar (todo mês)")}</b></div>
          {p.despesas.map((d, i) => (
            <label key={i} className="row small" style={{ gap: 8 }}>
              <input type="checkbox" checked={e.despesas[i] !== false} onChange={(x) => { const n = [...e.despesas]; n[i] = x.target.checked; setE({ ...e, despesas: n }); }} />
              <span className="grow">{d.descricao}{d.dia_vencimento ? ` · dia ${d.dia_vencimento}` : ''}</span><b className="num">{money(d.valor)}</b>
            </label>
          ))}
        </div>
      )}
      {p.pendencias.length > 0 && (
        <div className="card tight">
          <b className="small">Ficou faltando (responda depois, gravando um áudio para o agente)</b>
          <ul className="small text2" style={{ margin: '6px 0 0', paddingLeft: 18 }}>{p.pendencias.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      )}
      {(!planoCliente() || planoCliente()!.includes('hamilton')) && <p className="xsmall muted">{nm("O Hamilton (notas fiscais) não foi configurado: as regras dele você define depois.")}</p>}
      <button className="btn primary" onClick={() => onSalvo(aplicarConfiguracao(p, e, segundos))}><Check size={16} /> Salvar a configuração da equipe</button>
    </div>
  );
}
