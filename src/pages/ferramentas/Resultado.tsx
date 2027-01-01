// Meu resultado: o que o mês trouxe, comparado com o anterior. Só número guardado de verdade; estimativa vem com a conta aberta.
import { Ic } from '../../components/Ic';
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { HeroiFerramenta } from '../../components/Ferramentas';
import { confirmDialog } from '../../components/ui';
import { AGENTS, temFerramenta, temNoPlano } from '../../agents/registry';
import { comparar, doMes, economizado, falaTempo, mesAnterior, MINUTOS, tempoPoupado } from '../../lib/resultado';
import { MONTHS, toYMD } from '../../lib/dates';
import { money } from '../../lib/util';
import { connectorConf } from '../../services/connector';
import { verProspeccao } from '../../services/prospeccao';
import { site, type SituacaoSite } from '../../services/site';
import { useApp } from '../../store/store';

export function useResultado() {
  const conversations = useApp((s) => s.conversations), posts = useApp((s) => s.posts), invoices = useApp((s) => s.invoices), economias = useApp((s) => s.economias), guardado = useApp((s) => s.joeGuardado);
  const mes = toYMD(new Date()).slice(0, 7);
  return { mes, economias, agora: doMes({ conversations, guardado }, mes), antes: doMes({ conversations, guardado }, mesAnterior(mes)), ...economizado(economias), calc: (emails = 0) => tempoPoupado({ conversations, posts, invoices, emails, guardado }, mes) };
}

export function ResultadoPage() {
  const { economias, porMes, total, calc, mes, agora, antes } = useResultado();
  const [pro, setPro] = useState({ escritos: 0, enviados: 0 }), [vit, setVit] = useState<SituacaoSite | null>(null);
  const temSite = useApp((s) => !!s.ferramentas.vitrine?.ligada) && temFerramenta('vitrine');
  useEffect(() => {
    if (!connectorConf()) return;
    if (temFerramenta('prospeccao')) void verProspeccao().then((s) => { if (s.exemplo) return; const c = s.buscas.flatMap((b) => b.contatos).filter((x) => (x.enviadoEm ?? '').startsWith(mes)); setPro({ escritos: c.filter((x) => x.texto).length, enviados: c.length }); }).catch(() => undefined);
    if (temSite) void site.ver().then(setVit).catch(() => undefined);
  }, [mes, temSite]);
  const t = calc(pro.escritos), de = MONTHS[Number(mesAnterior(mes).slice(5)) - 1], joe = temNoPlano('joe');
  const linhas = [
    joe && { e: '🤝', n: agora.fechados, t: agora.fechados === 1 ? 'pessoa fechou com você' : 'pessoas fecharam com você', c: comparar(agora.fechados, antes.fechados, de), href: '#/agente/joe' },
    joe && { e: '💬', n: agora.pessoas, t: `${agora.pessoas === 1 ? 'pessoa atendida' : 'pessoas atendidas'} pelo ${AGENTS.joe.name}`, c: comparar(agora.pessoas, antes.pessoas, de) },
    temFerramenta('prospeccao') && { e: '✉️', n: pro.enviados, t: pro.enviados === 1 ? 'empresa recebeu a sua mensagem' : 'empresas receberam a sua mensagem', c: '', href: '#/prospeccao' },
    vit && { e: '🌐', n: vit.mes.visitas, t: vit.mes.visitas === 1 ? 'visita no seu site' : 'visitas no seu site', c: comparar(vit.mes.visitas, vit.antes.visitas, de), href: '#/vitrine' },
    vit && { e: '👆', n: vit.mes.toques, t: vit.mes.toques === 1 ? 'toque no WhatsApp do site' : 'toques no WhatsApp do site', c: comparar(vit.mes.toques, vit.antes.toques, de) },
  ].filter((x): x is { e: string; n: number; t: string; c: string; href?: string } => !!x && x.n > 0);
  const apagar = async (id: string, nome: string) => { if (await confirmDialog(`Tirar "${nome}" da conta?`, { okLabel: 'Tirar' })) useApp.setState((s) => ({ economias: s.economias.filter((e) => e.id !== id) })); };
  const titulo = agora.fechados && joe ? `${agora.fechados} ${agora.fechados === 1 ? 'pessoa fechou' : 'pessoas fecharam'}!` : total ? `${money(total)} economizados` : linhas.length || t.minutos ? 'Olha o seu mês' : 'Vamos começar a contar';
  return (
    <div className="page fe">
      <HeroiFerramenta id="resultado" titulo={titulo} texto={linhas.length || total || t.minutos ? `Tudo o que aconteceu em ${MONTHS[Number(mes.slice(5)) - 1]}.` : 'Use as ferramentas e os números aparecem aqui.'} />
      {linhas.length > 0 && <section className="fe-cartao">{linhas.map((l) => { const c = <><span className="re-emoji" aria-hidden><Ic e={l.e} /></span><span className="grow"><b className="re-n">{l.n}</b> {l.t}{l.c && <small>{l.c}</small>}</span></>; return l.href ? <a key={l.t} className="re-linha" href={l.href}>{c}</a> : <div key={l.t} className="re-linha">{c}</div>; })}</section>}
      {t.itens.length > 0 && <section className="fe-cartao"><b className="fe-titulo">{falaTempo(t.minutos)} livres</b>
        {t.itens.map((i) => <div key={i.nome} className="fe-conta"><span aria-hidden><Ic e={i.emoji} /></span><span className="grow">{i.quantos} {i.nome}</span><b>{falaTempo(i.minutos)}</b></div>)}
        <details className="pr-ajuda"><summary>Como faço esta conta?</summary><p>É uma estimativa: {MINUTOS.resposta} min por resposta, {MINUTOS.arte} por arte, {MINUTOS.nota} por nota e {MINUTOS.email} por e-mail, se fosse uma pessoa fazendo.</p></details></section>}
      {economias.length > 0 && <section className="fe-cartao"><b className="fe-titulo">{porMes ? `${money(porMes)} a menos por mês` : 'O que você cortou'}</b>{economias.map((e) => <div key={e.id} className="fe-conta"><span className="grow">{e.titulo}</span><b>{money(e.valor)}{e.mensal && <small>/mês</small>}</b><button type="button" className="icon-btn plain" aria-label={`Tirar ${e.titulo}`} onClick={() => void apagar(e.id, e.titulo)}><X size={16} /></button></div>)}<div className="fe-conta"><span className="grow">Total até hoje</span><b>{money(total)}</b></div></section>}
      {temFerramenta('gastos') && <a className={linhas.length || total ? 'btn soft grande' : 'btn primary verde grande'} href="#/gastos">Procurar gastos para cortar</a>}
    </div>
  );
}
