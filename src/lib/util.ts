export const uid = (prefix = '') =>
  prefix + (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 16) : Math.random().toString(36).slice(2, 18));

/** Data/hora LOCAL com fuso (ex.: 2026-12-09T15:07:00.000-03:00): fatiar a string dá dia e hora locais. */
export function nowISO(d = new Date()): string {
  const p = (n: number, w = 2) => String(Math.abs(n)).padStart(w, '0');
  const off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}${off >= 0 ? '+' : '-'}${p(Math.trunc(off / 60))}:${p(off % 60)}`;
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const money = (v: number) => brl.format(Number.isFinite(v) ? v : 0);
export const moneyShort = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1_000_000) return `R$ ${(v / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (a >= 10_000) return `R$ ${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
  return money(v);
};

/** arredondamento bancário em centavos, evita erros de ponto flutuante */
export const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

export const parseMoneyInput = (s: string): number => {
  const clean = s.replace(/[^\d,.-]/g, '');
  if (!clean) return 0;
  // "1.234,56" -> 1234.56 ; "1234.56" -> 1234.56
  if (clean.includes(',')) return round2(Number(clean.replace(/\./g, '').replace(',', '.')) || 0);
  return round2(Number(clean) || 0);
};

export const cls = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(' ');

export const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '?';

export function downloadBlob(blob: Blob, filename: string) {
  // dentro do Claude, o próprio Claude salva o arquivo (com confirmação)
  const host = (globalThis as { __cvsDownloads?: { save: (r: { filename: string; data: Blob }) => Promise<unknown> } }).__cvsDownloads;
  if (host) {
    host.save({ filename, data: blob }).catch(() => undefined);
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function onlyDigits(s: string) {
  return (s || '').replace(/\D/g, '');
}

export function waLink(phone: string, text: string) {
  let d = onlyDigits(phone);
  if (d.length === 10 || d.length === 11) d = '55' + d;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}

export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** "1 vaga(s) aberta(s)" → "1 vaga aberta"; "3 vaga(s)" → "3 vagas" */
export const plural = (t: string) => t.replace(/(\d+)((?:\s[\p{L}]+\(s\))+)/gu, (_, q: string, resto: string) => q + resto.replace(/\(s\)/g, Number(q) === 1 ? '' : 's'));
