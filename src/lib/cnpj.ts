// Consulta pública de CNPJ e CEP: preenche sozinho o que a pessoa teria que digitar. Sem internet, devolve nada e segue a vida.
import { isValidCEP, isValidCNPJ, limpaDocumento } from './validators';
import { onlyDigits } from './util';
const pedir = async (url: string): Promise<Record<string, unknown> | null> => { try { const r = await fetch(url, { signal: AbortSignal.timeout(8000) }); return r.ok ? ((await r.json()) as Record<string, unknown>) : null; } catch { return null; } };
const t = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
export interface Endereco { cep: string; street: string; number: string; district: string; city: string; uf: string; ibgeCode: string }
export async function buscarCep(cep: string): Promise<Omit<Endereco, 'number'> | null | 'nao existe'> {
  const n = onlyDigits(cep); if (!isValidCEP(n)) return null;
  const d = await pedir(`https://viacep.com.br/ws/${n}/json/`); if (d?.erro) return 'nao existe'; if (d) return { cep: n, street: t(d.logradouro), district: t(d.bairro), city: t(d.localidade), uf: t(d.uf), ibgeCode: t(d.ibge) };
  const b = await pedir(`https://brasilapi.com.br/api/cep/v1/${n}`); return b ? { cep: n, street: t(b.street), district: t(b.neighborhood), city: t(b.city), uf: t(b.state), ibgeCode: '' } : null;
}
export async function buscarCnpj(cnpj: string): Promise<(Endereco & { razao: string; fantasia: string; atividade: string; mei: boolean; simples: boolean; ativa: boolean; email: string }) | null> {
  const n = limpaDocumento(cnpj); if (!isValidCNPJ(n)) return null;
  const d = await pedir(`https://brasilapi.com.br/api/cnpj/v1/${n}`) ?? await pedir(`https://minhareceita.org/${n}`); if (!d) return null;
  return { razao: t(d.razao_social), fantasia: t(d.nome_fantasia), atividade: t(d.cnae_fiscal_descricao), mei: d.opcao_pelo_mei === true, simples: d.opcao_pelo_simples === true, ativa: !/BAIXADA|INAPTA|SUSPENSA/i.test(t(d.descricao_situacao_cadastral)), email: t(d.email).toLowerCase(),
    cep: onlyDigits(t(d.cep)), street: [t(d.descricao_tipo_de_logradouro), t(d.logradouro)].filter(Boolean).join(' '), number: t(d.numero), district: t(d.bairro), city: t(d.municipio), uf: t(d.uf), ibgeCode: /^\d{7}$/.test(t(d.codigo_municipio_ibge)) ? t(d.codigo_municipio_ibge) : '' };
}
