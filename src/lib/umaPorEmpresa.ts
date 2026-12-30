// Regra da busca de clientes: no máximo 2 contatos da mesma empresa, e sempre alternando (primeiro um de cada, depois os segundos).
import { GRATIS, dominio, raizDominio } from './prospeccao.ts';

export const MAX_POR_EMPRESA = 2;
const limpar = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** não identificam a empresa: unidade, tipo de sociedade, lugar */
const SOLTAS = new Set('unidade unid filial loja lojas matriz sede polo campus posto agencia ltda me epp eireli sa cia companhia grupo rede franquia oficial shopping centro norte sul leste oeste bairro rua avenida av praia vila jardim jd parque i ii iii iv v de da do das dos e a o em'.split(' '));
/** só dizem o ramo: sozinhas não são marca de ninguém */
const RAMO = new Set('escritorio escritorios advocacia advogados advogado associados contabilidade contabil contador contadores clinica clinicas odontologica odontologia odontologico dentista medica medico medicina restaurante pizzaria lanchonete padaria bar cafe academia escola colegio curso cursos creche hotel pousada imobiliaria imoveis corretor construtora engenharia arquitetura consultoria empresa empresas servicos comercio industria salao beleza estetica barbearia pet petshop veterinaria farmacia mercado supermercado loja auto oficina mecanica informatica tecnologia sistemas municipal estadual infantil idiomas ingles centro instituto'.split(' '));
/** sites onde várias empresas moram: o endereço não diz de quem é */
const DIVIDIDO = /^(wixsite|wordpress|blogspot|webnode|negocio|site|weebly|jimdofree|jimdosite|godaddysites|ueniweb|business|google|facebook|instagram|linktr|goo|olx|ifood|doctoralia|jusbrasil|github|vercel|netlify|web)\./;

/** o nome da marca, sem cidade, bairro depois do traço, número e tipo de sociedade; vazio quando sobra só o ramo */
export function marcaDe(nome: string, cidades: string[] = []): string {
  const inteiro = limpar(nome), corte = limpar(nome.split(/\s[-–—|]\s|\(|\s\/\s/)[0]);
  const tirar = (t: string) => {
    let x = ` ${t} `;
    for (const c of cidades) { const y = limpar(c); if (y.length > 2 && x.trim() !== y) x = x.replaceAll(` ${y} `, ' '); }
    return x.split(' ').filter((p) => p && !SOLTAS.has(p) && !/^\d+$/.test(p));
  };
  for (const t of [corte, inteiro]) { const p = tirar(t); if (p.some((w) => !RAMO.has(w) && w.length > 1)) return p.join(' '); }
  return '';
}
export interface DeQuem { nome: string; site?: string; emails?: string[]; marca?: string }
/** tudo o que identifica a dona: o endereço do site, o endereço do e-mail próprio e a marca */
export function chavesDaEmpresa(x: DeQuem, cidades: string[] = []): string[] {
  const k = new Set<string>();
  try { if (x.site) { const h = new URL(x.site).hostname.replace(/^www\./, ''), r = raizDominio(h); k.add(`d:${DIVIDIDO.test(r) ? h : r}`); } } catch { /* endereço quebrado */ }
  for (const e of x.emails ?? []) if (e.includes('@') && !GRATIS.test(dominio(e))) k.add(`d:${raizDominio(dominio(e))}`);
  const m = limpar(x.marca ?? '') || marcaDe(x.nome, cidades);
  if (m) k.add(`m:${m}`);
  return [...k];
}
/** conta por empresa: diz se ainda cabe mais um e guarda. Empresas ligadas por qualquer chave contam juntas. */
export function contador(cidades: string[] = [], max = MAX_POR_EMPRESA) {
  const de = new Map<string, { n: number }>();
  const grupo = (x: DeQuem) => {
    const ks = chavesDaEmpresa(x, cidades), achados = [...new Set(ks.map((k) => de.get(k)).filter((g): g is { n: number } => !!g))];
    const g = achados[0] ?? { n: 0 };
    for (const o of achados.slice(1)) { g.n += o.n; for (const [k, v] of de) if (v === o) de.set(k, g); }
    for (const k of ks) de.set(k, g);
    return g;
  };
  return { quantos: (x: DeQuem) => grupo(x).n, cabe: (x: DeQuem) => grupo(x).n < max, mais: (x: DeQuem) => ++grupo(x).n };
}
/** põe um de cada empresa primeiro e só depois os segundos; o que passar do limite sai */
export function alternar<T extends DeQuem>(lista: T[], cidades: string[] = [], max = MAX_POR_EMPRESA): T[] {
  const c = contador(cidades, max), voltas: T[][] = Array.from({ length: max }, () => []);
  for (const x of lista) { const n = c.mais(x); if (n <= max) voltas[n - 1].push(x); }
  return voltas.flat();
}
