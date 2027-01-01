import { Ic } from '../components/Ic';
import { n } from '../lib/nomes';
import { Smartphone, Laptop, Mic, Inbox, ShieldCheck, Plug, PlayCircle, MessagesSquare, Volume2, Sparkles, Wrench } from 'lucide-react';
import { FERRAMENTAS, type FerramentaId } from '../lib/ferramentas';
import { agentList, planoCliente, temFerramenta, type AgentId } from '../agents/registry';
import { AgentAvatar } from '../components/AgentAvatar';
import { MapaDasChaves, StepIllustration } from './Integrations';

const Section = ({ icon, title, children }: { icon: JSX.Element; title: string; children: React.ReactNode }) => (
  <div className="card">
    <div className="card-title"><h3 className="row" style={{ gap: 8 }}>{icon}{title}</h3></div>
    {children}
  </div>
);

const Steps = ({ items, color = '#111318' }: { items: { t: string; ui?: string }[]; color?: string }) => (
  <div className="col" style={{ gap: 12 }}>
    {items.map((s, i) => (
      <div key={i} className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
        <span className="step-num" style={{ background: color }}>{i + 1}</span>
        <p className="small text2 grow" style={{ paddingTop: 4 }}>{s.t}</p>
      </div>
    ))}
  </div>
);

const COMO: Record<FerramentaId, string> = {
  prospeccao: 'Diga quem você quer como cliente. O Sherlock procura, escreve e você aprova todas de uma vez.',
  gastos: 'Mande o extrato do banco (PDF, foto, OFX ou CSV). Aparece o que dá para cortar, com o pedido pronto para copiar.',
  avaliacoes: 'Cole o link do Google uma vez. Depois peça avaliações, mande o print para receber as respostas e imprima a plaquinha.',
  vitrine: 'Toque em Criar meu site e veja como ficou. Peça mudanças falando, coloque no ar e, se quiser, peça um endereço .com.br.',
  seguranca: 'Escreva o endereço de um site. O Sherlock mostra o que está errado, o risco e como arrumar, com a mensagem pronta para o técnico.',
  videos: 'Diga o assunto, leia o roteiro na tela e mande o vídeo sem editar. Você recebe um aviso quando for aprovado.',
  resultado: 'Veja quem fechou, as visitas no site, o que você cortou e as horas que ganhou no mês.',
};

