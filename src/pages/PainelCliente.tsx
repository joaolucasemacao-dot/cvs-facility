// Início do cliente da revenda: tranquilo e direto. Recado do Joe com quem ele fechou desde a última visita,
// números do dia e do mês, e os recados (fechamentos e pedidos de ajuda).
import { veu } from '../lib/contraste';
import { Ic } from '../components/Ic';
import { n, gen } from '../lib/nomes';
import { useEffect, useMemo, useState } from 'react';
import { nowISO } from '../lib/util';
import { useWhats } from '../components/useWhats';
import { MessageCircle, PartyPopper } from 'lucide-react';
import { useApp } from '../store/store';
import { AGENTS, AGENT_ORDER, nomesCom, planoCliente, temFerramenta } from '../agents/registry';
import { AgentAvatar } from '../components/AgentAvatar';
import { PrimeirosPassos } from '../components/PrimeirosPassos';
import { InstalarApp } from '../components/InstalarApp';
import { AtivarNotificacoes } from '../components/AtivarNotificacoes';
import { connectorFeatures } from '../services/connector';
import { irParaConexao } from '../services/integrations';
import { chave } from '../lib/espaco';
import { diaDe, timeAgo } from '../lib/dates';
import { MedidorCreditos, useSaldo } from './Creditos';
import { nivelDe } from '../lib/creditos';
import { ChamadaProspeccao } from '../components/ChamadaProspeccao';
import { GradeFerramentas } from '../components/Ferramentas';
import { AtalhosJoe } from '../components/AtalhosJoe';
import { JaRendeu } from '../components/JaRendeu';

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
  const fechadosHoje = fechamentos.filter((a) => diaDe(a.at) === hoje).length;
  const fechadosMes = fechamentos.filter((a) => diaDe(a.at).startsWith(mes)).length;
  const conversasHoje = conversas.filter((c) => c.channel !== 'simulacao' && c.messages.some((m) => m.from === 'cliente' && diaDe(m.at) === hoje)).length;
  const plano = AGENT_ORDER.filter((a) => planoCliente()?.includes(a));
  const joe = plano.includes('joe'), jesse = plano.includes('mac');
  const lider = joe ? 'joe' : jesse ? 'mac' : plano[0] ?? 'joe';
  const saldo = useSaldo();
  const posts = useApp((s) => s.posts);
  const paraAprovar = posts.filter((p) => p.status === 'rascunho').length;
  const artesMes = posts.filter((p) => diaDe(p.createdAt).startsWith(mes)).length;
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
    const t = setTimeout(() => { try { localStorage.setItem(VISTO, nowISO()); } catch { /* sem espaço */ } }, 3000);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps


  return (
    <div className="page painel-cliente">
      <h1 className="pc-ola">Olá{nome ? `, ${nome}` : ''}</h1>

      <section className="pc-heroi" style={{ ['--cor' as string]: AGENTS[lider].tom ?? AGENTS[lider].color }}>
        <div className="pc-heroi-fala">
          <small>{joe ? (alerta ? alerta.titulo : whats ? <><i className="pc-ponto" /> Atendendo o seu WhatsApp</> : AGENTS.joe.name) : nomesCom(plano, false)}</small>
          <h2>{!joe ? (paraAprovar ? (paraAprovar === 1 ? '1 arte espera a sua aprovação' : `${paraAprovar} artes esperam a sua aprovação`) : lider === 'espiao' ? 'O que você quer vender mais?' : 'O que vamos criar hoje?')
            : novos.length ? `Fechei ${novos.length} cliente${novos.length > 1 ? 's' : ''} enquanto você estava fora!`
            : fechadosHoje ? `Hoje já fechei ${fechadosHoje} cliente${fechadosHoje > 1 ? 's' : ''}!`
            : whats ? 'Tudo certo por aqui' : `Estou ${gen('joe', 'pronto', 'pronta')} para começar`}</h2>
          <p>{!joe ? (paraAprovar ? 'Toque para ver como ficaram.' : lider === 'espiao' ? 'Eu procuro os anúncios mais vistos e te digo o que fazer.' : 'Peça uma arte e eu faço.')
            : novos.length ? `${nomes(novos.slice(0, 3).map((a) => a.nome || 'um cliente'))}${novos.length > 3 ? ` e mais ${novos.length - 3}` : ''}.`
            : alerta ? 'Preciso da sua ajuda para voltar a atender.' : whats ? 'Aviso você quando fechar com alguém.' : comChaves ? 'Falta só mandar um "oi" para testar.' : 'Falta só conectar o seu WhatsApp.'}</p>
          {joe && (alerta || !whats)
            ? <button className="btn white" onClick={() => irParaConexao('whatsapp')}>{alerta ? 'Resolver agora' : comChaves ? 'Fazer o teste' : 'Conectar WhatsApp'}</button>
            : <a className="btn white" href={`#/agente/${lider}`}>{joe ? 'Ver conversas' : paraAprovar ? 'Ver artes' : lider === 'espiao' ? 'Começar' : 'Criar agora'}</a>}
        </div>
        <img src={`./agents/${lider}-corpo.webp`} alt="" />
      </section>

      {pedem.length > 0 && (
        <a className="pc-alerta" href="#/agente/joe"><MessageCircle size={18} /> <span className="grow">{pedem.length === 1 ? `${pedem[0].contactName} precisa de você` : `${pedem.length} conversas precisam de você`}</span><b>Ver</b></a>
      )}

      {joe && <AtalhosJoe />}
      {temFerramenta('prospeccao') && <ChamadaProspeccao />}
      <GradeFerramentas />
      <JaRendeu />

      {saldo && nivelDe(saldo) !== 'ok' && <MedidorCreditos />}

      {plano.length > 1 && (
        <section className="pc-equipe" aria-label="Sua equipe">
          {plano.map((a) => (
            <a key={a} href={`#/agente/${a}`} style={{ background: `linear-gradient(150deg, ${AGENTS[a].soft}, #fff)`, borderColor: veu(AGENTS[a].color, 0.28) }}>
              <AgentAvatar id={a} size={50} />
              <span><b>{AGENTS[a].name}</b><small>{a === 'joe' ? (whats ? 'atendendo agora' : 'esperando o WhatsApp') : a === 'mac' ? (paraAprovar ? `${paraAprovar} para aprovar` : gen('mac', 'pronto para criar', 'pronta para criar')) : AGENTS[a].role}</small></span>
            </a>
          ))}
        </section>
      )}

      {!joe && jesse && <div className="pc-numeros"><div><span className="pc-n">{artesMes}</span><span>artes no mês</span></div><div><span className="pc-n">{paraAprovar}</span><span>para aprovar</span></div><div><span className="pc-n">{posts.filter((p) => p.status === 'publicado').length}</span><span>publicadas</span></div></div>}
      {joe && <div className="pc-numeros">
        <div><span className="pc-n">{fechadosHoje}</span><span>fechados hoje</span></div>
        <div><span className="pc-n">{fechadosMes}</span><span>fechados no mês</span></div>
        <div><span className="pc-n">{conversasHoje}</span><span>conversas hoje</span></div>
      </div>}

      <InstalarApp />

      <PrimeirosPassos whats={whats} />

      {jesse && paraAprovar > 0 && joe && <a className="pc-alerta jesse" href="#/agente/mac"><span aria-hidden><Ic e="🎨" /></span> <span className="grow">{paraAprovar === 1 ? n('Uma arte da Jesse espera') : n(`${paraAprovar} artes da Jesse esperam`)} a sua aprovação</span><b>Ver</b></a>}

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

