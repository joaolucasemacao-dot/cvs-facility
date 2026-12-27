// Entrada nas salas WebRTC (LiveKit): crachás assinados, com prazo, para uma sala só.
import { createHmac } from 'node:crypto';

export type Papel = 'clone' | 'dono' | 'convidado' | 'observador' | 'ponte';
export interface LiveKit { url: string; urlInterna: string; chave: string; segredo: string }

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');

function assinar(lk: LiveKit, corpo: Record<string, unknown>, segundos: number): string {
  const agora = Math.floor(Date.now() / 1000);
  const base = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: lk.chave, nbf: agora - 10, exp: agora + segundos, ...corpo })}`;
  return `${base}.${createHmac('sha256', lk.segredo).update(base).digest('base64url')}`;
}

export function cracha(lk: LiveKit, sala: string, quem: { id: string; nome: string; papel: Papel }, segundos = 2 * 3600): string {
  const assiste = quem.papel === 'observador';
  return assinar(lk, {
    sub: quem.id, name: quem.nome.slice(0, 60), attributes: { papel: quem.papel },
    video: { room: sala, roomJoin: true, canPublish: !assiste, canSubscribe: true, canPublishData: false, hidden: assiste, canUpdateOwnMetadata: false },
  }, segundos);
}

/** chamada administrativa ao LiveKit (fechar sala, tirar alguém) */
export async function administrar(lk: LiveKit, buscar: typeof fetch, acao: 'DeleteRoom' | 'RemoveParticipant' | 'ListRooms', corpo: Record<string, unknown>): Promise<unknown> {
  const sala = String(corpo.room ?? '');
  const token = assinar(lk, { sub: 'motor', video: { roomCreate: true, roomAdmin: true, roomList: true, room: sala } }, 60);
  const r = await buscar(`${lk.urlInterna.replace(/^ws/, 'http')}/twirp/livekit.RoomService/${acao}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) throw new Error(`LiveKit respondeu ${r.status}`);
  return r.json();
}
