// Início do cliente da revenda: tranquilo e direto. Recado do Joe com quem ele fechou desde a última visita,
// números do dia e do mês, e os recados (fechamentos e pedidos de ajuda).
import { n, gen } from '../lib/nomes';
import { useEffect, useMemo, useState } from 'react';
import { nowISO } from '../lib/util';
import { useWhats } from '../components/useWhats';
import { ChevronRight, MessageCircle, PartyPopper, Plug } from 'lucide-react';
import { useApp } from '../store/store';
import { AGENTS, AGENT_ORDER, nomesCom, planoCliente } from '../agents/registry';
import { AgentAvatar } from '../components/AgentAvatar';
import { PrimeirosPassos } from '../components/PrimeirosPassos';
import { InstalarApp } from '../components/InstalarApp';
import { AtivarNotificacoes } from '../components/AtivarNotificacoes';
import { connectorFeatures } from '../services/connector';
import { irParaConexao } from '../services/integrations';
import { chave } from '../lib/espaco';
import { timeAgo } from '../lib/dates';
import { quemProcura } from '../components/CenaBusca';
import { MedidorCreditos } from './Creditos';
import { soltarConfete } from '../components/Confete';

const VISTO = chave('cvs-visto-fechamentos');

const hojeYmd = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const nomes = (l: string[]) => (l.length <= 1 ? l.join('') : `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}`);

