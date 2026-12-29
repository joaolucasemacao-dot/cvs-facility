// Prospecção: tipos, públicos sugeridos e regras de e-mail. Puro: o app e o servidor usam o mesmo código.
export type TipoEmail = 'empresa' | 'gmail' | 'lista';
export type Chance = 'boa' | 'media' | 'fora';
export interface Contato {
  id: string; nome: string; email: string; site: string; ramo: string; sobre: string; chance: Chance; motivo: string; marcado: boolean;
  assunto: string; texto: string; estado: 'novo' | 'escrito' | 'fila' | 'enviado' | 'falhou'; erro?: string; enviadoEm?: string;
}
export type Etapa = 'procurando' | 'lendo' | 'peneirando' | 'prontos' | 'escrevendo' | 'escritos' | 'enviando' | 'feito' | 'erro';
export interface Busca {
  id: string; criadaEm: string; tipo: TipoEmail; alvo: string; cidade: string; quantos: number; oferta: string;
  etapa: Etapa; progresso: number; restaS: number; vistos: number; achados: number; recado: string; contatos: Contato[]; proximoEm?: number;
}
export const TRABALHANDO: Etapa[] = ['procurando', 'lendo', 'peneirando', 'escrevendo'];

export const TIPOS: { id: TipoEmail; emoji: string; nome: string; exemplo: string; texto: string }[] = [
  { id: 'empresa', emoji: '🏢', nome: 'E-mail de empresa', exemplo: 'contato@empresa.com.br', texto: 'Empresas com site e e-mail próprio' },
  { id: 'gmail', emoji: '📮', nome: 'Gmail de negócios', exemplo: 'studiodaana@gmail.com', texto: 'Pequenos negócios que divulgam Gmail, Hotmail ou parecidos' },
  { id: 'lista', emoji: '📋', nome: 'Pessoas que já conheço', exemplo: 'cole a sua lista', texto: 'Clientes antigos e contatos que você já tem' },
];

