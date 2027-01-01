// WhatsApp Business (API oficial da Meta) — tudo passa pelo CVS Connector:
// o servidor recebe as mensagens dos clientes (webhook), o Joe responde de lá e o app envia por ele.
import { erroClaro } from '../lib/erroClaro.ts';
import { cApi, connectorFeatures } from './connector';

export const whatsappReady = () => !!connectorFeatures()?.whatsapp;

export async function sendWhatsApp(phone: string, text: string, convId?: string): Promise<{ ok: boolean; message: string }> {
  if (!whatsappReady()) return { ok: false, message: 'O WhatsApp ainda não está ligado. Abra Conectar › WhatsApp.' };
  try {
    await cApi('/api/whatsapp/send', { method: 'POST', body: JSON.stringify({ to: phone, text, convId }) });
    return { ok: true, message: 'Enviado.' };
  } catch (e) {
    return { ok: false, message: erroClaro(e) };
  }
}
