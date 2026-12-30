// Tira da fala os dados que ligam as ferramentas: cidade, WhatsApp, Instagram, chave Pix, produtos com preço e o que a empresa compra.
// Puro. Só aceita o que foi dito e passa na conferência (telefone com DDD, chave Pix válida, estado que existe).
import { lerChavePix } from './pix.ts';
import { UFS } from './anuncios.ts';

export interface CompraFalada { item: string; fornecedor: string; valor: number }
export interface DadosFalados { cidade: string; uf: string; telefone: string; instagram: string; pix: string; produtos: { nome: string; preco: number }[]; compras: CompraFalada[] }
export const SEM_DADOS: DadosFalados = { cidade: '', uf: '', telefone: '', instagram: '', pix: '', produtos: [], compras: [] };

const liso = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const ESTADO: Record<string, string> = Object.fromEntries(Object.entries(UFS).map(([uf, n]) => [liso(n), uf]));
/** cidades grandes que ninguém fala com o estado junto (só as que não têm outra famosa com o mesmo nome) */
const GRANDES: Record<string, string> = { 'sao paulo': 'SP', 'rio de janeiro': 'RJ', 'belo horizonte': 'MG', curitiba: 'PR', 'porto alegre': 'RS', salvador: 'BA', fortaleza: 'CE', recife: 'PE', manaus: 'AM', goiania: 'GO', brasilia: 'DF', belem: 'PA', florianopolis: 'SC', vitoria: 'ES', natal: 'RN', 'joao pessoa': 'PB', maceio: 'AL', aracaju: 'SE', teresina: 'PI', 'sao luis': 'MA', cuiaba: 'MT', 'campo grande': 'MS', 'porto velho': 'RO', 'boa vista': 'RR', macapa: 'AP', 'rio branco': 'AC', palmas: 'TO', santos: 'SP', campinas: 'SP', guarulhos: 'SP', osasco: 'SP', sorocaba: 'SP', 'ribeirao preto': 'SP', 'sao jose dos campos': 'SP', 'praia grande': 'SP', 'sao vicente': 'SP', guaruja: 'SP', 'santo andre': 'SP', 'sao bernardo do campo': 'SP', jundiai: 'SP', bauru: 'SP', piracicaba: 'SP', niteroi: 'RJ', 'duque de caxias': 'RJ', 'nova iguacu': 'RJ', uberlandia: 'MG', contagem: 'MG', 'juiz de fora': 'MG', londrina: 'PR', maringa: 'PR', cascavel: 'PR', joinville: 'SC', blumenau: 'SC', 'caxias do sul': 'RS', pelotas: 'RS', 'feira de santana': 'BA', 'vila velha': 'ES', anapolis: 'GO' };

/** "minha chave é contato arroba loja ponto com" → contato@loja.com */
const arrobas = (t: string) => t.replace(/\s+arroba\s+/gi, '@').replace(/@([\w.-]+(?:\s+ponto\s+[\w-]+)+)/gi, (_, d: string) => `@${d.replace(/\s+ponto\s+/gi, '.')}`);

