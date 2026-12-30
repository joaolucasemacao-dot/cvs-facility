// O dono confere o que a equipe entendeu do áudio antes de salvar.
import { n as nm } from '../lib/nomes';
import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { AGENTS, planoCliente, temFerramenta, temNoPlano } from '../agents/registry';
import { AgentAvatar } from './AgentAvatar';
import { Switch } from './ui';
import { AGENTES_CONFIG, aplicarConfiguracao, type Escolhas, type PropostaConfig } from '../services/configAudio';
import { FICHA } from '../lib/atendimento';
import { money } from '../lib/util';
import { UFS } from '../lib/anuncios';
import { lerChavePix } from '../lib/pix';

const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export function RevisaoConfig({ proposta, segundos, onSalvo }: { proposta: PropostaConfig; segundos: number; onSalvo: (feito: string[]) => void }) {
  const [p, setP] = useState(proposta);
  const [e, setE] = useState<Escolhas>({ agentes: {}, despesas: [], horario: true });
  const dado = (d: Partial<PropostaConfig['dados']>) => setP({ ...p, dados: { ...p.dados, ...d } });
  const agentes = AGENTES_CONFIG.filter((a) => p.agentes[a]);
  return (
    <div className="col" style={{ gap: 14 }}>
      <div>
        <h2 className="onboard-title">Sua equipe entendeu assim</h2>
        <p className="small text2 mt8">Confira e corrija o que precisar. {p.usouIA ? '' : 'Com a inteligência ligada, a equipe resume e organiza ainda melhor.'}</p>
      </div>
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
      <div className="card tight col" style={{ gap: 10 }}>
        <b className="small">🧰 Para as ferramentas funcionarem</b>
        <div className="fe-dois"><label className="field"><span>Cidade</span><input className="input" maxLength={60} value={p.dados.cidade} onChange={(x) => dado({ cidade: x.target.value })} placeholder="Ex.: Santos" /></label>
          <label className="field"><span>Estado</span><select className="select" value={p.dados.uf} onChange={(x) => dado({ uf: x.target.value })}><option value="">Escolher</option>{Object.keys(UFS).map((u) => <option key={u}>{u}</option>)}</select></label></div>
        <label className="field"><span>WhatsApp da empresa</span><input className="input" type="tel" inputMode="tel" maxLength={20} value={p.dados.telefone} onChange={(x) => dado({ telefone: x.target.value })} placeholder="DDD + número" /></label>
        <label className="field"><span>Instagram</span><input className="input" autoCapitalize="none" maxLength={31} value={p.dados.instagram} onChange={(x) => dado({ instagram: x.target.value.trim() })} placeholder="@suaempresa" /></label>
        {temFerramenta('cobrar') && <label className="field"><span>Chave Pix</span><input className="input" autoCapitalize="none" maxLength={80} value={p.dados.pix} onChange={(x) => dado({ pix: x.target.value })} placeholder="CPF, CNPJ, celular ou e-mail" />{p.dados.pix && !lerChavePix(p.dados.pix) && <small className="falta">Não reconheci esta chave. Confira.</small>}</label>}
        {p.dados.produtos.length > 0 && <div className="field"><span>Vão para o catálogo</span><div className="row wrap" style={{ gap: 6 }}>{p.dados.produtos.map((x) => <button type="button" key={x.nome} className="chip" onClick={() => dado({ produtos: p.dados.produtos.filter((y) => y !== x) })}>{x.nome} · {money(x.preco)} ✕</button>)}</div></div>}
        {p.dados.compras.length > 0 && <div className="field"><span>Compras do mês</span><div className="row wrap" style={{ gap: 6 }}>{p.dados.compras.map((x, i) => <button type="button" key={i} className="chip" onClick={() => dado({ compras: p.dados.compras.filter((y) => y !== x) })}>{x.item}{x.fornecedor && ` (${x.fornecedor})`} · {money(x.valor)} ✕</button>)}</div></div>}
      </div>
      <details className="rev-mais"><summary><span aria-hidden>📖</span><span className="grow"><b>O que a equipe vai falar da empresa</b><small>Resumo, preços e regras</small></span><ChevronDown size={19} /></summary><div className="col" style={{ gap: 12 }}>
      <label className="field"><span>Como a empresa funciona {planoCliente()?.length === 1 ? `(o ${AGENTS[planoCliente()![0]].name} lê)` : '(todos os agentes leem)'}</span>
        <textarea className="textarea" style={{ minHeight: 110 }} value={p.resumo} onChange={(x) => setP({ ...p, resumo: x.target.value })} />
      </label>
      {p.faq.length > 0 && <div className="card tight col" style={{ gap: 8 }}><b className="small">💬 Respostas certas</b>{p.faq.map((q, i) => <label key={i} className="field"><span>{q.pergunta}</span><textarea className="textarea" style={{ minHeight: 56 }} value={q.resposta} onChange={(x) => setP({ ...p, faq: p.faq.map((y, j) => (j === i ? { ...y, resposta: x.target.value } : y)) })} /></label>)}</div>}
      {FICHA.some((f) => p.ficha[f.id]) && <div className="card tight col" style={{ gap: 10 }}>
        <b className="small">📖 Ficha da empresa (é daqui que saem as respostas)</b>
        {FICHA.filter((f) => p.ficha[f.id]).map((f) => <label key={f.id} className="field"><span>{f.emoji} {f.titulo}</span><textarea className="textarea" style={{ minHeight: 64 }} value={p.ficha[f.id]} onChange={(x) => setP({ ...p, ficha: { ...p.ficha, [f.id]: x.target.value } })} /></label>)}
      </div>}
      </div></details>
      {agentes.length > 0 && <details className="rev-mais"><summary><span className="pilha" aria-hidden>{agentes.slice(0, 3).map((a) => <span key={a}><AgentAvatar id={a} size={30} /></span>)}</span><span className="grow"><b>{agentes.length === 1 ? `O que ${AGENTS[agentes[0]].name} aprendeu` : `O que cada um aprendeu (${agentes.length})`}</b></span><ChevronDown size={19} /></summary><div className="col" style={{ gap: 12 }}>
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
      </div></details>}
      {p.despesas.length > 0 && (
        <div className="card tight col" style={{ gap: 6 }}>
          <div className="row" style={{ gap: 10 }}>{temNoPlano('finn') && <AgentAvatar id="finn" size={34} />}<b className="small">{temNoPlano('finn') ? nm('Gastos fixos que o Milton vai lançar (todo mês)') : 'Gastos do mês, para ver o que dá para cortar'}</b></div>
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
      {p.agentes.hamilton && <p className="xsmall muted">{nm('O Hamilton guardou o que você disse. O imposto e o código do serviço continuam vindo do cadastro da empresa: confira com o seu contador.')}</p>}
      <button className="btn primary verde grande" onClick={() => onSalvo(aplicarConfiguracao(p, e, segundos))}><Check size={16} /> Está certo, salvar</button>
    </div>
  );
}
