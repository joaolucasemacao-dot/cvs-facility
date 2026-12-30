// As 5.570 cidades do Brasil, para entender o nome mesmo escrito errado ("sao jose dos canpos", "bh", "Copacabana, Rio").
import { readFileSync } from 'node:fs';

export interface Cidade { nome: string; uf: string; pop: number; osm: string; lat: number; lon: number; ibge: string }
type Guardada = Cidade & { limpo: string; som: string };

export const limpar = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’`´]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** como se fala: junta escritas diferentes do mesmo som */
const somDe = (t: string) => limpar(t).replace(/\bst[ao]?\b/g, 'santo').replace(/\bs\b/g, 'sao').replace(/ph/g, 'f').replace(/th/g, 't').replace(/([^cln ]|^)h/g, '$1').replace(/ch|sh/g, 'x').replace(/\bh/g, '')
  .replace(/qu(?=[ei])/g, 'k').replace(/gu(?=[ei])/g, 'g').replace(/c(?=[ei])/g, 's').replace(/g(?=[ei])/g, 'j').replace(/[cq]/g, 'k').replace(/z/g, 's').replace(/y/g, 'i').replace(/w/g, 'v').replace(/m(?=[^aeiou ]|$)/g, 'n').replace(/l(?=[^aeiouhl ])/g, 'u')
  .replace(/([a-z])\1+/g, '$1');

let todas: Guardada[] | null = null;
const cidades = () => (todas ??= readFileSync(new URL('./dados/municipios.txt', import.meta.url), 'utf8').split('\n').filter((l) => l && l[0] !== '#').map((l) => {
  const [nome, uf, pop, osm, lat, lon, ibge] = l.split('|');
  return { nome, uf, pop: Number(pop), osm, lat: Number(lat), lon: Number(lon), ibge, limpo: limpar(nome), som: somDe(nome) };
}));

const ESTADOS: Record<string, string> = { acre: 'AC', alagoas: 'AL', amapa: 'AP', amazonas: 'AM', bahia: 'BA', ceara: 'CE', 'distrito federal': 'DF', 'espirito santo': 'ES', goias: 'GO', maranhao: 'MA', 'mato grosso': 'MT', 'mato grosso do sul': 'MS', 'minas gerais': 'MG', minas: 'MG', para: 'PA', paraiba: 'PB', parana: 'PR', pernambuco: 'PE', piaui: 'PI', 'rio de janeiro': 'RJ', 'rio grande do norte': 'RN', 'rio grande do sul': 'RS', rondonia: 'RO', roraima: 'RR', 'santa catarina': 'SC', 'sao paulo': 'SP', sergipe: 'SE', tocantins: 'TO' };
const SIGLAS = new Set(Object.values(ESTADOS));
const APELIDOS: Record<string, string> = { bh: 'Belo Horizonte|MG', belzonte: 'Belo Horizonte|MG', beaga: 'Belo Horizonte|MG', floripa: 'Florianópolis|SC', sampa: 'São Paulo|SP', sp: 'São Paulo|SP', 'sp capital': 'São Paulo|SP', 'sao paulo capital': 'São Paulo|SP', rj: 'Rio de Janeiro|RJ', rio: 'Rio de Janeiro|RJ', poa: 'Porto Alegre|RS', 'sao jose rio preto': 'São José do Rio Preto|SP', 'rio preto': 'São José do Rio Preto|SP', sjc: 'São José dos Campos|SP', sjrp: 'São José do Rio Preto|SP', sbc: 'São Bernardo do Campo|SP', 'sao bernardo': 'São Bernardo do Campo|SP', 'sao caetano': 'São Caetano do Sul|SP', pg: 'Praia Grande|SP', ssa: 'Salvador|BA', bsb: 'Brasília|DF', df: 'Brasília|DF', cwb: 'Curitiba|PR', jampa: 'João Pessoa|PB', 'foz': 'Foz do Iguaçu|PR', 'balneario': 'Balneário Camboriú|SC', bc: 'Balneário Camboriú|SC', cg: 'Campo Grande|MS', uberlandia: 'Uberlândia|MG', mogi: 'Mogi das Cruzes|SP', 'vitoria da conquista': 'Vitória da Conquista|BA', jundiai: 'Jundiaí|SP', cba: 'Cuiabá|MT', gyn: 'Goiânia|GO', 'embu das artes': 'Embu das Artes|SP', taboao: 'Taboão da Serra|SP', 'santa barbara': "Santa Bárbara d'Oeste|SP", caxias: 'Caxias do Sul|RS' };
const SOBRA = /\b(na|no|em|de)?\s*(cidade|municipio|regiao|centro|interior|litoral|grande|capital|bairro|zona (sul|norte|leste|oeste))( d[eoa])?\b|^(em|na|no|de|do|da)\b|\b(brasil|br)$/g;

/** quantas letras erradas (troca de duas vizinhas conta uma só); para cedo quando já passou do limite */
function erros(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let p0: number[] = [], p1 = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const l = [i]; let menor = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(p1[j] + 1, l[j - 1] + 1, p1[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p0[j - 2] + 1);
      l.push(v); if (v < menor) menor = v;
    }
    if (menor > max) return max + 1;
    p0 = p1; p1 = l;
  }
  return p1[b.length];
}
const siglaDe = (t: string) => { const x = limpar(t); return x.length === 2 && SIGLAS.has(x.toUpperCase()) ? x.toUpperCase() : ESTADOS[x] ?? ''; };
const publica = ({ nome, uf, pop, osm, lat, lon, ibge }: Guardada): Cidade => ({ nome, uf, pop, osm, lat, lon, ibge });

export interface Entendi { /** certa = pode usar direto; duvida = melhor confirmar com a pessoa */ certeza: 'certa' | 'duvida' | 'nenhuma'; lista: Cidade[] }

function procurar(texto: string, uf: string, perto: string): { nota: number; c: Guardada }[] {
  const x = limpar(texto); if (x.length < 2) return [];
  const apelido = APELIDOS[x];
  if (apelido && (!uf || apelido.endsWith(`|${uf}`))) { const c = cidades().find((y) => `${y.nome}|${y.uf}` === apelido); if (c) return [{ nota: 100, c }]; }
  const som = somDe(texto), max = som.length <= 4 ? 1 : som.length <= 8 ? 2 : som.length <= 14 ? 3 : 4, out: { nota: number; c: Guardada }[] = [];
  for (const c of cidades()) {
    if (uf && c.uf !== uf) continue;
    let nota = 0;
    if (c.limpo === x) nota = 100;
    else if (c.som === som) nota = 94;
    else {
      const e = erros(som, c.som, max);
      if (e <= max && som[0] === c.som[0] || e <= 1 && som.length > 4) nota = 90 - (e / Math.max(som.length, c.som.length)) * 110;
      else if (x.length >= 4 && (c.limpo.startsWith(`${x} `) || c.limpo.startsWith(x) && c.limpo.length - x.length < 9)) nota = 74 - Math.min(10, c.limpo.length - x.length) + Math.min(8, Math.log10(c.pop + 1));
      else if (x.length >= 5 && c.limpo.includes(` ${x}`)) nota = 62 + Math.min(8, Math.log10(c.pop + 1));
    }
    if (nota >= 56) out.push({ nota: nota + Math.min(6, Math.log10(c.pop + 1)) + (perto && c.uf === perto ? 5 : 0), c });
  }
  return out.sort((a, b) => b.nota - a.nota || b.c.pop - a.c.pop);
}

/** entende a cidade que a pessoa quis dizer. `ufEmpresa` desempata cidades com o mesmo nome. */
export function entenderCidade(texto: string, ufEmpresa = ''): Entendi {
  const bruto = String(texto ?? '').slice(0, 80).trim(), perto = ufEmpresa.toUpperCase();
  const pedacos = bruto.split(/[,;/()|]|\s[-–—]\s/).map((t) => t.trim()).filter(Boolean);
  if (!pedacos.length) return { certeza: 'nenhuma', lista: [] };
  // o estado: no fim ("Santos SP", "Santos, São Paulo", "Santos - sp")
  let uf = '';
  if (pedacos.length > 1) { const u = siglaDe(pedacos[pedacos.length - 1]); if (u) { uf = u; } }
  const semUf = uf ? pedacos.slice(0, -1) : [...pedacos];
  if (!uf && semUf.length === 1) {
    const p = limpar(semUf[0]).split(' ');
    for (const n of [4, 3, 2, 1]) {
      if (p.length <= n) continue;
      const u = siglaDe(p.slice(-n).join(' ')), resto = p.slice(0, -n).join(' ');
      if (u && (n === 1 && p[p.length - 1].length === 2 || cidades().some((c) => c.uf === u && c.limpo === resto))) { uf = u; semUf[0] = resto; break; }
    }
  }
  const melhor = (lista: { nota: number; c: Guardada }[]): Entendi | null => {
    if (!lista.length) return null;
    const [a, b] = lista, mesmos = lista.filter((x) => x.nota >= a.nota - 14).slice(0, 5);
    const certa = a.nota >= 84 && (!b || a.nota - b.nota >= 4 || b.c.limpo !== a.c.limpo && a.nota >= 99 || a.c.pop > b.c.pop * 5 && a.nota >= b.nota);
    return { certeza: certa ? 'certa' : 'duvida', lista: mesmos.map((x) => publica(x.c)) };
  };
  // "Gonzaga, Santos": o bairro vem antes; a cidade é o último pedaço que existe
  const ordem = [...new Set([...semUf].reverse().flatMap((t) => [limpar(t), limpar(t).replace(SOBRA, ' ').replace(/\s+/g, ' ').trim()]))].filter(Boolean);
  for (const t of ordem) { const l = procurar(t, uf, perto); if (l[0]?.nota >= 84) return melhor(l)!; }
  // "Moema, São Paulo": o estado escrito era a cidade
  if (uf && pedacos.length > 1) { const l = procurar(pedacos[pedacos.length - 1], '', perto); if (l[0]?.nota >= 100 && limpar(pedacos[pedacos.length - 1]).length > 2) return melhor(l)!; }
  // frase comprida: acha o maior nome de cidade dentro dela
  for (const t of ordem) {
    const p = t.split(' ');
    for (let n = Math.min(6, p.length - 1); n >= 1; n--) for (let i = 0; i + n <= p.length; i++) {
      const pedaco = p.slice(i, i + n).join(' '); if (pedaco.length < 4 && !APELIDOS[pedaco]) continue;
      const l = procurar(pedaco, uf, perto).filter((x) => x.c.limpo === pedaco || x.nota >= 100 || n > 1 && x.nota >= 92);
      if (l.length && (n > 1 || l[0].c.pop > 30_000 || uf)) return melhor(l)!;
    }
  }
  for (const u of uf ? [uf, ''] : ['']) for (const t of ordem) { const l = procurar(t, u, perto); if (l.length) return { ...melhor(l)!, certeza: 'duvida' }; }
  return { certeza: 'nenhuma', lista: [] };
}
export const nomeCidade = (c: Pick<Cidade, 'nome' | 'uf'>) => `${c.nome}, ${c.uf}`;
export const kmEntre = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => Math.hypot((a.lat - b.lat) * 111, (a.lon - b.lon) * 111 * Math.cos((a.lat * Math.PI) / 180));
/** as cidades em volta, da mais perto para a mais longe */
export const vizinhas = (c: Cidade, km = 45, max = 12): Cidade[] => cidades().filter((x) => x.osm !== c.osm && Math.abs(x.lat - c.lat) < 1 && kmEntre(x, c) <= km).sort((a, b) => kmEntre(a, c) - kmEntre(b, c)).slice(0, max).map(publica);

type Anel = [number, number][];
/** o ponto fica dentro do contorno da cidade? (GeoJSON Polygon ou MultiPolygon) */
export function dentroDe(geo: { type?: string; coordinates?: unknown } | undefined, lat: number, lon: number): boolean {
  if (!geo?.coordinates || !/Polygon$/.test(geo.type ?? '')) return true; // sem contorno: vale a caixa em volta
  const anel = (a: Anel) => { let d = false; for (let i = 0, j = a.length - 1; i < a.length; j = i++) { const [xi, yi] = a[i], [xj, yj] = a[j]; if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) d = !d; } return d; };
  const partes = (geo.type === 'Polygon' ? [geo.coordinates] : geo.coordinates) as Anel[][];
  return partes.some((p) => anel(p[0]) && !p.slice(1).some(anel));
}