/** públicos que sabemos procurar, com as etiquetas do mapa aberto (OpenStreetMap) */
export const ALVOS: { id: string; nome: string; emoji: string; osm: string[]; diz: RegExp }[] = [
  { id: 'escritorios', nome: 'Escritórios e empresas', emoji: '🏢', osm: ['["office"~"^(company|it|consulting|architect|engineer|insurance|coworking|financial)$"]'], diz: /escrit[oó]rio|empresas?\b|coworking/ },
  { id: 'advogados', nome: 'Advogados', emoji: '⚖️', osm: ['["office"="lawyer"]'], diz: /advoga|jur[ií]dic/ },
  { id: 'contadores', nome: 'Contadores', emoji: '🧮', osm: ['["office"~"^(accountant|tax_advisor)$"]'], diz: /contador|contabil|cont[aá]b/ },
  { id: 'imobiliarias', nome: 'Imobiliárias', emoji: '🏠', osm: ['["office"="estate_agent"]', '["shop"="estate_agent"]'], diz: /imobili|corretor/ },
  { id: 'construtoras', nome: 'Construtoras e materiais', emoji: '🏗️', osm: ['["office"="construction_company"]', '["craft"~"^(builder|electrician|plumber|carpenter)$"]', '["shop"~"^(hardware|doityourself|trade|paint)$"]'], diz: /constru|empreiteir|material|reforma/ },
  { id: 'clinicas', nome: 'Clínicas e consultórios', emoji: '🩺', osm: ['["amenity"~"^(clinic|doctors|dentist)$"]', '["healthcare"]'], diz: /cl[ií]nic|consult[oó]rio|dentist|m[eé]dic|sa[uú]de|psic|fisio/ },
  { id: 'escolas', nome: 'Escolas e cursos', emoji: '🎓', osm: ['["amenity"~"^(school|kindergarten|language_school|college|music_school|driving_school)$"]'], diz: /escola|col[eé]gio|curso|faculdade|creche/ },
  { id: 'hoteis', nome: 'Hotéis e pousadas', emoji: '🏨', osm: ['["tourism"~"^(hotel|guest_house|hostel|motel|apartment)$"]'], diz: /hot[eé]|pousada|hostel/ },
  { id: 'restaurantes', nome: 'Restaurantes e bares', emoji: '🍽️', osm: ['["amenity"~"^(restaurant|bar|cafe|fast_food|pub)$"]'], diz: /restaurant|bar\b|bares|lanchonete|pizzaria|caf[eé]|hamburg/ },
  { id: 'padarias', nome: 'Padarias e mercados', emoji: '🥖', osm: ['["shop"~"^(bakery|supermarket|convenience|butcher|greengrocer|deli)$"]'], diz: /padaria|mercad|a[cç]ougue|hortifr/ },
  { id: 'academias', nome: 'Academias e estúdios', emoji: '🏋️', osm: ['["leisure"~"^(fitness_centre|sports_centre|dance)$"]'], diz: /academia|crossfit|pilates|yoga|est[uú]dio/ },
  { id: 'saloes', nome: 'Salões e barbearias', emoji: '💇', osm: ['["shop"~"^(hairdresser|beauty|cosmetics|massage)$"]'], diz: /sal[aã]o|sal[oõ]es|barbear|est[eé]tic|beleza|manicure/ },
  { id: 'lojas', nome: 'Lojas de roupa e presentes', emoji: '🛍️', osm: ['["shop"~"^(clothes|shoes|gift|jewelry|boutique|fashion_accessories|department_store|furniture|interior_decoration)$"]'], diz: /loja|roupa|boutique|cal[cç]ado|joalheria|m[oó]veis|presente/ },
  { id: 'oficinas', nome: 'Oficinas e autopeças', emoji: '🔧', osm: ['["shop"~"^(car_repair|car_parts|tyres|car|motorcycle)$"]'], diz: /oficina|autope|mec[aâ]nic|carro|moto/ },
  { id: 'pets', nome: 'Pet shops e veterinários', emoji: '🐶', osm: ['["shop"~"^(pet|pet_grooming)$"]', '["amenity"="veterinary"]'], diz: /pet|veterin/ },
  { id: 'farmacias', nome: 'Farmácias', emoji: '💊', osm: ['["amenity"="pharmacy"]'], diz: /farm[aá]c|drogaria/ },
  { id: 'industrias', nome: 'Indústrias e fábricas', emoji: '🏭', osm: ['["man_made"="works"]', '["office"="industrial"]', '["industrial"]'], diz: /ind[uú]stria|f[aá]brica|galp/ },
  { id: 'eventos', nome: 'Espaços de festa e eventos', emoji: '🎉', osm: ['["amenity"~"^(events_venue|conference_centre|theatre|social_centre)$"]'], diz: /festa|evento|buffet|casamento/ },
];
const sem = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const alvoDe = (texto: string) => ALVOS.find((a) => sem(a.nome) === sem(texto)) ?? ALVOS.find((a) => a.diz.test(texto.toLowerCase())) ?? ALVOS.find((a) => a.diz.test(sem(texto))) ?? null;