export function dadosDaFala(cru: string): DadosFalados {
  const t = arrobas(cru.normalize('NFC')), r: DadosFalados = { ...SEM_DADOS, produtos: [], compras: [] };
  const NOME = String.raw`(\p{Lu}[\p{L}'’]+(?:\s+(?:d[aeo]s?\s+)?\p{Lu}[\p{L}'’]+){0,4})`;
  for (const m of t.matchAll(new RegExp(String.raw`(?:^|[\s,])(?:[Ee]m|[Dd]e|[Nn]a cidade de|[Cc]idade (?:é|de)|[Aa]qui em)\s+${NOME}(?:\s*[,/-]?\s*(?:no |na |em )?(?:estado de |estado do )?(\p{Lu}{2}\b|\p{Lu}[\p{L}]+(?:\s+(?:d[eo]\s+)?\p{Lu}[\p{L}]+){0,3}))?`, 'gu'))) {
    const nome = m[1], uf = m[2] ? (m[2].toUpperCase() in UFS ? m[2].toUpperCase() : ESTADO[liso(m[2])]) : undefined;
    const g = GRANDES[liso(nome)];
    if (uf || g) { r.cidade = nome; r.uf = uf ?? g; if (uf) break; }
  }
  // celular: o número precisa vir perto de "whats", "telefone", "número"… e não ser a chave Pix
  const TEL = String.raw`(\+?(?:55\s?)?\(?\d{2}\)?[\s.-]*9?\s?\d{4}[\s.-]?\d{4})(?!\d)`;
  const tel = [...t.matchAll(new RegExp(String.raw`\b(?:whats\w*|zap|telefone|celular|n[uú]mero|contato)\b[^\d@.]{0,40}${TEL}`, 'giu'))].find((m) => !/pix[^.!?]*$/i.test(t.slice(Math.max(0, m.index - 40), m.index)) && !/pix/i.test(m[0]))?.[1]?.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '') ?? '';
  if (/^[1-9][1-9](?:9\d{8}|[2-5]\d{7})$/.test(tel)) r.telefone = tel;
  const ig = t.match(/\binsta(?:gram)?\b[^@.!?]{0,30}?(?:@|arroba\s+)([a-z0-9](?:[\w.]*\w)?)/i)?.[1];
  if (ig && ig.length <= 30) r.instagram = `@${ig.toLowerCase()}`;
  for (const m of t.matchAll(/\bpix\b([^!?]{3,110})/gi)) {
    const c = m[1].match(/[^\s@,;:]+@[^\s@,;]+\.[a-z]{2,}(?:\.[a-z]{2})?/i)?.[0].replace(/\.$/, '') ?? m[1].match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0] ?? m[1].match(/\+?\(?\d[\d\s().\/-]{9,20}\d/)?.[0];
    const k = c ? lerChavePix(c) : null;
    if (k) { r.pix = k.chave; break; }
  }
  for (const m of t.matchAll(/\b(?:[Cc]ompr(?:o|amos)|[Aa] gente compra|[Gg]ast(?:o|amos) com)\s+(?:as |os |a |o )?([\p{L}\s]{3,40}?)(?:\s+(?:todo m[eê]s|por m[eê]s))?\s+(?:d[aoe]|n[ao]|com)\s+(?:(?:um |uma )?(?:fornecedor(?:a)?|empresa|loja)\s+(?:chamad[ao]\s+)?)?((?:\p{Lu}[\p{L}\d'’&]*)(?:\s+(?:d[aeo]s?\s+)?\p{Lu}[\p{L}\d'’&]*){0,3})(?:[^.!?\d]{0,30})(?:R\$\s?)?(\d[\d.]*(?:,\d{1,2})?)/gu)) {
    const valor = Number(m[3].replace(/\.(?=\d{3})/g, '').replace(',', '.'));
    if (valor > 0) r.compras.push({ item: m[1].trim().replace(/\s+todo m[eê]s$/i, '').replace(/^./, (c) => c.toUpperCase()), fornecedor: m[2].trim(), valor });
  }
  return r;
}

/** linhas da ficha "Item: R$ 150,00" viram produtos (Minha página, anúncios e catálogo do atendimento) */
export function produtosDaFicha(servicos = ''): { nome: string; preco: number }[] {
  const out: { nome: string; preco: number }[] = [];
  for (const l of servicos.split('\n')) {
    const m = l.match(/^\s*[-•]?\s*([^:\d]{3,60}?)\s*[:–-]\s*(?:a partir de\s*)?R\$\s?(\d[\d.]*(?:,\d{1,2})?)\s*[.;]?\s*$/i);
    if (!m) continue;
    const preco = Number(m[2].replace(/\.(?=\d{3})/g, '').replace(',', '.'));
    if (preco > 0 && !out.some((x) => liso(x.nome) === liso(m[1]))) out.push({ nome: m[1].trim(), preco });
  }
  return out.slice(0, 40);
}
