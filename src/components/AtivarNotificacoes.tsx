// Ativa os avisos do Joe neste aparelho (reunião marcada, pedido de ajuda, resumo do dia às 19h).
import { erroClaro } from '../lib/erroClaro.ts';
import { n, gen } from '../lib/nomes';
import { temNoPlano } from '../agents/registry';
import { useState } from 'react';
import { Bell, BellRing } from 'lucide-react';
import { cApi, connectorConf } from '../services/connector';
import { toast } from './ui';
import { instalado } from './InstalarApp';

const suporta = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const ios = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const chave = (b64: string) => { const p = '='.repeat((4 - (b64.length % 4)) % 4); const r = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };

export async function ativarNotificacoes(): Promise<{ ok: boolean; message: string }> {
  if (!connectorConf()) return { ok: false, message: 'Conecte o servidor primeiro.' };
  if (!suporta()) return { ok: false, message: ios() ? 'No iPhone, instale o app na Tela de Início (Safari › Compartilhar › Adicionar à Tela de Início) e abra por lá para ativar os avisos.' : 'Este navegador não recebe notificações. Use o Chrome, o Edge ou o Safari.' };
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return { ok: false, message: 'As notificações foram bloqueadas. Libere nas configurações do navegador (cadeado ao lado do endereço) e tente de novo.' };
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await cApi<{ publicKey: string }>('/api/push/chave');
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave(publicKey) }));
  await cApi('/api/push/inscrever', { method: 'POST', body: JSON.stringify({ inscricao: sub.toJSON() }) });
  await cApi('/api/push/teste', { method: 'POST' }).catch(() => undefined);
  return { ok: true, message: 'Notificações ligadas neste aparelho. Mandei um aviso de teste.' };
}

export function AtivarNotificacoes() {
  const [busy, setBusy] = useState(false);
  const [on, setOn] = useState(() => suporta() && Notification.permission === 'granted');
  if (!connectorConf()) return null;
  return (
    <div className="card tight row" style={{ gap: 12, alignItems: 'center' }}>
      {on ? <BellRing size={22} /> : <Bell size={22} />}
      <div className="grow"><b className="small">{temNoPlano('joe') ? (on ? n('Avisos do Joe ligados') : n('Receba avisos do Joe no celular')) : on ? 'Avisos ligados' : 'Receba avisos no celular'}</b>
        <div className="xsmall muted">{temNoPlano("joe") ? `Quando ${gen('joe', 'ele', 'ela')} marcar uma reunião, precisar de você, e um resumo do dia às 19h.` : "Quando algo precisar de você."}{ios() && !instalado() ? ' No iPhone, funciona com o app instalado na Tela de Início.' : ''}</div></div>
      <button className="btn soft sm" disabled={busy} onClick={async () => { setBusy(true); try { const r = await ativarNotificacoes(); if (r.ok) { setOn(true); toast.ok(r.message); } else toast.err(r.message); } catch (e) { toast.err(erroClaro(e)); } finally { setBusy(false); } }}>{on ? 'Testar' : 'Ativar'}</button>
    </div>
  );
}