/** quem costuma comprar de cada tipo de empresa (o dono pode trocar) */
const COMPRAM: [RegExp, string[]][] = [
  [/odont|dent|cl[ií]nic|m[eé]dic|sa[uú]de|psic|fisio|nutri/, ['escritorios', 'escolas', 'academias', 'industrias']],
  [/advoga|jur[ií]d/, ['construtoras', 'imobiliarias', 'contadores', 'clinicas']],
  [/contab|contador/, ['restaurantes', 'lojas', 'clinicas', 'saloes']],
  [/imobili|corretor/, ['construtoras', 'advogados', 'contadores', 'escritorios']],
  [/marketing|ag[eê]ncia|social|design|site|software|tecnologia|sistema|\bti\b/, ['clinicas', 'restaurantes', 'lojas', 'imobiliarias', 'escolas']],
  [/limpeza|facilities|portaria|seguran|dedetiz/, ['escritorios', 'escolas', 'clinicas', 'hoteis', 'industrias']],
  [/marmita|restaurant|pizza|lanch|buffet|doce|bolo|caf[eé]|padaria|comida|hamburg/, ['escritorios', 'escolas', 'eventos', 'industrias']],
  [/barbe|sal[aã]o|beleza|est[eé]tic|manicure/, ['hoteis', 'academias', 'escritorios', 'eventos']],
  [/academia|personal|crossfit|pilates/, ['escritorios', 'clinicas', 'escolas', 'hoteis']],
  [/constru|reforma|pintura|el[eé]tric|encanad|marcen|arquitet|engenh|ar condicionado|solar/, ['imobiliarias', 'hoteis', 'escolas', 'restaurantes', 'industrias']],
  [/roupa|moda|uniforme|estampa|camis|gr[aá]fic|brinde/, ['escolas', 'escritorios', 'restaurantes', 'academias', 'eventos']],
  [/foto|v[ií]deo|evento|festa|decora/, ['eventos', 'hoteis', 'escolas', 'imobiliarias']],
  [/pet|veterin/, ['pets', 'hoteis', 'imobiliarias', 'escritorios']],
  [/oficina|auto|carro|moto|frete|transport|log[ií]st/, ['industrias', 'construtoras', 'escritorios', 'lojas']],
  [/escola|curso|ingl[eê]s|aula|treinamento/, ['escritorios', 'industrias', 'hoteis', 'clinicas']],
];
export function sugerirAlvos(sobreEmpresa: string): string[] {
  const t = sobreEmpresa.toLowerCase();
  const ids = COMPRAM.find(([r]) => r.test(t) || r.test(sem(t)))?.[1] ?? ['escritorios', 'lojas', 'restaurantes', 'clinicas'];
  return ids.map((i) => ALVOS.find((a) => a.id === i)!.nome);
}

