// Anúncios: regras de dinheiro, lugar e textos. Puro, usado pelo app e pelo servidor.
export const MIN_DIA = 6, MAX_DIA = 500, MAX_DIAS = 30;
export const VALORES = [10, 20, 30, 50], DIAS_OPCOES = [3, 7, 15, 30], RAIO_PADRAO = 20;
export interface Verba { porDia: number; dias: number }
/** o teto do anúncio, em centavos: a Meta não passa disto */
export const tetoCentavos = (v: Verba) => Math.round(v.porDia * 100) * v.dias;
export function erroDaVerba(v: Verba): string | null {
  if (!(v.porDia >= MIN_DIA)) return `O mínimo é R$ ${MIN_DIA} por dia.`;
  if (v.porDia > MAX_DIA) return `Por segurança, o máximo é R$ ${MAX_DIA} por dia em cada anúncio.`;
  if (!Number.isInteger(v.dias) || v.dias < 1 || v.dias > MAX_DIAS) return `Escolha de 1 a ${MAX_DIAS} dias.`;
  return null;
}
export const UFS: Record<string, string> = { AC: 'Acre', AL: 'Alagoas', AP: 'Amapa', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceara', DF: 'Distrito Federal', ES: 'Espirito Santo', GO: 'Goias', MA: 'Maranhao', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais', PA: 'Para', PB: 'Paraiba', PR: 'Parana', PE: 'Pernambuco', PI: 'Piaui', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul', RO: 'Rondonia', RR: 'Roraima', SC: 'Santa Catarina', SP: 'Sao Paulo', SE: 'Sergipe', TO: 'Tocantins' };
const liso = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
/** "Santos, SP" → { cidade: 'Santos', uf: 'SP' } */
export function lerCidade(t: string, uf = ''): { cidade: string; uf: string } {
  const m = t.trim().match(/^(.*?)[\s,/-]+([A-Za-z]{2})$/);
  return m && UFS[m[2].toUpperCase()] ? { cidade: m[1].trim(), uf: m[2].toUpperCase() } : { cidade: t.trim(), uf: uf.toUpperCase() };
}
export interface CidadeMeta { key: string; name: string; region?: string; type?: string }
/** a cidade certa entre as que a Meta devolve: nome igual e, se soubermos, no estado certo */
export function acharCidade(l: CidadeMeta[], cidade: string, uf: string): CidadeMeta | null {
  const iguais = l.filter((x) => liso(x.name) === liso(cidade));
  if (uf) { const est = liso(UFS[uf] ?? ''); return iguais.find((x) => liso(x.region ?? '').replace(/ \(state\)$/, '') === est) ?? null; }
  return iguais.length === 1 ? iguais[0] : null; // duas cidades com o mesmo nome: precisa do estado
}
/** erro da Meta → frase simples, com o que fazer */
export function erroMeta(e: { code?: number; error_subcode?: number; message?: string; error_user_msg?: string; error_user_title?: string } = {}): string {
  const t = `${e.message ?? ''} ${e.error_user_msg ?? ''} ${e.error_user_title ?? ''}`;
  if (e.code === 190) return 'A chave da Meta venceu ou foi trocada. Ligue a conta de novo.';
  if (/whatsapp/i.test(t) && /(page|página|link|connect|vincul|conect)/i.test(t)) return 'A Página do Facebook ainda não está ligada ao WhatsApp. Abra a Página, Configurações, Contas vinculadas, WhatsApp.';
  if (/payment|pagamento|billing|funding/i.test(t)) return 'A conta de anúncios está sem forma de pagamento. Coloque um cartão no Gerenciador de Anúncios.';
  if (/development mode|modo de desenvolvimento/i.test(t)) return 'O app da Meta está em modo de desenvolvimento. Deixe em modo Ativo no painel da Meta.';
  if (e.code === 200 || e.code === 10 || e.code === 294 || /permission/i.test(t)) return 'Falta permissão. A chave precisa de ads_management, pages_manage_ads, pages_read_engagement e pages_show_list, e acesso à Página.';
  if (e.code === 17 || e.code === 4 || e.code === 613 || e.code === 80004) return 'A Meta pediu para esperar um pouco. Tente em alguns minutos.';
  if (/budget|orçamento/i.test(t)) return e.error_user_msg || 'A Meta achou o valor por dia baixo demais. Aumente um pouco.';
  return e.error_user_msg || 'A Meta recusou o anúncio. Confira a conta de anúncios e tente de novo.';
}
export const resumoGasto = (reais: number, conversas: number) => (conversas > 0 ? reais / conversas : null);
