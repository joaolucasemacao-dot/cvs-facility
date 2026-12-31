// Ajustes da revenda: só o que ela usa. O resto (agentes próprios, equipe, dados) fica um toque adiante.
import type { ReactNode } from 'react';
import { BookOpen, ChevronRight, LogOut, Settings, Users, Wallet } from 'lucide-react';
import { useApp } from '../../store/store';
import { confirmDialog } from '../../components/ui';

export function AjustesRevenda() {
  const linha = (href: string, icone: ReactNode, titulo: string, diz: string) => <a key={href} href={href} className="aj-linha">{icone}<span><b>{titulo}</b><small>{diz}</small></span><ChevronRight size={18} /></a>;
  const sair = async () => {
    if (!await confirmDialog('Sair do painel neste aparelho? As empresas continuam funcionando. Para voltar, use o seu link ou a senha do painel.', { okLabel: 'Sair' })) return;
    useApp.getState().setIntegration('connector', { status: 'desconectado', fields: {}, info: undefined, lastError: undefined });
    window.location.hash = '#/painel';
  };
  return (
    <div className="page painel-vendas">
      <header className="pe-topo"><div className="grow"><h1>Ajustes</h1><p>Do seu painel.</p></div></header>
      <div className="aj-lista">
        {linha('#/dono', <Wallet size={20} />, 'Custos e lucro', 'Quanto cada empresa gasta e quanto sobra')}
        {linha('#/meus-agentes', <Users size={20} />, 'Meus agentes', 'Para testar ou usar na sua própria empresa')}
        {linha('#/manual', <BookOpen size={20} />, 'Manual', 'Como cada parte funciona')}
        {linha('#/ajustes-avancados', <Settings size={20} />, 'Mais ajustes', 'Dados da sua empresa, acessos e cópia de segurança')}
        <button type="button" className="aj-linha" onClick={() => void sair()}><LogOut size={20} /><span><b>Sair deste aparelho</b><small>As empresas continuam funcionando</small></span></button>
      </div>
    </div>
  );
}
