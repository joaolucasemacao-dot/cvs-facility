// As empresas da revenda, para bater o olho: o que espera por você, a saúde do servidor e um cartão por empresa.
import { usePedidosNovos } from '../../services/pedidos';
import { useState } from 'react';
import { ChevronDown, ChevronRight, CircleCheck, KeyRound, MessageCircle, Pencil, Power, Sparkles, Zap } from 'lucide-react';
import { AGENTS, AGENT_ORDER, type AgentId } from '../../agents/registry';
import { AgentAvatar } from '../../components/AgentAvatar';
import { Ic } from '../../components/Ic';
import { Modal, Switch } from '../../components/ui';
import { FERRAMENTAS, type FerramentaId } from '../../lib/ferramentas';
import { nivelDe, numero, type Saldo } from '../../lib/creditos';
import { timeAgo } from '../../lib/dates';
import { cls, money } from '../../lib/util';
import type { PerfilResumo } from './Divulgar';
import type { SiteDoCliente } from './Sites';

export interface Saude { joeSeg: number | null; erros: number; alerta: string; ultimaMensagem: string | null }
export interface Servidor { ms: number; falhas: number; ligadoHa: number; memoriaMB: number }
export interface ClienteResumo {
  id: string; nome: string; empresa: string; ativo: boolean; agentes: AgentId[]; ferramentas: FerramentaId[]; conversas: number; perfil: PerfilResumo; canais: { whatsapp: boolean; instagram: boolean };
  consumo: { chamadas: number }; saldo: Saldo | null; pedido: { em: string; recado: string } | null; site?: SiteDoCliente; saude?: Saude; criadoEm: string;
}
export type Acao = 'creditos' | 'dominio' | 'ficha';
interface Pendente { id: string; de: string; acao: Acao; icone: string; titulo: string; texto: string; urgente: boolean }

/** tudo o que precisa da revenda, do mais importante para o menos */
export function pendencias(lista: ClienteResumo[]): Pendente[] {
  const l: Pendente[] = [];
  for (const c of lista) {
    if (!c.ativo) continue;
    const d = c.site?.dominio, por = (acao: Acao, icone: string, titulo: string, texto: string, urgente = false) => l.push({ id: `${c.id}-${icone}`, de: c.id, acao, icone, titulo, texto, urgente });
    if (d?.estado === 'avisou') por('dominio', '💰', `${c.nome} pagou ${money(d.preco)}`, `Confira o Pix do endereço ${d.nome}`, true);
    if (d?.estado === 'pago') por('dominio', '🌐', `Ligar ${d.nome}`, `${c.nome} já pagou. Falta comprar e ligar`, true);
    if (c.saude?.alerta) por('ficha', '⚠️', `${c.nome}: WhatsApp com problema`, c.saude.alerta, true);
    if (c.pedido) por('creditos', '⚡', `${c.nome} pediu créditos`, c.pedido.recado || 'Toque para liberar', true);
    else if (c.saldo && c.saldo.restam <= 0) por('creditos', '⚡', `${c.nome} ficou sem créditos`, 'Os agentes dela pararam', true);
    if (d?.estado === 'pedido') por('dominio', '🌐', `${c.nome} quer ${d.nome}`, d.semPix ? `Combine o pagamento de ${money(d.preco)}` : 'Ainda não pagou');
  }
  return l.sort((a, b) => Number(b.urgente) - Number(a.urgente));
}

export function EsperandoVoce({ lista, onAbrir }: { lista: ClienteResumo[]; onAbrir: (id: string, acao: Acao) => void }) {
  const l = pendencias(lista), videos = usePedidosNovos(true);
  if (!l.length && !videos) return <p className="pe-nada"><CircleCheck size={19} aria-hidden /> Nada esperando por você agora.</p>;
  return (
    <section aria-label="Esperando você"><h2 className="fe-titulo">Esperando você <span className="pe-conta">{l.length + (videos ? 1 : 0)}</span></h2>
      <div className="fe-lista">{videos > 0 && <a className="fe-linha" href="#/pedidos"><span className="fe-mini pe-agora" aria-hidden><Ic e="🎥" /></span><span className="grow"><b>{videos === 1 ? 'Chegou 1 vídeo' : `Chegaram ${videos} vídeos`}</b><small>Veja, aprove ou peça uma mudança</small></span><ChevronRight size={18} /></a>}{l.map((p) => <button type="button" key={p.id} className="fe-linha" onClick={() => onAbrir(p.de, p.acao)}><span className={cls('fe-mini', p.urgente && 'pe-agora')} aria-hidden><Ic e={p.icone} /></span><span className="grow"><b>{p.titulo}</b><small>{p.texto}</small></span><ChevronRight size={18} /></button>)}</div>
    </section>
  );
}

