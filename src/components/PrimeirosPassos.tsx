// "Primeiros passos" no início: o que falta para o Joe trabalhar sozinho, em ordem, com o atalho de cada um.
import { ChevronRight, Rocket } from 'lucide-react';
import { useApp } from '../store/store';
import { planoCliente } from '../agents/registry';
import { connectorFeatures } from '../services/connector';
import { irParaConexao } from '../services/integrations';
import { instalado } from './InstalarApp';
import { cls } from '../lib/util';

interface Passo { titulo: string; dica: string; ok: boolean; ir: () => void; opcional?: boolean }

export function PrimeirosPassos() {
  const treinado = useApp((s) => (s.training.joe ?? []).some((t) => t.active));
  const testou = useApp((s) => s.conversations.some((c) => c.channel === 'simulacao' && c.messages.filter((m) => m.from === 'agente').length > 0));
  const produtos = useApp((s) => s.produtos.length);
  useApp((s) => s.integrations.connector?.info?.checkedAt); // atualiza quando o servidor responde
  const plano = planoCliente();
  if (!plano || !plano.includes('joe')) return null; // só no app do cliente da revenda
  const f = connectorFeatures();
  const notif = typeof Notification !== 'undefined' && Notification.permission === 'granted';
  const ir = (h: string) => () => { window.location.hash = h; };
  const passos: Passo[] = [
    { titulo: 'Ensine o Joe sobre a sua empresa', dica: 'Fale por áudio: o que vende, preços, horários e o jeito de atender.', ok: treinado, ir: ir('#/agente/joe') },
    { titulo: 'Converse com o Joe como se fosse um cliente', dica: 'Em Joe › Testar o Joe. Ajuste o que não ficar do seu jeito.', ok: testou, ir: ir('#/agente/joe') },
    { titulo: 'Conecte o seu WhatsApp Business', dica: 'Passo a passo com onde achar cada chave.', ok: !!f?.whatsapp, ir: () => irParaConexao('whatsapp') },
    { titulo: 'Conecte o Instagram', dica: 'Para o Joe responder o Direct e os comentários.', ok: !!f?.instagramDm, ir: () => irParaConexao('instagram'), opcional: true },
    { titulo: 'Cadastre seus produtos com fotos', dica: 'O Joe manda a foto certa quando o cliente pedir.', ok: produtos > 0, ir: ir('#/agente/joe'), opcional: true },
    { titulo: 'Ative os avisos no celular', dica: 'Saiba na hora quando o Joe marcar uma reunião.', ok: notif, ir: ir('#/'), opcional: true },
    { titulo: 'Instale o app', dica: 'Fica na tela inicial, como qualquer aplicativo.', ok: instalado(), ir: ir('#/'), opcional: true },
  ];
  const feitos = passos.filter((p) => p.ok).length;
  if (passos.filter((p) => !p.opcional).every((p) => p.ok) && feitos === passos.length) return null;
  return (
    <section className="passos-card" aria-label="Primeiros passos">
      <div className="row between"><b className="row" style={{ gap: 8 }}><Rocket size={18} /> Primeiros passos</b><span className="xsmall muted">{feitos} de {passos.length}</span></div>
      <div className="manual-barra" style={{ margin: '10px 0 0' }} aria-hidden="true"><span style={{ width: `${(feitos / passos.length) * 100}%`, background: 'var(--good)' }} /></div>
      <div className="passos-lista">
        {passos.map((p, i) => (
          <a key={p.titulo} href="#/" className={cls('passo-linha', p.ok && 'ok')} onClick={(e) => { e.preventDefault(); p.ir(); }}>
            <span className="bola">{p.ok ? '✓' : i + 1}</span>
            <div className="grow" style={{ minWidth: 0 }}><b className="small">{p.titulo}{p.opcional && <span className="xsmall muted"> · opcional</span>}</b><div className="xsmall muted">{p.dica}</div></div>
            {!p.ok && <ChevronRight size={16} className="muted" />}
          </a>
        ))}
      </div>
    </section>
  );
}
