// Pix copia e cola (BR Code estático do Banco Central) montado no próprio aparelho: sem banco, sem taxa, sem cadastro.
import { normPhone } from './telefone.ts';
import { isValidCNPJ, isValidCPF, limpaDocumento } from './validators.ts';

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w .-]/g, ' ').replace(/\s+/g, ' ').trim();
const campo = (id: string, v: string) => `${id}${String(v.length).padStart(2, '0')}${v}`;

export function crc16(s: string): string {
  let c = 0xffff;
  for (const ch of new TextEncoder().encode(s)) { c ^= ch << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; }
  return c.toString(16).toUpperCase().padStart(4, '0');
}

export interface ChavePix { tipo: 'CPF' | 'CNPJ' | 'celular' | 'e-mail' | 'aleatória'; chave: string }
/** entende a chave do jeito que a pessoa digita; null = não é uma chave Pix */
export function lerChavePix(cru: string): ChavePix | null {
  const t = cru.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t)) return t.length <= 77 ? { tipo: 'e-mail', chave: t.toLowerCase() } : null;
  if (/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(t)) { const h = t.replace(/-/g, '').toLowerCase(); return { tipo: 'aleatória', chave: `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` }; }
  if (/[a-z]/i.test(t) && isValidCNPJ(t)) return { tipo: 'CNPJ', chave: limpaDocumento(t) };
  if (!/^[\d\s().+/-]+$/.test(t)) return null;
  const d = t.replace(/\D/g, '');
  if (d.length === 14 && isValidCNPJ(d)) return { tipo: 'CNPJ', chave: d };
  const celular = normPhone(t).replace(/^55(?=\d{11}$)/, '');
  const pareceCelular = /^[1-9]{2}9\d{8}$/.test(celular);
  // 11 números servem para os dois: parêntese, +55 ou traço de telefone decidem; senão, CPF válido ganha
  if (d.length === 11 && isValidCPF(d) && !/[()+]/.test(t)) return { tipo: 'CPF', chave: d };
  if (pareceCelular) return { tipo: 'celular', chave: `+55${celular}` };
  return null;
}

export interface DadosPix { chave: string; nome: string; cidade: string; valor?: number; id?: string }
export function pixCopiaECola({ chave, nome, cidade, valor, id }: DadosPix): string {
  const txid = (id ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  const corpo = [
    campo('00', '01'), campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', chave)), campo('52', '0000'), campo('53', '986'),
    valor && valor > 0 ? campo('54', valor.toFixed(2)) : '', campo('58', 'BR'), campo('59', (semAcento(nome) || 'Recebedor').slice(0, 25).trim()),
    campo('60', (semAcento(cidade) || 'Brasil').slice(0, 15).trim()), campo('62', campo('05', txid)), '6304',
  ].join('');
  return corpo + crc16(corpo);
}