export function PainelCliente() {
  const company = useApp((s) => s.company);
  const activity = useApp((s) => s.activity);
  const conversas = useApp((s) => s.conversations);
  const [visto] = useState(() => localStorage.getItem(VISTO) ?? '');
  const fechamentos = useMemo(() => activity.filter((a) => a.tipo === 'fechamento'), [activity]);
  const novos = fechamentos.filter((a) => a.at > visto);
  const hoje = hojeYmd();
  const mes = hoje.slice(0, 7);
  const fechadosHoje = fechamentos.filter((a) => a.at.startsWith(hoje)).length;
  const fechadosMes = fechamentos.filter((a) => a.at.startsWith(mes)).length;
  const conversasHoje = conversas.filter((c) => c.channel !== 'simulacao' && c.messages.some((m) => m.from === 'cliente' && m.at.startsWith(hoje))).length;
  const plano = AGENT_ORDER.filter((a) => planoCliente()?.includes(a));
  const joe = plano.includes('joe'), jesse = plano.includes('mac');
  const posts = useApp((s) => s.posts);
  const paraAprovar = posts.filter((p) => p.status === 'rascunho').length;
  const artesMes = posts.filter((p) => p.createdAt.startsWith(mes)).length;
  const pedem = conversas.filter((c) => c.needsHuman);
  const { sit } = useWhats();
  const comChaves = sit ? sit.completo : !!connectorFeatures()?.whatsapp;
  // "atendendo" só depois que uma mensagem de verdade chegou: chave colada não é prova de que funciona
  const whats = comChaves && (!sit || !!sit.recebidaEm);
  const alerta = sit?.alerta ?? null;
  const nome = company.tradeName || company.name;

  // ao abrir: avisa quantos o Joe fechou desde a última visita, e marca como visto
  useEffect(() => {
    window.scrollTo(0, 0); // começa sempre do topo, com a mensagem do Joe à vista
    if (novos.length) soltarConfete();
    const t = setTimeout(() => { try { localStorage.setItem(VISTO, nowISO()); } catch { /* sem espaço */ } }, 3000);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps


  return (
    <div className="page painel-cliente">
      <div className="pc-topo">
        <div>
          <h1 className="pc-ola">Olá{nome ? `, ${nome}` : ''} 👋</h1>
          {joe && (<>
            {alerta
            ? <button className="pc-status falta" onClick={() => irParaConexao('whatsapp')}><Plug size={14} /> {alerta.titulo}</button>
            : whats
            ? <span className="pc-status ok"><span className="pc-ponto" />{n(" O Joe está atendendo o seu WhatsApp")}</span>
            : <button className="pc-status falta" onClick={() => irParaConexao('whatsapp')}><Plug size={14} /> {comChaves ? 'Falta só o teste: mande um "oi"' : n('Conecte o WhatsApp para o Joe começar')}</button>}
          </>)}
        </div>
      </div>

      <div className="pc-recado">
        <AgentAvatar id={joe ? 'joe' : plano[0] ?? 'joe'} size={52} />
        <div className="pc-balao">
          {!joe ? <><b>{paraAprovar ? `${paraAprovar === 1 ? '1 arte espera' : `${paraAprovar} artes esperam`} a sua aprovação.` : 'Tudo certo por aqui.'}</b><span>{plano.length > 1 ? `${nomesCom(plano, false)} estão à sua disposição.` : 'É só me chamar quando precisar.'}</span></> : <>
          {novos.length
            ? <><b>Enquanto você estava fora, fechei {novos.length} cliente{novos.length > 1 ? 's' : ''}! 🎉</b><span>{nomes(novos.slice(0, 5).map((a) => a.nome || 'um cliente'))}{novos.length > 5 ? ` e mais ${novos.length - 5}` : ''}.</span></>
            : fechadosHoje
              ? <><b>Hoje já fechei {fechadosHoje} cliente{fechadosHoje > 1 ? 's' : ''}. 💪</b><span>Sigo atendendo por aqui.</span></>
              : whats
                ? <><b>Tudo certo por aqui.</b><span>Estou atendendo o seu WhatsApp e te aviso quando fechar alguém.</span></>
                : <><b>Estou {gen('joe', 'pronto', 'pronta')} para começar!</b><span>{comChaves ? 'O WhatsApp já está ligado. Falta mandar um "oi" para testar.' : 'Falta só conectar o seu WhatsApp.'}</span></>}
          </>}
        </div>
      </div>

      <MedidorCreditos />

      <a className="pr-chamada" href="#/prospeccao"><img src={`./agents/${quemProcura()}-corpo.webp`} alt="" /><span className="grow"><b>Achar clientes novos</b><small>Procuro empresas e escrevo para cada uma</small></span><ChevronRight size={22} /></a>

      {plano.length > 1 && (
        <section className="pc-equipe" aria-label="Sua equipe">
          {plano.map((a) => (
            <a key={a} href={`#/agente/${a}`} style={{ background: `linear-gradient(150deg, ${AGENTS[a].soft}, #fff)`, borderColor: `color-mix(in srgb, ${AGENTS[a].color} 28%, transparent)` }}>
              <AgentAvatar id={a} size={50} />
              <span><b>{AGENTS[a].name}</b><small>{a === 'joe' ? (whats ? 'atendendo agora' : 'esperando o WhatsApp') : a === 'mac' ? (paraAprovar ? `${paraAprovar} para aprovar` : gen('mac', 'pronto para criar', 'pronta para criar')) : AGENTS[a].role}</small></span>
            </a>
          ))}
        </section>
      )}

      {!joe && jesse && <div className="pc-numeros"><div><span className="pc-emoji">🎨</span><span className="pc-n">{artesMes}</span><span>artes no mês</span></div><div><span className="pc-emoji">👀</span><span className="pc-n">{paraAprovar}</span><span>para aprovar</span></div><div><span className="pc-emoji">📸</span><span className="pc-n">{posts.filter((p) => p.status === 'publicado').length}</span><span>publicadas</span></div></div>}
      {joe && <div className="pc-numeros">
        <div><span className="pc-emoji">🎉</span><span className="pc-n">{fechadosHoje}</span><span>fechados hoje</span></div>
        <div><span className="pc-emoji">📈</span><span className="pc-n">{fechadosMes}</span><span>fechados no mês</span></div>
        <div><span className="pc-emoji">💬</span><span className="pc-n">{conversasHoje}</span><span>conversas hoje</span></div>
      </div>}

      {pedem.length > 0 && (
        <a className="pc-alerta" href="#/agente/joe"><MessageCircle size={18} /> <span className="grow">{pedem.length === 1 ? `${pedem[0].contactName} precisa de você` : `${pedem.length} conversas precisam de você`}</span><b>Ver</b></a>
      )}

      <InstalarApp />

      <PrimeirosPassos whats={whats} />

      {jesse && paraAprovar > 0 && joe && <a className="pc-alerta jesse" href="#/agente/mac"><span aria-hidden>🎨</span> <span className="grow">{paraAprovar === 1 ? n('Uma arte da Jesse espera') : n(`${paraAprovar} artes da Jesse esperam`)} a sua aprovação</span><b>Ver</b></a>}

      {joe && <section className="pc-lista">
        <h2><PartyPopper size={18} />{n(" Clientes que o Joe fechou")}</h2>
        {!fechamentos.length
          ? <p className="small muted">{n("Quando o Joe fechar com alguém, aparece aqui com o nome e o que foi combinado.")}</p>
          : fechamentos.slice(0, 20).map((a) => (
            <div key={a.id} className="pc-item">
              <AgentAvatar id="joe" size={32} />
              <div className="grow" style={{ minWidth: 0 }}><b className="small">{a.nome || 'Cliente'}</b><div className="xsmall muted ellipsis">{a.text.replace(/^Fechei com [^:.]+[:.]\s*/, '')}</div></div>
              <span className="xsmall muted">{timeAgo(a.at)}</span>
            </div>
          ))}
      </section>}

      <AtivarNotificacoes />
    </div>
  );
}

