import { Smartphone, Laptop, Mic, Inbox, ShieldCheck, Plug, PlayCircle } from 'lucide-react';
import { agentList } from '../agents/registry';
import { AgentAvatar } from '../components/AgentAvatar';
import { StepIllustration } from './Integrations';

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

export function Manual() {
  return (
    <div className="page">
      <div className="topbar"><div><h1>Manual da CVS Facility</h1><div className="sub">Tudo o que você precisa para colocar sua equipe de agentes para trabalhar.</div></div></div>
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
            { t: 'Abra o agente (ex.: Joe) e vá na aba "Treinar por áudio".' },
            { t: 'Toque no microfone e fale como se estivesse treinando um funcionário: "Joe, você tem que atender assim…".' },
            { t: 'Confira o texto que o agente entendeu, corrija se precisar e toque em "Ensinar".' },
            { t: 'Pronto: a instrução vale na hora. Você pode pausar, editar ou apagar quando quiser.' },
          ]} color="#8B5CF6" />
        </Section>
        <Section icon={<Inbox size={18} />} title="Aprovações — você no controle">
          <p className="small text2">Tudo que sai em seu nome passa pela tela de Aprovações: notas fiscais (nos modos Manual e Supervisionado), mensagens para funcionários e envios importantes. Toque em Aprovar ou Recusar.</p>
          <p className="small text2 mt8">O Hamilton começa no modo <b>Manual</b>. Depois de aprovar as notas de teste, libera o <b>Automático</b>, e passa a emitir sozinho com um comando.</p>
        </Section>
        <Section icon={<Plug size={18} />} title="Conectar as APIs">
          <Steps items={[
            { t: 'Comece pelo "CVS Connector" — o servidor da empresa. Ele sincroniza celular e notebook e deixa o Joe atender 24 h.' },
            { t: 'No servidor, coloque a chave do Claude (cérebro dos agentes). Todos os aparelhos passam a usar.' },
            { t: 'Depois ligue o WhatsApp (Joe), o Instagram (Jesse) e o emissor de notas (Hamilton) — tudo pelo servidor.' },
            { t: 'Cada integração tem um manual lateral com o passo a passo e ilustrações.' },
          ]} color="#E5383B" />
          <a href="#/integracoes" className="btn ghost sm mt12">Abrir Integrações</a>
        </Section>
        <Section icon={<ShieldCheck size={18} />} title="Seus dados">
          <p className="small text2">Os dados da empresa, fotos, áudios e documentos ficam guardados neste aparelho. Faça cópias de segurança em Ajustes › Exportar dados. Chaves das APIs nunca saem do aparelho, exceto para falar com o próprio serviço.</p>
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
