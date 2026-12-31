import { n } from '../lib/nomes';
import { ShieldCheck, Smartphone, Server, Globe, UserCheck, Trash2, Mail } from 'lucide-react';
import { useApp } from '../store/store';

const Block = ({ icon, title, children }: { icon: JSX.Element; title: string; children: React.ReactNode }) => (
  <div className="card">
    <div className="card-title"><h3 className="row" style={{ gap: 8 }}>{icon}{title}</h3></div>
    <div className="small text2 col" style={{ gap: 8, lineHeight: 1.65 }}>{children}</div>
  </div>
);

/** Política de privacidade (LGPD — Lei 13.709/2018). */
export function Privacy() {
  const c = useApp((s) => s.company);
  const name = c.tradeName || c.name || 'a empresa';
  const contact = c.email || c.phone || '(cadastre o e-mail da empresa em Ajustes)';
  return (
    <div className="page">
      <div className="topbar"><div><h1>Privacidade e LGPD</h1><div className="sub">Como a CVS Facility trata os dados — e o que {name} precisa saber como responsável por eles.</div></div></div>
      <div className="banner info" style={{ marginBottom: 16 }}><ShieldCheck size={20} /><span className="small">Na LGPD, <b>{name}</b> é a <b>controladora</b> dos dados de clientes, funcionários e candidatos que usa no app. A CVS Facility é a ferramenta que trata esses dados em nome dela, só para as finalidades abaixo.</span></div>
      <div className="grid g2">
        <Block icon={<Smartphone size={18} />} title="Onde os dados ficam">
          <p><b>No aparelho:</b> cadastros, lançamentos, conversas, fotos, áudios e documentos ficam guardados no próprio celular/notebook (armazenamento interno do app).</p>
          <p><b>No servidor da empresa (opcional):</b> com o CVS Connector, uma cópia fica no servidor contratado pela própria empresa, para sincronizar aparelhos e atender o WhatsApp 24 h. O acesso exige o token do servidor.</p>
          <p>A CVS Facility não vende, não compartilha e não usa os dados para publicidade.</p>
        </Block>
        <Block icon={<Globe size={18} />} title="Serviços de terceiros (só quando você conecta)">
          <p><b>Anthropic (Claude):</b> recebe o texto, as fotos e os documentos que um agente precisa analisar naquele momento. Pela política comercial da Anthropic, dados enviados pela API não são usados para treinar modelos.</p>
          <p><b>Meta (WhatsApp e Instagram):</b> mensagens e publicações passam pela Meta, conforme os termos do WhatsApp Business e do Instagram.</p>
          <p><b>Seu site:</b> o app conta só quantas visitas e quantos toques no WhatsApp o site recebeu por dia. Não guarda quem visitou e não usa cookies.</p>
          <p><b>Extrato e prints:</b> OFX e CSV são lidos no aparelho. PDF, fotos de extrato e prints de avaliações vão para o Claude ler e não ficam guardados no app: fica só a lista de gastos para cortar e as avaliações.</p>
          <p><b>Cibersegurança:</b> para verificar um site, o servidor abre a página como um visitante comum e confere o que é público. Endereços reservados, como /admin, só são testados depois que você prova ser dono do site. Nenhuma senha, CPF ou arquivo encontrado é guardado: o relatório mostra só onde está o problema.</p>
          <p><b>Prospecção (Google, OpenStreetMap e cadastro aberto do CNPJ):</b> a busca usa só e-mails que as próprias empresas divulgam no site ou no mapa público. Se você entrar com o Google, o app recebe só a permissão de enviar e-mails e de saber o seu endereço: não lê a sua caixa de entrada, não usa esses dados para mais nada e apaga a permissão quando você desliga. As mensagens saem pelo seu Gmail, com a opção de não receber mais. O banner que você escolher fica guardado no servidor até você tirar. A senha de app fica protegida no servidor e você pode apagar quando quiser.</p>
          <p><b>Google Maps:</b> a busca de clientes passa pelo Google. Nome, telefone e endereço dos lugares não ficam guardados: só o código de quem você já chamou.</p>
          <p><b>Cobranças e lembretes:</b> o nome, o valor e o horário vão na mensagem pelo WhatsApp oficial, só para o número cadastrado.</p>
          <p><b>Espião:</b> procura só anúncios públicos que estão no ar. Para isso, só a palavra da busca vai para um serviço que lê a biblioteca pública de anúncios. O print ou vídeo que você manda vai para a inteligência analisar e não fica guardado: do vídeo, saem só algumas imagens e o que é falado.</p>
          <p><b>Imagens da Jesse (Muse, da Meta):</b> recebe só a descrição da arte que você pediu. Nenhuma conversa e nenhum dado de cliente.</p>
          <p><b>Minha página:</b> é pública. Mostra só o nome, a cidade, o contato, os horários e os produtos que você escolheu. Você tira do ar quando quiser.</p>
          <p><b>Focus NFe:</b> recebe os dados necessários para emitir as notas fiscais (prestador, tomador, serviço e valores) e guarda o certificado digital.</p>
          <p>Alguns desses serviços podem processar dados fora do Brasil (transferência internacional, art. 33 da LGPD).</p>
        </Block>
        <Block icon={<UserCheck size={18} />} title="Para que cada dado é usado">
          <p><b>Clientes:</b> atendimento no WhatsApp, agendamento e emissão de notas fiscais (execução de contrato e obrigação legal).</p>
          <p><b>Funcionários e candidatos:</b> recrutamento, comunicados e guarda de documentos trabalhistas (obrigação legal e execução de contrato).</p>
          <p><b>Finanças:</b> controle de caixa e cobranças da própria empresa.</p>
          <p>Boas práticas: avise os clientes que o atendimento no WhatsApp é feito com ajuda de um assistente virtual, e peça só os dados necessários.</p>
        </Block>
        <Block icon={<Trash2 size={18} />} title="Direitos dos titulares (art. 18)">
          <p>Clientes, funcionários e candidatos podem pedir: confirmação e acesso aos dados, correção, anonimização ou eliminação, portabilidade e informação sobre compartilhamento.</p>
          <p>{n("No app: edite ou exclua o cadastro na tela de cada agente, exporte uma cópia em Ajustes › Exportar, e apague tudo em Ajustes › Apagar tudo. Notas fiscais e documentos trabalhistas devem ser guardados pelo prazo legal (em geral, 5 anos).")}</p>
        </Block>
        <Block icon={<Server size={18} />} title="Segurança">
          <p>Chaves e tokens nunca são enviados a terceiros além do próprio serviço. Com o servidor, as chaves ficam só nele. As mensagens do WhatsApp são verificadas pela assinatura da Meta. O acesso ao servidor exige token e tem bloqueio contra tentativas repetidas.</p>
          <p>Use senha/biometria no celular e não compartilhe o token do servidor. Em caso de incidente de segurança, a empresa deve avisar a ANPD e os titulares afetados (art. 48).</p>
        </Block>
        <Block icon={<Mail size={18} />} title="Contato">
          <p>Pedidos sobre dados pessoais tratados por {name}: <b>{contact}</b>.</p>
          <p>Autoridade Nacional de Proteção de Dados: <a href="https://www.gov.br/anpd" target="_blank" rel="noreferrer">gov.br/anpd</a>.</p>
        </Block>
      </div>
    </div>
  );
}