const seg = (n: number) => `${n.toFixed(1).replace('.', ',')} s`;
const ha = (min: number) => (min < 60 ? `${min} min` : min < 2880 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} dias`);
/** o servidor está bom? uma linha; os números só para quem tocar */
export function SaudeServidor({ s, ia, lista, viagem }: { s?: Servidor | null; ia: boolean; lista: ClienteResumo[]; viagem: number }) {
  const [abre, setAbre] = useState(false), tempos = lista.map((c) => c.saude?.joeSeg).filter((x): x is number => x != null), erros = lista.reduce((t, c) => t + (c.saude?.erros ?? 0), 0);
  const joe = tempos.length ? tempos.reduce((a, b) => a + b, 0) / tempos.length : null, lento = (s?.ms ?? 0) > 600 || viagem > 4000, ruim = (s?.falhas ?? 0) > 5;
  const estado = ruim ? ['alta', 'O servidor está com falhas'] : lento ? ['media', 'O servidor está lento'] : !ia ? ['media', 'Servidor bom, falta ligar a inteligência'] : ['ok', 'Tudo funcionando bem'];
  const linhas: [string, string][] = [['Internet até o servidor', seg(viagem / 1000)], ['Resposta do servidor', s?.ms ? `${s.ms} ms` : 'medindo'], ['Joe responde em média', joe ? seg(joe) : 'sem conversas ainda'], ['Falhas na última hora', String(s?.falhas ?? 0)], ['Erros nos apps, 24 h', String(erros)], ['Ligado há', ha(s?.ligadoHa ?? 0)]];
  return (
    <section className="ps-saude"><button type="button" aria-expanded={abre} onClick={() => setAbre(!abre)}><i className={cls('luz', estado[0])} aria-hidden /><span className="grow"><b>{estado[1]}</b>{joe !== null && <small>Joe responde em {seg(joe)}</small>}</span><ChevronDown size={18} className={cls(abre && 'virado')} /></button>
      {abre && <dl>{linhas.map(([n, v]) => <div key={n}><dt>{n}</dt><dd>{v}</dd></div>)}</dl>}
    </section>
  );
}

export const situacaoWhats = (c: ClienteResumo) => (!c.agentes.includes('joe') ? null : c.saude?.alerta ? ['alta', 'WhatsApp com problema'] : c.canais.whatsapp ? ['ok', c.saude?.joeSeg ? `Joe responde em ${seg(c.saude.joeSeg)}` : 'WhatsApp ligado'] : ['', 'WhatsApp não ligado']);
const oQueFaz = (c: ClienteResumo) => c.perfil.faz || c.perfil.segmento || 'Ainda não contou o que faz';
export function Creditos({ c }: { c: ClienteResumo }) {
  const s = c.saldo;
  if (!s) return <span className="ce-cred"><small><b>{numero(c.consumo.chamadas)}</b> respostas no mês, sem limite</small></span>;
  return <span className={cls('ce-cred', nivelDe(s))}><small><b>{numero(s.usados)}</b> de {numero(s.total)} créditos usados</small><span className="wa-medidor"><span style={{ width: `${Math.min(100, Math.max(1.5, (s.usados / s.total) * 100))}%` }} /></span></span>;
}

/** um cartão por empresa: o toque abre tudo; a chave liga e desliga na hora */
export function CartaoEmpresa({ c, onAbrir, onLigar }: { c: ClienteResumo; onAbrir: () => void; onLigar: (v: boolean) => void }) {
  const w = situacaoWhats(c);
  return (
    <article className={cls('ce', !c.ativo && 'desligada')}>
      <button type="button" className="ce-abre" onClick={onAbrir} aria-label={`Abrir ${c.nome}`}>
        <span className="ce-topo"><span className="ce-letra" aria-hidden>{c.nome.trim()[0]?.toUpperCase()}</span><span className="grow"><b>{c.nome}</b><small>{oQueFaz(c)}</small></span></span>
        {c.ativo ? <><Creditos c={c} />{w && <span className="ce-luz"><i className={cls('luz', w[0] || 'nada')} aria-hidden />{w[1]}</span>}</> : <span className="ce-luz"><i className="luz nada" aria-hidden />Desativada: app, Joe e site parados</span>}
      </button>
      <span className="ce-chave"><Switch on={c.ativo} onChange={onLigar} label={`${c.ativo ? 'Desativar' : 'Ativar'} ${c.nome}`} /></span>
    </article>
  );
}

/** tudo de uma empresa em uma folha só */
export function FichaEmpresa({ c, gasto, zap, onClose, on }: { c: ClienteResumo; gasto: string; zap: string; onClose: () => void; on: { creditos: () => void; carrossel: () => void; editar: () => void; resumo: () => void; acesso: () => void; dominio: () => void; ligar: (v: boolean) => void } }) {
  const d = c.site?.dominio, w = situacaoWhats(c), p = c.perfil, onde = [p.cidade, p.uf].filter(Boolean).join(', ');
  const Botao = ({ i, t, f }: { i: React.ReactNode; t: string; f: () => void }) => <button type="button" onClick={f}>{i}<span>{t}</span></button>;
  return (
    <Modal open onClose={onClose} title={c.nome} footer={c.ativo ? <a className="btn primary verde grande" href={zap} target="_blank" rel="noreferrer"><MessageCircle size={18} /> Enviar acesso no WhatsApp</a> : <button className="btn primary verde grande" onClick={() => on.ligar(true)}><Power size={18} /> Ativar de novo</button>}>
      <div className="col" style={{ gap: 14 }}>
        <button type="button" className="ce-faz" onClick={on.resumo}><span className="grow"><b>{oQueFaz(c)}</b>{onde && <small>{onde}</small>}{p.vende.length > 0 && <small>Vende: {p.vende.slice(0, 3).map((v) => v.split(' · ')[0]).join(', ')}</small>}</span><Pencil size={16} aria-label="Editar" /></button>
        <div className="ce-nums"><div><b>{numero(c.conversas)}</b><small>{c.conversas === 1 ? 'conversa' : 'conversas'}</small></div><div><b>{numero(p.fechados)}</b><small>{p.fechados === 1 ? 'venda fechada' : 'vendas fechadas'}</small></div><div><b>{gasto}</b><small>seu custo no mês</small></div></div>
        <button type="button" className="ce-linha" onClick={on.creditos}><Zap size={20} aria-hidden /><span className="grow"><Creditos c={c} /></span><em>Dar mais</em></button>
        {d && <button type="button" className="ce-linha" onClick={on.dominio}><Ic e="🌐" s={20} /><span className="grow"><b>{d.nome}</b><small>{d.estado === 'noar' ? 'No ar' : d.estado === 'pago' ? 'Pago: falta comprar e ligar' : d.estado === 'avisou' ? `Diz que pagou ${money(d.preco)}` : 'Pediu, ainda não pagou'}</small></span><ChevronRight size={18} /></button>}
        {w && <p className="ce-luz"><i className={cls('luz', w[0] || 'nada')} aria-hidden />{c.saude?.alerta || w[1]}{c.saude?.ultimaMensagem ? ` · última mensagem ${timeAgo(c.saude.ultimaMensagem)}` : ''}</p>}
        <div className="ce-acoes">{c.ativo && <><Botao i={<KeyRound size={20} />} t="Link e senha" f={on.acesso} /><Botao i={<Sparkles size={20} />} t="Carrossel" f={on.carrossel} /></>}<Botao i={<Pencil size={20} />} t="Mudar plano" f={on.editar} />{c.ativo && <Botao i={<Power size={20} />} t="Desativar" f={() => on.ligar(false)} />}</div>
        <p className="ce-plano"><span className="pilha">{AGENT_ORDER.filter((a) => c.agentes.includes(a)).slice(0, 8).map((a) => <span key={a} title={AGENTS[a].name}><AgentAvatar id={a} size={32} /></span>)}</span><small>{c.ferramentas.length ? FERRAMENTAS.filter((f) => c.ferramentas.includes(f.id)).map((f) => f.nome).join(', ') : 'Sem ferramentas'}</small></p>
      </div>
    </Modal>
  );
}
