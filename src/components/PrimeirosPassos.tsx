// "Para o Joe começar" no início do cliente: o que falta, em ordem, com o próximo passo em destaque.
// Passo concluído = aviso de parabéns (uma vez só, guardado no aparelho).
import { useEffect } from 'react';
import { ArrowRight, Check, ChevronRight } from 'lucide-react';
import { useApp } from '../store/store';
import { planoCliente } from '../agents/registry';
import { connectorFeatures } from '../services/connector';
import { irParaConexao } from '../services/integrations';
import { instalado } from './InstalarApp';
import { AgentAvatar } from './AgentAvatar';
import { toast } from './ui';
import { chave } from '../lib/espaco';
import { cls } from '../lib/util';

interface Missao { id: string; emoji: string; titulo: string; dica: string; ok: boolean; ir: () => void; opcional?: boolean }
const GUARDADO = chave('cvs-missoes-feitas');

/** whats: o WhatsApp está mesmo atendendo (conectado e com mensagem chegando), não só com as chaves coladas. */
export function PrimeirosPassos({ whats }: { whats?: boolean }) {
  const treinado = useApp((s) => (s.training.joe ?? []).some((t) => t.active));
  const testou = useApp((s) => s.conversations.some((c) => c.channel === 'simulacao' && c.messages.filter((m) => m.from === 'agente').length > 0));
  const produtos = useApp((s) => s.produtos.length);
  useApp((s) => s.integrations.connector?.info?.checkedAt); // atualiza quando o servidor responde
  const plano = planoCliente();
  const f = connectorFeatures();
  const notif = typeof Notification !== 'undefined' && Notification.permission === 'granted';
  const ir = (h: string) => () => { window.location.hash = h; };
  const missoes: Missao[] = [
    { id: 'ensinar', emoji: '🎙️', titulo: 'Ensine o Joe', dica: 'Um áudio contando como a sua empresa funciona.', ok: treinado, ir: ir('#/agente/joe') },
    { id: 'testar', emoji: '💬', titulo: 'Teste o Joe', dica: 'Converse com ele como se fosse um cliente.', ok: testou, ir: ir('#/agente/joe') },
    { id: 'whatsapp', emoji: '📲', titulo: 'Conecte o WhatsApp', dica: 'Siga o passo a passo e o Joe começa a atender.', ok: whats ?? !!f?.whatsapp, ir: () => irParaConexao('whatsapp') },
    { id: 'produtos', emoji: '🛍️', titulo: 'Mostre seus produtos', dica: 'Cadastre fotos: o Joe manda a certa para o cliente.', ok: produtos > 0, ir: ir('#/agente/joe'), opcional: true },
    { id: 'avisos', emoji: '🔔', titulo: 'Ligue os avisos', dica: 'Saiba na hora quando o Joe fechar alguém.', ok: notif, ir: ir('#/'), opcional: true },
    { id: 'instalar', emoji: '📱', titulo: 'Instale o app', dica: 'Fica na tela do celular, como qualquer aplicativo.', ok: instalado(), ir: ir('#/'), opcional: true },
  ];
  const feitas = missoes.filter((m) => m.ok);
  const proxima = missoes.find((m) => !m.ok);
  const chaveFeitas = feitas.map((m) => m.id).join(',');

  // comemora missão nova (não na primeira vez que a tela abre)
  useEffect(() => {
    if (!plano?.includes('joe')) return;
    const antes = localStorage.getItem(GUARDADO);
    try { localStorage.setItem(GUARDADO, chaveFeitas); } catch { /* sem espaço */ }
    if (antes === null) return;
    const novas = feitas.filter((m) => !antes.split(',').includes(m.id));
    if (novas.length) {
      toast.ok(`✅ Pronto: ${novas[0].titulo}!`);
    }
  }, [chaveFeitas]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!plano || !plano.includes('joe')) return null; // só no app do cliente da revenda
  if (!proxima) return null; // tudo feito: o início fica limpo

  const obrigatorias = missoes.filter((m) => !m.opcional);
  const faltam = obrigatorias.filter((m) => !m.ok).length;
  return (
    <section className="missoes" aria-label="Para o Joe começar">
      <div className="missoes-topo">
        <AgentAvatar id="joe" size={46} />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="missoes-nivel">{faltam ? `${faltam === 1 ? 'Falta 1 passo' : `Faltam ${faltam} passos`} para eu ${whats ? 'atender ainda melhor' : 'começar'}` : 'Já estou trabalhando! Só uns extras:'}</div>
          <div className="missoes-xp" role="progressbar" aria-valuemin={0} aria-valuemax={missoes.length} aria-valuenow={feitas.length} aria-label="Quanto já está pronto"><span style={{ width: `${(feitas.length / missoes.length) * 100}%` }} /></div>
          <div className="xsmall muted">{feitas.length} de {missoes.length} prontos</div>
        </div>
      </div>

      <button className="missao-agora" onClick={proxima.ir}>
        <span className="missao-emoji grande">{proxima.emoji}</span>
        <span className="grow" style={{ minWidth: 0, textAlign: 'left' }}>
          <span className="missao-rotulo">Próximo passo{proxima.opcional ? ' · opcional' : ''}</span>
          <b>{proxima.titulo}</b>
          <span className="small">{proxima.dica}</span>
        </span>
        <span className="missao-play"><ArrowRight size={20} /></span>
      </button>

      <div className="missoes-lista">
        {missoes.filter((m) => m !== proxima).map((m) => (
          <button key={m.id} className={cls('missao', m.ok && 'ok')} onClick={m.ir} disabled={m.ok}>
            <span className="missao-emoji">{m.ok ? <Check size={16} /> : m.emoji}</span>
            <span className="grow" style={{ textAlign: 'left', minWidth: 0 }}><b className="small">{m.titulo}</b>{m.opcional && !m.ok && <span className="xsmall muted"> · opcional</span>}</span>
            {m.ok ? <span className="missao-xp ganho">feito</span> : <ChevronRight size={15} className="muted" />}
          </button>
        ))}
      </div>
    </section>
  );
}
