// Central de aprovações: tudo que tem impacto passa pelo dono antes de acontecer.
import { n } from '../lib/nomes';
import { getApp } from '../store/store';
import type { Approval } from '../store/types';
import { processBatch } from './hamilton';
import { deliver, msg } from './joe';
import { nowISO, waLink } from '../lib/util';
import { instagramReady, scheduleOnInstagram } from './instagram';

export interface DecisionResult {
  message: string;
  links?: { label: string; url: string }[];
}

export async function decide(a: Approval, approve: boolean): Promise<DecisionResult> {
  const app = getApp();
  if (a.status !== 'pendente') return { message: 'Este pedido já foi decidido.' };
  app.setApprovalStatus(a.id, approve ? 'aprovado' : 'recusado');
  if (!approve) {
    if (a.type === 'hamilton.emit') {
      for (const id of (a.payload.invoiceIds as string[]) ?? []) {
        const inv = getApp().invoices.find((i) => i.id === id);
        if (inv && inv.status === 'aguardando_aprovacao') {
          getApp().upsertInvoice({ ...inv, status: 'rascunho', history: [...inv.history, { at: nowISO(), text: 'Recusada pelo dono.' }] });
        }
      }
    }
    app.log(a.agent, `Você recusou: ${a.title}.`);
    return { message: 'Pedido recusado. Nada foi enviado.' };
  }
  switch (a.type) {
    case 'hamilton.emit': {
      const r = await processBatch((a.payload.invoiceIds as string[]) ?? [], { ownerApproved: true });
      const parts = [`${r.emitted} autorizada(s)`];
      if (r.rejected) parts.push(`${r.rejected} rejeitada(s) pelo emissor`);
      if (r.blocked) parts.push(`${r.blocked} bloqueada(s) na validação`);
      return { message: n(`Hamilton emitiu: ${parts.join(', ')}.`) };
    }
    case 'sherlock.message': {
      const recipients = (a.payload.recipients as { name: string; phone: string }[]) ?? [];
      const text = String(a.payload.text ?? '');
      app.log('sherlock', `Mensagem aprovada para ${recipients.length} pessoa(s).`);
      return {
        message: 'Aprovado! Toque em cada nome para abrir o WhatsApp com a mensagem pronta.',
        links: recipients.map((r) => ({ label: r.name, url: waLink(r.phone, text.replace(/\{nome\}/gi, r.name.split(' ')[0])) })),
      };
    }
    case 'joe.reply': {
      const conv = app.conversations.find((c) => c.id === a.payload.conversationId);
      if (conv) await deliver(conv, msg('agente', String(a.payload.text)));
      return { message: 'Resposta enviada.' };
    }
    case 'mac.publish': {
      const id = String(a.payload.postId);
      const post = app.posts.find((p) => p.id === id);
      if (post && instagramReady()) {
        const r = await scheduleOnInstagram(post);
        if (!r.ok) throw new Error(r.message);
        app.updatePost(id, { status: 'agendado' });
        app.log('mac', 'Post aprovado e agendado no Instagram.');
        return { message: r.message };
      }
      app.updatePost(id, { status: 'aprovado' });
      app.log('mac', 'Post aprovado.');
      return { message: 'Post aprovado. Toque em Compartilhar para publicar, ou ligue o Instagram em Conectar.' };
    }
    case 'finn.charge': {
      const phone = String(a.payload.phone ?? '');
      const text = String(a.payload.text ?? '');
      return { message: 'Cobrança aprovada.', links: phone ? [{ label: 'Abrir WhatsApp', url: waLink(phone, text) }] : [] };
    }
    default: return { message: approve ? 'Aprovado.' : 'Recusado.' }; // pedido de uma versão mais nova do app
  }
}
