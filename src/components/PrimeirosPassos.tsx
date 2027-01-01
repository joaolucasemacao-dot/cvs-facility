// "Para o Joe começar" no início do cliente: o que falta, em ordem, com o próximo passo em destaque.
// Passo concluído = aviso de parabéns (uma vez só, guardado no aparelho).
import { Ic } from './Ic';
import { n, gen } from '../lib/nomes';
import { useEffect } from 'react';
import { ArrowRight, Check, ChevronRight } from 'lucide-react';
import { useApp } from '../store/store';
import { AGENTS, nomesCom, planoCliente } from '../agents/registry';
import { connectorFeatures } from '../services/connector';
import { irParaConexao } from '../services/integrations';
import { AgentAvatar } from './AgentAvatar';
import { toast } from './ui';
import { chave } from '../lib/espaco';
import { cls } from '../lib/util';

interface Missao { id: string; emoji: string; titulo: string; dica: string; ok: boolean; ir: () => void; opcional?: boolean }
const GUARDADO = chave('cvs-missoes-feitas');

/** whats: o WhatsApp está mesmo atendendo (conectado e com mensagem chegando), não só com as chaves coladas. */
export function PrimeirosPassos({ whats }: { whats?: boolean }) {
  const treinado = useApp((s) => (planoCliente() ?? ['joe' as const]).some((a) => (s.training[a] ?? []).some((t) => t.active)));
  const logo = useApp((s) => !!s.brand.logoKey);
  const artes = useApp((s) => s.posts.length);
  const testou = useApp((s) => s.conversations.some((c) => c.channel === 'simulacao' && c.messages.filter((m) => m.from === 'agente').length > 0));
  const produtos = useApp((s) => s.produtos.length);
  useApp((s) => s.integrations.connector?.info?.checkedAt); // atualiza quando o servidor responde
  const plano = planoCliente();
  const f = connectorFeatures();
  const ir = (h: string) => () => { window.location.hash = h; };
  const joe = !plano || plano.includes('joe'), jesse = !!plano?.includes('mac'), varios = (plano?.length ?? 1) > 1;
  const eu = varios || !joe ? 'nós' : 'eu';
  const missoes: Missao[] = [
    { id: 'ensinar', emoji: '🎙️', titulo: varios ? 'Ensine a sua equipe' : `Ensine ${nomesCom(plano ?? ['joe'])}`, dica: 'Um áudio contando como a sua empresa funciona.', ok: treinado, ir: ir('#/ensinar') },
    { id: 'logo', emoji: '🖼️', titulo: 'Coloque a sua logo', dica: 'O aplicativo, o site e os e-mails ficam com a cara da sua empresa.', ok: logo, ir: ir('#/ajustes'), opcional: !varios },
    ...(!joe ? [] : [{ id: 'testar', emoji: '💬', titulo: n('Teste o Joe'), dica: `Converse com ${gen('joe', 'ele', 'ela')} como se fosse um cliente.`, ok: testou, ir: ir('#/agente/joe') },
    { id: 'whatsapp', emoji: '📲', titulo: 'Conecte o WhatsApp', dica: n('Siga o passo a passo e o Joe começa a atender.'), ok: whats ?? !!f?.whatsapp, ir: () => irParaConexao('whatsapp') }]),
    ...(jesse ? [{ id: 'arte', emoji: '🎨', titulo: 'Peça a primeira arte', dica: n('Diga para a Jesse o que quer divulgar.'), ok: artes > 0, ir: ir('#/agente/mac') },
      { id: 'instagram', emoji: '📸', titulo: 'Conecte o Instagram', dica: n('Para a Jesse publicar sozinha no horário certo.'), ok: !!f?.instagram, ir: () => irParaConexao('instagram'), opcional: true }] : []),
    ...(!joe ? [] : [{ id: 'produtos', emoji: '🛍️', titulo: 'Mostre seus produtos', dica: n('Cadastre fotos: o Joe manda a certa para o cliente.'), ok: produtos > 0, ir: ir('#/agente/joe'), opcional: true }]),
    // instalar o app e ligar os avisos têm o próprio cartão no início
  ];
  const feitas = missoes.filter((m) => m.ok);
  const proxima = missoes.find((m) => !m.ok);
  const chaveFeitas = feitas.map((m) => m.id).join(',');

  // comemora missão nova (não na primeira vez que a tela abre)
  useEffect(() => {
    if (!plano) return;
    const antes = localStorage.getItem(GUARDADO);
    try { localStorage.setItem(GUARDADO, chaveFeitas); } catch { /* sem espaço */ }
    if (antes === null) return;
    const novas = feitas.filter((m) => !antes.split(',').includes(m.id));
    if (novas.length) {
      const FEITO: Record<string, string> = { ensinar: 'Tudo anotado. Já sei como a sua empresa funciona.', logo: 'Logo colocada', testar: n('Joe testado'), whatsapp: 'WhatsApp conectado', arte: 'Primeira arte criada', instagram: 'Instagram conectado', produtos: 'Produtos cadastrados' };
      toast.ok(FEITO[novas[0].id] ?? 'Feito');
    }
  }, [chaveFeitas]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!plano) return null; // só no app do cliente da revenda
  if (!proxima) return null; // tudo feito: o início fica limpo

  const obrigatorias = missoes.filter((m) => !m.opcional);
  const faltam = obrigatorias.filter((m) => !m.ok).length;
  return (
    <section className="missoes" aria-label="Para começar">
      <div className="missoes-topo">
        <div className="pilha">{plano.slice(0, 3).map((a) => <span key={a} title={AGENTS[a].name}><AgentAvatar id={a} size={46} /></span>)}</div>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="missoes-nivel">{faltam ? `${faltam === 1 ? 'Falta 1 passo' : `Faltam ${faltam} passos`} ${eu === 'eu' ? `para eu ${whats ? 'atender ainda melhor' : 'começar'}` : varios ? 'para a sua equipe render mais' : 'para começar'}` : eu === 'eu' ? 'Já estou trabalhando! Só uns extras:' : 'Tudo funcionando! Só uns extras:'}</div>
          <div className="missoes-xp" role="progressbar" aria-valuemin={0} aria-valuemax={missoes.length} aria-valuenow={feitas.length} aria-label="Quanto já está pronto"><span style={{ width: `${(feitas.length / missoes.length) * 100}%` }} /></div>
          <div className="xsmall muted">{feitas.length} de {missoes.length} prontos</div>
        </div>
      </div>

      <button className="missao-agora" onClick={proxima.ir}>
        <span className="missao-emoji grande"><Ic e={proxima.emoji} /></span>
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
            <span className="missao-emoji">{m.ok ? <Check size={16} /> : <Ic e={m.emoji} s={18} />}</span>
            <span className="grow" style={{ textAlign: 'left', minWidth: 0 }}><b className="small">{m.titulo}</b>{m.opcional && !m.ok && <span className="xsmall muted"> · opcional</span>}</span>
            {m.ok ? <span className="missao-xp ganho">feito</span> : <ChevronRight size={15} className="muted" />}
          </button>
        ))}
      </div>
    </section>
  );
}
