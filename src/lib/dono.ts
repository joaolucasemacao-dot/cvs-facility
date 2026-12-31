// Contas do painel do dono da CVS: custo de IA por empresa e por agente, receita, lucro e margem.
// Puro (sem tela) para poder testar.

export type Perfil = 'pequena' | 'media' | 'grande';
export type Familia = 'opus' | 'sonnet' | 'haiku';

/** Custo mensal estimado com tudo no Opus 5.5 (docs/CUSTOS.md). O Joe no WhatsApp é ~70% disso. */
export const BASE_OPUS_US: Record<Perfil, number> = { pequena: 46, media: 161, grande: 512 };
export const NOME_PERFIL: Record<Perfil, string> = { pequena: 'Pequena (1–3 pessoas)', media: 'Média (5–15 pessoas)', grande: 'Grande (20+ pessoas)' };
/** quanto custa em relação ao Opus (preços oficiais por token: Opus 4/20, Sonnet 2/10, Haiku 0,10/0,50) */
export const FATOR: Record<Familia, number> = { opus: 1, sonnet: 0.5, haiku: 0.025 };
const PARTE_JOE = 0.7;

export const familiaDe = (modelo: string): Familia => (/haiku/.test(modelo) ? 'haiku' : /sonnet/.test(modelo) ? 'sonnet' : 'opus');

export function estimativaMensalUS(perfil: Perfil, agentes: Familia, joe: Familia): number {
  const b = BASE_OPUS_US[perfil];
  return Math.round((b * (1 - PARTE_JOE) * FATOR[agentes] + b * PARTE_JOE * FATOR[joe]) * 100) / 100;
}

export interface EmpresaDono {
  id: string;
  nome: string;
  /** quanto a empresa paga por mês (R$) */
  mensalidade: number;
  /** servidor, emissor de notas, WhatsApp etc. (R$/mês) */
  outrosCustos: number;
  /** de onde vem o custo de IA */
  fonte: 'este-aparelho' | 'servidor' | 'estimativa';
  url?: string;
  token?: string;
  perfil?: Perfil;
  modeloAgentes?: Familia;
  modeloJoe?: Familia;
}

export interface Resultado { receita: number; custoIA: number; outros: number; custo: number; lucro: number; margem: number | null }

export function resultado(e: Pick<EmpresaDono, 'mensalidade' | 'outrosCustos'>, custoIAReais: number): Resultado {
  const receita = Math.max(0, e.mensalidade || 0);
  const outros = Math.max(0, e.outrosCustos || 0);
  const custo = custoIAReais + outros;
  const lucro = receita - custo;
  return { receita, custoIA: custoIAReais, outros, custo, lucro, margem: receita > 0 ? lucro / receita : null };
}

/** Preço para chegar numa margem: preço = custo / (1 − margem). */
export function precoParaMargem(custoReais: number, margem: number): number {
  if (margem >= 1) return Infinity;
  return Math.ceil(custoReais / (1 - margem) / 10) * 10;
}

/** De qual agente é cada linha de consumo. */
export function agenteDaOrigem(origem: string): string {
  const o = origem.replace(/^aparelho:/, '');
  if (o === 'joe-whatsapp') return 'joe';
  if (o === 'jesse-imagem') return 'mac-imagem';
  const m = o.match(/^app:([a-z]+)$/);
  return m ? m[1] : 'outros';
}

export const NOME_ORIGEM: Record<string, string> = {
  joe: 'Joe (WhatsApp e app)', mac: 'Jesse (textos, análise e revisão)', 'mac-imagem': 'Jesse — imagens geradas', finn: 'Milton', op: 'Lex',
  harvey: 'Harvey', sherlock: 'Sherlock', espiao: 'Espião', hamilton: 'Hamilton', outros: 'Outros (antes da separação por agente)',
};
