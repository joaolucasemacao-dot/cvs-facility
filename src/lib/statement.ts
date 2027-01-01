// Leitura de extrato bancário (OFX e CSV dos bancos brasileiros). Puro e testado.
import { categorize } from './extract.ts';
import type { TxCategory } from '../store/types';

export interface StatementLine {
  importId: string;
  date: string; // YYYY-MM-DD
  description: string;
  amount: number; // sempre positivo
  type: 'receita' | 'despesa';
  category: TxCategory;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** "1.234,56" | "-1234.56" | "R$ 1.234,56" | "(1.234,56)" → número */
export function parseAmountBR(raw: string): number {
  let s = raw.trim().replace(/r\$\s*/i, '').replace(/\s/g, '');
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.startsWith('-')) { neg = true; s = s.slice(1); }
  if (s.endsWith('-')) { neg = true; s = s.slice(0, -1); } // alguns bancos põem o sinal no fim
  if (/[dD]$/.test(s)) { neg = true; s = s.slice(0, -1); } // "123,45D" (débito)
  s = s.replace(/[cC]$/, '');
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.'); // formato brasileiro
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); // "1.500" sem centavos
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : NaN;
}

/** "31/12/2026" | "2026-12-31" | "20261231..." → "2026-12-31" */
export function parseDateBR(raw: string): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})(\d{2})(\d{2})(?:\d|\[|$)/); // OFX: 20261205120000[-3:BRT]
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return null;
}

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const clean = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

function line(date: string, description: string, value: number, id?: string): StatementLine | null {
  if (!date || !Number.isFinite(value) || value === 0) return null;
  const type = value > 0 ? 'receita' : 'despesa';
  const desc = clean(description) || (type === 'receita' ? 'Entrada no extrato' : 'Saída no extrato');
  return {
    importId: id ? `ofx:${id}` : `csv:${hash(`${date}|${value.toFixed(2)}|${desc.toLowerCase()}`)}`,
    date, description: desc.slice(0, 120), amount: round2(Math.abs(value)), type, category: categorize(desc, type),
  };
}

/** OFX (Money): blocos <STMTTRN> com DTPOSTED, TRNAMT, FITID, MEMO/NAME. Aceita SGML (sem fechamento) e XML. */
export function parseOFX(text: string): StatementLine[] {
  const out: StatementLine[] = [];
  const blocks = text.split(/<STMTTRN>/i).slice(1);
  const tag = (b: string, t: string) => b.match(new RegExp(`<${t}>([^<\\r\\n]*)`, 'i'))?.[1]?.trim() ?? '';
  for (const raw of blocks) {
    const b = raw.split(/<\/STMTTRN>/i)[0];
    const date = parseDateBR(tag(b, 'DTPOSTED'));
    const value = parseAmountBR(tag(b, 'TRNAMT'));
    const desc = [tag(b, 'NAME'), tag(b, 'MEMO')].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' — ');
    const fitid = tag(b, 'FITID');
    const l = date ? line(date, desc, value, fitid ? `${fitid}|${date}|${value}` : undefined) : null;
    if (l) out.push(l);
  }
  return out;
}

function splitCsv(row: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (ch === '"') { if (q && row[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
    else if (ch === sep && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** CSV: descobre separador e colunas (data, descrição, valor — ou crédito/débito separados). */
export function parseCSV(text: string): StatementLine[] {
  const rows = text.replace(/^﻿/, '').split(/\r?\n/).filter((r) => r.trim());
  if (rows.length < 2) return [];
  const sep = [';', ',', '\t'].map((s) => [s, (rows[0].match(new RegExp(s === '\t' ? '\t' : `\\${s}`, 'g')) ?? []).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  // acha a linha de cabeçalho (bancos às vezes põem linhas de título antes)
  let h = rows.findIndex((r) => /data/i.test(norm(r)) && /(valor|credito|debito|entrada|saida|quantia)/.test(norm(r)));
  if (h < 0) h = 0;
  const head = splitCsv(rows[h], sep).map(norm);
  const find = (re: RegExp) => head.findIndex((c) => re.test(c));
  const iDate = find(/^data|date|dt\b/);
  const iDesc = find(/descri|historico|lancamento|memo|detalhe|estabelecimento|titulo/);
  const iVal = find(/^valor|amount|quantia|^vlr/);
  const iCred = find(/credito|entrada/);
  const iDeb = find(/debito|saida/);
  if (iDate < 0 || (iVal < 0 && iCred < 0 && iDeb < 0)) throw new Error('Não reconheci as colunas do CSV. Ele precisa ter Data e Valor (ou Crédito/Débito).');
  const out: StatementLine[] = [];
  for (const r of rows.slice(h + 1)) {
    const c = splitCsv(r, sep);
    const date = parseDateBR(c[iDate] ?? '');
    if (!date) continue;
    let value = NaN;
    if (iVal >= 0 && c[iVal]) value = parseAmountBR(c[iVal]);
    else {
      const cr = iCred >= 0 && c[iCred] ? Math.abs(parseAmountBR(c[iCred])) : 0;
      const db = iDeb >= 0 && c[iDeb] ? Math.abs(parseAmountBR(c[iDeb])) : 0;
      value = cr - db;
    }
    const desc = iDesc >= 0 ? c[iDesc] ?? '' : c.filter((_, i) => i !== iDate && i !== iVal).join(' ');
    if (/saldo/i.test(desc) && !/pix|ted|doc/i.test(desc)) continue; // linhas de saldo não são lançamentos
    const l = line(date, desc, value);
    if (l) out.push(l);
  }
  return out;
}

export function parseStatement(fileName: string, text: string): StatementLine[] {
  if (/\.ofx$/i.test(fileName) || /<OFX>|<STMTTRN>/i.test(text)) return parseOFX(text);
  return parseCSV(text);
}

/** "2026-11-03|45,90|NETFLIX": uma saída por linha. O que não fecha é descartado. */
export function lerLinhas(l: string[]): { date: string; description: string; amount: number }[] {
  return l.flatMap((x) => {
    const [d, v, ...r] = x.split('|').map((y) => y.trim()), a = Math.abs(parseAmountBR(v ?? '')), n = r.join(' ').slice(0, 90);
    return /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d) && a > 0 && a < 1e7 && n ? [{ date: d, description: n, amount: a }] : [];
  });
}
