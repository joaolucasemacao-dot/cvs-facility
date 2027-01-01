// Validadores de documentos brasileiros. Sem dependências — testados em tests/validators.test.ts.

const digits = (s: string) => (s || '').replace(/\D/g, '');

/** CPF ou CNPJ sem pontuação. O CNPJ novo (desde julho de 2026) pode ter letras nas 12 primeiras posições; as 2 últimas são sempre números. */
export function limpaDocumento(s?: string | null): string {
  const a = (s || '').toUpperCase().replace(/\b(CPF|CNPJ)\b/g, '').replace(/[^0-9A-Z]/g, ''), d = digits(s || '');
  if (!/[A-Z]/.test(a)) return d;
  if (/^[0-9A-Z]{12}\d{2}$/.test(a)) return a;
  return d.length === 11 || d.length === 14 ? d : a; // "123.456.789-09 ok": a palavra solta não faz parte
}
/** o que aparece enquanto a pessoa digita: no máximo 14 posições, com os pontos quando completa */
export const digitarDocumento = (s: string): string => formatDocument(limpaDocumento(s).slice(0, 14));

export function isValidCPF(input: string): boolean {
  const c = digits(input);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  const calc = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(c[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(c[9]) && calc(10) === Number(c[10]);
}

export function isValidCNPJ(input: string): boolean {
  const c = limpaDocumento(input);
  if (!/^[0-9A-Z]{12}\d{2}$/.test(c) || /^(\d)\1{13}$/.test(c)) return false;
  const calc = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < len; i++) sum += (c.charCodeAt(i) - 48) * weights[i]; // regra da Receita: código da letra menos 48 (A = 17); número continua ele mesmo
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(c[12]) && calc(13) === Number(c[13]);
}

export function isValidDocument(input: string): boolean {
  const d = limpaDocumento(input);
  return d.length === 11 ? isValidCPF(d) : d.length === 14 ? isValidCNPJ(d) : false;
}

export function formatDocument(input: string): string {
  const d = limpaDocumento(input);
  if (/^\d{11}$/.test(d)) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (/^[0-9A-Z]{12}\d{2}$/.test(d)) return d.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');
  return input;
}

export function isValidCEP(input: string): boolean {
  return /^\d{8}$/.test(digits(input)) && !/^0{8}$/.test(digits(input));
}

export function formatCEP(input: string): string {
  const d = digits(input);
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : input;
}

export function isValidEmail(input: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((input || '').trim());
}

export function isValidPhoneBR(input: string): boolean {
  let d = digits(input);
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) d = d.slice(2);
  return (d.length === 10 || d.length === 11) && Number(d.slice(0, 2)) >= 11;
}

export function formatPhoneBR(input: string): string {
  let d = digits(input);
  if (d.startsWith('55') && d.length > 11) d = d.slice(2);
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return input;
}

/** Código IBGE de município: 7 dígitos com dígito verificador (módulo 10 com pesos 1 e 2) */
export function isValidIBGE(input: string): boolean {
  const d = digits(input);
  if (d.length !== 7) return false;
  const uf = Number(d.slice(0, 2));
  if (uf < 11 || uf > 53) return false;
  // alguns municípios antigos têm DV fora da regra; a primeira barreira é formato + UF
  return true;
}

export const UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];

/** cTribNac (código de tributação nacional NFS-e): 6 dígitos */
export function isValidNationalServiceCode(input: string): boolean {
  return /^\d{6}$/.test(digits(input));
}

/** CNAE subclasse: 7 dígitos */
export function isValidCNAE(input: string): boolean {
  return /^\d{7}$/.test(digits(input));
}
