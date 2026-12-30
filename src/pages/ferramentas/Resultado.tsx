// Meu resultado: dinheiro que deixou de sair e horas que a equipe poupou. Com a conta aberta para conferir.
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { HeroiFerramenta } from '../../components/Ferramentas';
import { confirmDialog } from '../../components/ui';
import { temFerramenta } from '../../agents/registry';
import { economizado, falaTempo, MINUTOS, tempoPoupado } from '../../lib/resultado';
import { MONTHS, toYMD } from '../../lib/dates';
import { money } from '../../lib/util';
import { connectorConf } from '../../services/connector';
import { verProspeccao } from '../../services/prospeccao';
import { useApp } from '../../store/store';

export function useResultado() {
  const conversations = useApp((s) => s.conversations), posts = useApp((s) => s.posts), invoices = useApp((s) => s.invoices), charges = useApp((s) => s.charges), economias = useApp((s) => s.economias);
  const mes = toYMD(new Date()).slice(0, 7);
  return { mes, economias, ...economizado(economias), calc: (emails = 0) => tempoPoupado({ conversations, posts, invoices, charges, emails }, mes) };
}

export function ResultadoPage() {
  const { economias, porMes, total, calc, mes } = useResultado();
  const [emails, setEmails] = useState(0);
  useEffect(() => { if (connectorConf() && temFerramenta('prospeccao')) void verProspeccao().then((s) => { if (!s.exemplo) setEmails(s.buscas.reduce((n, b) => n + b.contatos.filter((c) => c.texto && (c.enviadoEm ?? '').startsWith(mes)).length, 0)); }).catch(() => undefined); }, [mes]);
  const t = calc(emails);
  const apagar = async (id: string, nome: string) => { if (await confirmDialog(`Tirar "${nome}" da conta?`, { okLabel: 'Tirar' })) useApp.setState((s) => ({ economias: s.economias.filter((e) => e.id !== id) })); };
  return (
    <div className="page fe">
      <HeroiFerramenta id="resultado" titulo={total ? `${money(total)} economizados` : 'Vamos começar a contar'} texto={porMes ? `São ${money(porMes)} a menos por mês.` : 'Só entra na conta o que você confirmar.'} />
      <section className="fe-cartao"><b className="fe-titulo">⏰ {t.minutos ? `${falaTempo(t.minutos)} livres em ${MONTHS[new Date().getMonth()]}` : 'Tempo poupado'}</b>
        {t.itens.length ? t.itens.map((i) => <div key={i.nome} className="fe-conta"><span aria-hidden>{i.emoji}</span><span className="grow">{i.quantos} {i.nome}</span><b>{falaTempo(i.minutos)}</b></div>) : <p className="text2">Quando a equipe trabalhar por você, as horas aparecem aqui.</p>}
        {t.itens.length > 0 && <details className="pr-ajuda"><summary>Como faço esta conta?</summary><p>É uma estimativa: {MINUTOS.resposta} min por resposta, {MINUTOS.arte} por arte, {MINUTOS.nota} por nota, {MINUTOS.cobranca} por cobrança e {MINUTOS.email} por e-mail, se fosse uma pessoa fazendo.</p></details>}</section>
      {economias.length > 0 && <section className="fe-cartao"><b className="fe-titulo">💰 O que você cortou</b>{economias.map((e) => <div key={e.id} className="fe-conta"><span className="grow">{e.titulo}</span><b>{money(e.valor)}{e.mensal && <small>/mês</small>}</b><button type="button" className="icon-btn plain" aria-label={`Tirar ${e.titulo}`} onClick={() => void apagar(e.id, e.titulo)}><X size={16} /></button></div>)}</section>}
      {temFerramenta('gastos') && <a className="btn primary verde grande" href="#/gastos">Procurar mais gastos</a>}
      {!temFerramenta('gastos') && temFerramenta('fornecedores') && <a className="btn primary verde grande" href="#/fornecedores">Pagar menos nas compras</a>}
    </div>
  );
}