// ---------------- e-mails ----------------
export const GRATIS = /^(gmail|googlemail|hotmail|outlook|live|msn|yahoo|ymail|icloud|me|bol|uol|terra|ig|globo|r7|zipmail|oi|protonmail|proton)\.(com|com\.br|net|net\.br|me|br)$/;
const LIXO = /\.(png|jpe?g|gif|webp|svg|css|js|ico|avif|woff2?)$|@(example|exemplo|sentry|wixpress|sentry-next|domain|dominio|seudominio|seusite|email|site|teste?|yourdomain|mysite|2x|3x)\b|^(no-?reply|nao-?responda|naoresponda|postmaster|mailer-daemon|abuse|webmaster|hostmaster|dpo|lgpd|privacidade|privacy|encarregad[oa]|curriculos?|rh|vagas|ouvidoria|denuncia|nome|seunome|seuemail|usuario|user|name|your)@/;
export const emailValido = (e: string) => /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9_-])?@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,18}$/.test(e) && !e.includes('..') && !LIXO.test(e);
export const dominio = (e: string) => e.split('@')[1] ?? '';
export function emailsDoTexto(html: string): string[] {
  const t = html.replace(/&#0*64;|&#x40;|&commat;|%40/gi, '@').replace(/&#0*46;/g, '.').replace(/%20|&nbsp;|\\u003[ce]|\\n/gi, ' ');
  // o começo fixo e os limites evitam que um bloco gigante sem espaços trave o servidor
  return [...new Set((t.match(/(?<![a-z0-9._%+-])[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,5}/gi) ?? []).map((e) => e.toLowerCase().replace(/^[._%+-]+|[.-]+$/g, '')).filter(emailValido))];
}
const DDI2 = /^(com|net|org|gov|edu|adv|ind|eco|med|odo|eng|arq|blog|tur|art)$/;
export const raizDominio = (h: string) => { const p = h.toLowerCase().replace(/^www\./, '').split('.'); return p.slice(p.length > 2 && DDI2.test(p[p.length - 2]) ? -3 : -2).join('.'); };
/** o melhor e-mail de uma empresa para o tipo escolhido (contato@ antes de outros); vazio se nenhum serve */
export function escolherEmail(emails: string[], site: string, tipo: TipoEmail): string {
  let host = ''; try { host = raizDominio(new URL(site).hostname); } catch { /* sem site */ }
  const nota = (e: string) => (host && raizDominio(dominio(e)) === host ? 4 : 0) + (/^(contato|comercial|atendimento|vendas|falecom|faleconosco|info|sac|recepcao|financeiro|adm)/.test(e) ? 2 : 0);
  const serve = emails.filter((e) => (tipo === 'gmail') === GRATIS.test(dominio(e)));
  return serve.sort((a, b) => nota(b) - nota(a))[0] ?? '';
}
/** lista colada: "Ana <ana@x.com>", "Ana; ana@x.com", um por linha ou tudo junto */
export function lerLista(t: string): { nome: string; email: string }[] {
  const vistos = new Set<string>(), out: { nome: string; email: string }[] = [];
  for (const linha of t.split(/\n/)) for (const e of linha.split(/[;,\t](?=[^;,\t]*@)/).length > 1 && (linha.match(/@/g) ?? []).length > 1 ? linha.split(/[;,\t]/) : [linha]) {
    const email = emailsDoTexto(e)[0];
    if (!email || vistos.has(email)) continue;
    vistos.add(email);
    const nome = e.toLowerCase().includes(email) ? (e.slice(0, e.toLowerCase().indexOf(email)) + ' ' + e.slice(e.toLowerCase().indexOf(email) + email.length)).replace(/[<>;,\t"|]+/g, ' ').replace(/\s+/g, ' ').trim() : '';
    out.push({ nome: nome.slice(0, 60) || nomeDoEmail(email), email });
  }
  return out;
}
export const nomeDoEmail = (e: string) => { const x = (GRATIS.test(dominio(e)) ? e.split('@')[0] : raizDominio(dominio(e)).split('.')[0]).replace(/\d+$/, '').replace(/[._-]+/g, ' ').trim(); return x.replace(/(^|\s)\S/g, (c) => c.toUpperCase()) || e; };

// ---------------- mensagem ----------------
export interface QuemEscreve { empresa: string; dono: string; cidade: string; telefone: string; faz: string }
/** mensagem pronta sem a inteligência: curta, com o nome da empresa e o que o dono faz. Nada inventado. */
export function mensagemPadrao(c: Pick<Contato, 'nome'>, q: QuemEscreve, oferta: string, tipo: TipoEmail): { assunto: string; texto: string } {
  const faz = (oferta.trim() || q.faz.trim()).replace(/[.!\s]+$/, '');
  const oi = tipo === 'lista' ? `Olá, ${c.nome}! Tudo bem?` : `Olá, equipe ${c.nome}! Tudo bem?`;
  return {
    assunto: tipo === 'lista' ? `${c.nome}, um recado da ${q.empresa}`.slice(0, 80) : `${c.nome}, tenho uma ideia para vocês`.slice(0, 80),
    texto: [oi, `Aqui é ${q.dono ? `${q.dono}, da ${q.empresa}` : `da ${q.empresa}`}${q.cidade ? `, em ${q.cidade}` : ''}.${faz ? ` ${faz.charAt(0).toUpperCase()}${faz.slice(1)}.` : ''}`,
      tipo === 'lista' ? 'Lembrei de você e queria saber se posso ajudar em algo.' : 'Acho que podemos ajudar vocês também.', 'Posso explicar em duas linhas como funciona? É só responder este e-mail.'].join('\n\n'),
  };
}
export const rodape = (q: QuemEscreve) => `\n\n${[q.dono, q.empresa, [q.cidade, q.telefone].filter(Boolean).join(' · ')].filter(Boolean).join('\n')}\n\nNão quer mais receber? Responda "sair" e eu não escrevo de novo.`;
/** abre o Gmail com tudo preenchido (para quem ainda não conectou) */
export const linkGmail = (c: Pick<Contato, 'email' | 'assunto' | 'texto'>, q: QuemEscreve) => `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(c.email)}&su=${encodeURIComponent(c.assunto)}&body=${encodeURIComponent(c.texto + rodape(q))}`;
/** "3 minutos", "menos de 1 minuto" */
export const falta = (s: number) => (s <= 0 ? 'terminando' : s < 50 ? 'menos de 1 minuto' : `${Math.round(s / 60) || 1} ${Math.round(s / 60) > 1 ? 'minutos' : 'minuto'}`);
export const POR_DIA = 40;
/** qtd(1,'mensagem','mensagens') = "1 mensagem" */
export const qtd = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