export function Manual() {
  const ferramentas = FERRAMENTAS.filter((f) => temFerramenta(f.id));
  const plano = planoCliente();
  const tem = (...ids: AgentId[]) => !plano || ids.some((i) => plano.includes(i)); // cliente: só o que ele contratou
  return (
    <div className="page">
      <div className="topbar"><div><h1>Manual da CVS Facility</h1><div className="sub">Tudo o que você precisa saber para usar o app.</div></div></div>
      <div className="banner info" style={{ marginBottom: 16 }}><PlayCircle size={20} /><span className="small">A equipe CVS também envia vídeos explicando cada etapa. Este manual é o resumo para consultar a qualquer hora.</span></div>
      <div className="grid g2">
        <Section icon={<Smartphone size={18} />} title="Instalar no celular">
          <div className="grid g2" style={{ gap: 12 }}>
            <div>
              <b className="small">Android (Chrome)</b>
              <div className="mt8"><Steps items={[{ t: 'Abra o link da CVS Facility no Chrome.' }, { t: 'Toque no menu ⋮ (três pontinhos).' }, { t: 'Toque em "Instalar app" ou "Adicionar à tela inicial".' }]} /></div>
            </div>
            <div>
              <b className="small">iPhone (Safari)</b>
              <div className="mt8"><Steps items={[{ t: 'Abra o link no Safari.' }, { t: 'Toque em Compartilhar (quadrado com seta).' }, { t: 'Toque em "Adicionar à Tela de Início".' }]} /></div>
            </div>
          </div>
          <div className="mt12"><StepIllustration step={{ title: '', text: '', ui: 'Instalar app' }} n={3} color="#16A34A" /></div>
        </Section>
        <Section icon={<Laptop size={18} />} title="Instalar no notebook">
          <Steps items={[{ t: 'Abra o link no Google Chrome ou Microsoft Edge.' }, { t: 'Na barra de endereço, clique no ícone de instalar (monitor com seta) ou no menu › "Instalar CVS Facility".' }, { t: 'Pronto: o app abre em janela própria e aparece no menu Iniciar / Dock.' }]} />
          <div className="mt12"><StepIllustration step={{ title: '', text: '', ui: 'Instalar CVS Facility' }} n={2} color="#1E3A8A" /></div>
        </Section>
        <Section icon={<Mic size={18} />} title="Treinar os agentes por áudio">
          <Steps items={[
            { t: n('Abra o agente (ex.: Joe) e vá na aba "Treinar por áudio".') },
            { t: n('Toque no microfone e fale como se estivesse treinando um funcionário: "Joe, você tem que atender assim…".') },
            { t: 'Confira o texto que o agente entendeu, corrija se precisar e toque em "Ensinar".' },
            { t: 'Pronto: a instrução vale na hora. Você pode pausar, editar ou apagar quando quiser.' },
          ]} color="#8B5CF6" />
        </Section>
        {tem('hamilton', 'sherlock') && <Section icon={<Inbox size={18} />} title="Aprovações — você no controle">
          <p className="small text2">Tudo que sai em seu nome passa pela tela de Aprovações: notas fiscais (nos modos Manual e Supervisionado), mensagens para funcionários e envios importantes. Toque em Aprovar ou Recusar.</p>
          <p className="small text2 mt8">{n("O Hamilton começa no modo ")}<b>Manual</b>. Depois de aprovar as notas de teste, libera o <b>Automático</b>, e passa a emitir sozinho com um comando.</p>
        </Section>}
        {!plano && <Section icon={<MessagesSquare size={18} />} title="Conversar com a equipe">
          <Steps items={[
            { t: n('Toque em "Falar com a equipe" (ou no microfone do celular) e fale como falaria com um funcionário: "Lex, marca reunião com o contador amanhã às 10h".') },
            { t: 'O app entende para quem é e abre a conversa com aquele agente. Ele responde falando e, quando sabe, já faz o pedido.' },
            { t: 'O que foi feito aparece num quadradinho verde com o botão "Desfazer" — nada fica sem você ver.' },
            { t: 'Na página de cada agente, o botão "Conversar com…" abre a mesma conversa.' },
          ]} color="#16A34A" />
        </Section>}
        {!plano && <Section icon={<Mic size={18} />} title="Explique como é a sua empresa (3 minutos)">
          <Steps items={[
            { t: 'Logo depois dos dados da empresa, o app mostra só um microfone. Fale à vontade, pelo menos 3 minutos, como se explicasse para um funcionário novo.' },
            { t: 'Enquanto você fala, aparecem lembretes do que falta: serviços e preços, como o WhatsApp deve funcionar, gastos fixos, horários, Instagram, equipe.' },
            { t: n('No fim, a equipe monta a configuração e você confere: o resumo que todos leem, as instruções de cada agente, o horário e os gastos fixos que o Milton vai lançar.') },
            { t: n('Pulou ou mudou algo? Ajustes › "Explique como é a sua empresa". O Hamilton fica de fora: as regras dele você define depois.') },
          ]} color="#111827" />
        </Section>}
        {tem('mac') && <Section icon={<Sparkles size={18} />} title={n("Jesse: artes do pedido à publicação")}>
          <Steps items={[
            { t: n('Na Jesse › Criar, diga o que precisa ("post de clareamento dental para a clínica"). Se quiser, anexe fotos e uma referência de inspiração.') },
            { t: 'Ela escolhe o estilo, cria a arte, revisa (texto, contraste, realismo) e mostra para você, perguntando se gostou.' },
            { t: 'Peça ajustes com as suas palavras ("fundo azul", "título: Sorria sem medo"): ela muda só isso e guarda as versões. "Gerar outra versão" faz outra composição.' },
            { t: '"Aprovar arte" não publica. Para publicar, toque em "Publicar no Instagram" e confirme. Sem Instagram conectado, use "Salvar imagem" no formato que quiser (PNG ou JPEG).' },
            { t: n('Em Marca › Memória visual: logo, cores, fontes, estilo e referências. A Jesse consulta tudo antes de criar.') },
          ]} color="#8B5CF6" />
        </Section>}
        {ferramentas.length > 0 && <Section icon={<Wrench size={18} />} title="Suas ferramentas">
          <div className="fe-lista">{ferramentas.map((f) => <a key={f.id} href={`#${f.rota}`} className="fe-linha" style={{ textDecoration: 'none', color: 'inherit' }}><span className="fe-mini" aria-hidden style={{ background: `${f.cor}16` }}><Ic e={f.emoji} /></span><span className="grow" style={{ minWidth: 0 }}><b>{f.nome}</b><small>{COMO[f.id]}</small></span></a>)}</div>
        </Section>}
        <Section icon={<Volume2 size={18} />} title="Vozes dos agentes">
          <p className="small text2">{n("Cada agente tem a sua voz. No computador, na primeira vez o app baixa cerca de 110 MB e depois fala sem custo. No celular, usa a voz do próprio celular, quando você toca em ouvir.")}</p>
          <p className="small text2 mt8">No player que aparece embaixo: ⏸ pausa, ■ para, ⌄ minimiza e ✕ fecha. Para silenciar tudo, use o alto-falante no topo ou Ajustes › Vozes e áudio.</p>
        </Section>
        {!planoCliente() && <div className="card span2">
          <div className="card-title"><h3 className="row" style={{ gap: 8 }}><Plug size={18} />Chaves das APIs — onde conseguir e onde colar</h3></div>
          <p className="small text2" style={{ marginBottom: 12 }}>Comece pela <b>chave API do cérebro</b> (os agentes passam a pensar). Depois, se quiser o WhatsApp, o Instagram e as notas funcionando sozinhos 24 h, crie o <b>servidor</b> e cole as outras chaves. Em Conexões, cada agente mostra o que falta ("Falta: chave API") e cada campo diz exatamente onde achar a chave.</p>
          <MapaDasChaves />
        </div>}
        <Section icon={<ShieldCheck size={18} />} title="Seus dados">
          <p className="small text2">Os dados da empresa, fotos, áudios e documentos ficam guardados neste aparelho (e no seu servidor, se você ligar a sincronização). Faça cópias de segurança em Ajustes › Exportar cópia. As chaves de WhatsApp, Instagram e notas vão só para o seu servidor, guardadas com criptografia — nunca ficam no celular.</p>
          <a href="#/privacidade" className="btn ghost sm mt12">Privacidade e LGPD</a>
        </Section>
      </div>
      <h3 className="mt24" style={{ fontSize: 17 }}>O que cada agente faz</h3>
      <div className="grid g2 mt12">
        {agentList().map((a) => (
          <a key={a.id} href={`#/agente/${a.id}`} className="card tight row" style={{ textDecoration: 'none', gap: 12, alignItems: 'flex-start' }}>
            <AgentAvatar id={a.id} size={44} />
            <div><b>{a.name} <span className="xsmall" style={{ color: a.color }}>· {a.role}</span></b><p className="small text2" style={{ marginTop: 2 }}>{a.description}</p></div>
          </a>
        ))}
      </div>
    </div>
  );
}
