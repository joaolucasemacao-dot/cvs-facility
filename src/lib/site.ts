// O site do cliente: o que ele tem (SiteSpec), como nasce sem IA (siteBasico), como muda por um pedido e como vira página (renderSite).
// Puro: o servidor publica e o app mostra a mesma página. Nada aqui inventa preço, avaliação, prêmio, número ou anos de história.
import { CSS_BASE, CSS_FICHAS, VISUAIS, visualDe, type Cores, type VisualId } from './siteVisuais.ts';
import { acharTema, ENFEITES, faixaDe, letraDe, temasPara, type Tema } from './siteTemas.ts';
import { fichaDe } from './siteFichas.ts';

/** um site precisa de foto: sem isto ele não é criado nem vai ao ar */
export const MIN_FOTOS = 3;
export type SecaoId = 'produtos' | 'destaque' | 'sobre' | 'passos' | 'fotos' | 'dizem' | 'duvidas' | 'lugar';
export const SECOES: { id: SecaoId; nome: string }[] = [{ id: 'produtos', nome: 'O que você vende' }, { id: 'destaque', nome: 'Frase com foto' }, { id: 'sobre', nome: 'Sobre a empresa' }, { id: 'passos', nome: 'Como funciona' }, { id: 'fotos', nome: 'Fotos' }, { id: 'dizem', nome: 'Avaliações' }, { id: 'duvidas', nome: 'Dúvidas' }, { id: 'lugar', nome: 'Onde e quando' }];
export interface SiteSpec {
  visual: VisualId; cores: Cores; ordem: SecaoId[];
  /** o estilo pedido: nome, letra e enfeite. Sem eles, vale o que o visual já tem */
  tema?: string; letra?: string; enfeite?: string;
  titulo: string; texto: string; botao: string; resumo: string;
  /** foto da abertura (chave do arquivo) ou o nome de um desenho */
  capa?: string; desenho?: string;
  /** uma frase grande em cima de uma foto, no meio da página */
  destaque: string;
  produtos: { titulo: string }; sobre: { titulo: string; texto: string };
  passos: { titulo: string; itens: { titulo: string; texto: string }[] }; duvidas: { titulo: string; itens: { pergunta: string; resposta: string }[] };
  fotos: { titulo: string; chaves: string[] }; dizem: { titulo: string }; lugar: { titulo: string }; fim: { titulo: string; texto: string };
}
export interface ProdutoSite { nome: string; preco: number; descricao: string; foto?: string }
export interface DadosSite { nome: string; segmento: string; sobre: string; cidade: string; uf: string; endereco: string; telefone: string; instagram: string; abre: string; fecha: string; dias: number[]; logo?: string; fotos: string[]; produtos: ProdutoSite[]; dizem: { nome: string; texto: string }[]; faq: { pergunta: string; resposta: string }[]; pagamento?: string }

const liso = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const corta = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, ''));
const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- cores ----------
export const HEX = /^#[0-9a-f]{6}$/i;
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lum = (h: string) => { const [r, g, b] = rgb(h).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contraste = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** a cor de letra que dá para ler em cima desse fundo */
const sobre = (fundo: string, c: Cores) => [c.papel, c.tinta, '#ffffff', '#111111'].find((x) => contraste(fundo, x) >= 4.6) ?? (contraste(fundo, '#ffffff') > contraste(fundo, '#111111') ? '#ffffff' : '#111111');
const mistura = (a: string, b: string, q: number) => { const x = rgb(a), y = rgb(b); return `#${x.map((v, i) => Math.round((v * (1 - q) + y[i] * q) * 255).toString(16).padStart(2, '0')).join('')}`; };
export const coresOk = (c: unknown): c is Cores => !!c && typeof c === 'object' && (['papel', 'tinta', 'marca', 'apoio'] as const).every((k) => HEX.test(String((c as Record<string, unknown>)[k]))) && contraste((c as Cores).papel, (c as Cores).tinta) >= 7 && contraste((c as Cores).papel, (c as Cores).marca) >= 1.7;
/** monta as quatro cores a partir de uma só (a cor da logo, ou "quero azul") */
export function coresDe(cor: string, base: Cores): Cores {
  if (!HEX.test(cor)) return base;
  const escuro = lum(base.papel) < 0.2;
  let marca = cor;
  for (let i = 0; i < 12 && contraste(marca, escuro ? '#141414' : '#ffffff') < 5; i++) marca = mistura(marca, escuro ? '#ffffff' : '#000000', 0.12);
  return escuro ? { papel: mistura(cor, '#0c0c0e', 0.88), tinta: mistura(cor, '#ffffff', 0.93), marca, apoio: mistura(cor, '#101014', 0.62) } : { papel: mistura(marca, '#ffffff', 0.95), tinta: mistura(marca, '#0c0c0e', 0.78), marca, apoio: contraste(marca, base.apoio) > 2.2 ? base.apoio : mistura(marca, '#ffffff', 0.78) };
}
const CORES_FALADAS: [RegExp, string][] = [[/azul.?(marinho|escuro)/, '#16345f'], [/azul.?(clar|bebe|ceu)|azulzinh|azul bem clar/, '#1d6fb0'], [/azul/, '#1b5fb8'], [/verde.?(escuro|musgo)/, '#1d4a33'], [/verde/, '#1c7a43'], [/vermelh|vinho/, '#b3202c'], [/laranja/, '#d9560b'], [/amarel|dourad/, '#a87400'], [/rosa|pink/, '#c32a6b'], [/rox|lilas|violeta/, '#6b3fa0'], [/marrom|cafe/, '#6b3f22'], [/pret|cinza/, '#26292e']];

/** a cor que a pessoa falou ("bem azulzinho"), ou nada */
export const corDita = (t: string) => CORES_FALADAS.find(([r]) => r.test(liso(t)))?.[1] ?? '';

// ---------- o que cada ramo costuma dizer (sem número nem promessa) ----------
interface Ramo { r: RegExp; visual: VisualId; titulo: string; texto: string; botao: string; vende: string; passos: [string, string][]; /** a frase grande sobre a foto, quando a do visual não serve */ frase?: string }
const PASSOS_PEDIDO: [string, string][] = [['Escolha', 'Dê uma olhada no que temos e toque no que gostou.'], ['Mande mensagem', 'O pedido vai pelo WhatsApp e a gente confirma com você.'], ['Receba ou retire', 'Combinamos por lá a entrega ou a retirada.']];
const PASSOS_HORA: [string, string][] = [['Conte o que precisa', 'Uma mensagem no WhatsApp já basta.'], ['Escolha o horário', 'A gente mostra os horários livres e você decide.'], ['Venha', 'No dia, é só chegar.']];
const PASSOS_SERVICO: [string, string][] = [['Explique o problema', 'Pode mandar foto, áudio ou vídeo pelo WhatsApp.'], ['Receba o orçamento', 'A gente explica o que precisa ser feito antes de começar.'], ['Fazemos o serviço', 'Tudo combinado com você, do início ao fim.']];
const RAMOS: Ramo[] = [
  { r: /imobil|imove|corretor|loteament|incorporad/, visual: 'morada', titulo: 'O seu próximo endereço', texto: 'Diga o bairro, o tamanho e até quanto quer pagar. A gente manda as opções pelo WhatsApp.', botao: 'Quero ver opções', vende: 'Imóveis', frase: 'Diga como você quer viver. A gente procura.', passos: [['Conte o que procura', 'Bairro, número de quartos e valor já bastam.'], ['Receba as opções', 'Fotos, medidas e preço de cada imóvel no seu WhatsApp.'], ['Marque a visita', 'Você escolhe o dia e a gente leva a chave.']] },
  { r: /seminov|concession|(revenda|loja|venda) de (carro|veic|moto|autom)|\bveiculos\b/, visual: 'oficina', titulo: 'Seu próximo carro está aqui', texto: 'Peça fotos, vídeo e valor pelo WhatsApp.', botao: 'Perguntar de um carro', vende: 'No pátio', frase: 'Veja de perto. Decida sem pressa.', passos: [['Escolha o modelo', 'Ou diga quanto quer pagar e a gente sugere.'], ['Peça um vídeo', 'Mostramos por dentro, por fora e a documentação.'], ['Venha ver', 'Marque o dia e faça o teste.']] },
  { r: /arquitet|design de interior|paisag/, visual: 'morada', titulo: 'Espaços pensados para você', texto: 'Conte o que quer mudar. A conversa começa pelo WhatsApp.', botao: 'Contar a ideia', vende: 'O que fazemos', frase: 'Antes da obra, o desenho certo.', passos: [['Conte a ideia', 'Mande fotos do lugar e o que incomoda hoje.'], ['Veja o projeto', 'Você acompanha e pede mudanças.'], ['Tire do papel', 'Seguimos até ficar pronto.']] },
  { r: /fotograf|filmag|videomaker/, visual: 'revista', titulo: 'Fotos para guardar', texto: 'Conte a data e o que vai acontecer.', botao: 'Ver se a data está livre', vende: 'Ensaios e eventos', frase: 'O dia passa. A foto fica.', passos: [['Diga a data', 'Conferimos a agenda na hora.'], ['Combine o estilo', 'Mande fotos de que você gosta.'], ['Receba as fotos', 'Prazo e quantidade combinados antes.']] },
  { r: /marketing|agencia|software|tecnolog|informatic|sistema/, visual: 'revista', titulo: 'Uma ideia, bem feita', texto: 'Conte o que a sua empresa precisa resolver.', botao: 'Contar o projeto', vende: 'O que fazemos', frase: 'Primeiro entender. Depois fazer.', passos: [['Conte o problema', 'Uma mensagem já basta.'], ['Receba a proposta', 'Com prazo e valor claros.'], ['Acompanhe', 'Você vê cada entrega antes de fechar.']] },
  { r: /pizz/, visual: 'cartaz', titulo: 'Hoje tem pizza', texto: 'Escolha o sabor aqui e peça pelo WhatsApp.', botao: 'Pedir pizza', vende: 'Cardápio', passos: PASSOS_PEDIDO },
  { r: /hambur|burger|lanch|hot ?dog|pastel/, visual: 'cartaz', titulo: 'Bateu fome? Chama', texto: 'Veja o cardápio e peça pelo WhatsApp.', botao: 'Fazer o pedido', vende: 'Cardápio', passos: PASSOS_PEDIDO },
  { r: /restaurant|cantina|italian|massas|bistr|japon|mexic|taco|marmit|churrasc|comida|sushi|buffet|gastron|acougue|carnes/, visual: 'cartaz', titulo: 'Comida boa, sem complicação', texto: 'Veja o que tem hoje e peça pelo WhatsApp.', botao: 'Fazer o pedido', vende: 'Cardápio', passos: PASSOS_PEDIDO },
  { r: /acai|sorvet|gelat|festa|infantil|brinqued|buffet infantil/, visual: 'festa', titulo: 'Alegria a uma mensagem de você', texto: 'Escolha o que quer e combine tudo pelo WhatsApp.', botao: 'Falar no WhatsApp', vende: 'Escolha o seu', passos: PASSOS_PEDIDO },
  { r: /pet|veterin|banho e tosa/, visual: 'festa', titulo: 'Seu bichinho em boas mãos', texto: 'Marque um horário ou tire uma dúvida pelo WhatsApp.', botao: 'Marcar horário', vende: 'O que fazemos por eles', passos: PASSOS_HORA },
  { r: /confeit|bolo|doce|brigadeir|flor|noiv|joia|decorac|artesan/, visual: 'atelie', titulo: 'Feito para o seu dia', texto: 'Conte a data e a ideia. A gente cuida do resto.', botao: 'Fazer uma encomenda', vende: 'Encomendas', passos: [['Conte a ideia', 'Mande a data e, se quiser, uma foto de referência.'], ['Combine os detalhes', 'Acertamos tamanho, sabor e valor pelo WhatsApp.'], ['Receba no dia', 'Pronto e do jeito combinado.']] },
  { r: /barb(e|a)/, visual: 'noite', titulo: 'Corte em dia', texto: 'Escolha o serviço e marque o seu horário pelo WhatsApp.', botao: 'Marcar horário', vende: 'Serviços', passos: PASSOS_HORA },
  { r: /academ|treino|crossfit|luta|tatu|\bbar\b|musica|show/, visual: 'noite', titulo: 'Venha conhecer', texto: 'Tire suas dúvidas e combine a primeira visita pelo WhatsApp.', botao: 'Quero conhecer', vende: 'Opções', passos: PASSOS_HORA },
  { r: /salao|cabel|beleza|estetic|unha|manicur|sobrancel|maquia|spa\b|massag|depila/, visual: 'atelie', titulo: 'Um tempo só para você', texto: 'Escolha o cuidado e marque pelo WhatsApp.', botao: 'Marcar horário', vende: 'Cuidados', passos: PASSOS_HORA },
  { r: /roupa|moda|boutique|calcad|sapat|acessor/, visual: 'atelie', titulo: 'A peça que faltava', texto: 'Veja o que chegou e peça fotos e tamanhos pelo WhatsApp.', botao: 'Perguntar tamanho', vende: 'Na loja', passos: PASSOS_PEDIDO },
  { r: /odont|dentist|clinic|medic|saude|fisio|psico|nutri|pilates|terap|exame|farmac/, visual: 'sereno', titulo: 'Cuidado com calma e atenção', texto: 'Conte o que você sente e marque a sua consulta pelo WhatsApp.', botao: 'Marcar consulta', vende: 'Como podemos ajudar', passos: PASSOS_HORA },
  { r: /mercad|hortifr|mercear|padari|cafe\b|cafeter|loja de bairro|empori|agropec|papelar/, visual: 'feira', titulo: 'Tudo fresquinho, aqui perto', texto: 'Mande a sua lista pelo WhatsApp e a gente separa.', botao: 'Mandar minha lista', vende: 'Para levar hoje', passos: PASSOS_PEDIDO },
  { r: /advoc|advog|jurid|contab|consultor|imobil|corret|segur|arquitet|despachan/, visual: 'gabinete', titulo: 'Clareza para decidir melhor', texto: 'Explique a sua situação e receba orientação de quem entende.', botao: 'Falar com a gente', vende: 'Em que ajudamos', passos: [['Conte o caso', 'Um resumo pelo WhatsApp já ajuda.'], ['Marcamos uma conversa', 'Entendemos o que você precisa e explicamos os caminhos.'], ['Cuidamos do resto', 'Você acompanha cada passo.']] },
  { r: /mecanic|oficina|auto|carro|moto|pneu|constru|reforma|eletric|encanad|pintur|marcen|serralh|dedetiz|limpez|solar|refriger|ar.condicion|transport|frete|mudanc|chaveir|assisten|manuten/, visual: 'oficina', titulo: 'Resolvido, sem dor de cabeça', texto: 'Mande uma foto ou um áudio e receba o orçamento pelo WhatsApp.', botao: 'Pedir orçamento', vende: 'O que a gente faz', passos: PASSOS_SERVICO },
  { r: /curso|escola|aula|idioma|reforco/, visual: 'feira', titulo: 'Aprender muda tudo', texto: 'Peça as informações da próxima turma pelo WhatsApp.', botao: 'Pedir informações', vende: 'Turmas e cursos', passos: PASSOS_HORA },
  { r: /hotel|pousad|turism|viag/, visual: 'noite', titulo: 'Sua próxima parada', texto: 'Diga as datas e veja o que está livre pelo WhatsApp.', botao: 'Ver datas livres', vende: 'Opções', passos: PASSOS_HORA },
];
const FRASES: Record<VisualId, string> = { cartaz: 'A fome chegou. O pedido é por aqui.', feira: 'Faça a lista. A gente separa.', sereno: 'Você conta. A gente escuta com calma.', atelie: 'Cada detalhe é combinado com você.', oficina: 'Você vê o problema. A gente explica o conserto.', gabinete: 'Antes de decidir, entenda os caminhos.', festa: 'O dia é de festa. O trabalho fica com a gente.', noite: 'Escolha o dia. O resto é com a gente.', cantina: 'Puxe a cadeira. A gente cuida do resto.', revista: 'Olhe com calma. Depois, conversamos.', morada: 'Diga como você quer viver. A gente procura.' };
const GERAL: Ramo = { r: /./, visual: 'sereno', titulo: 'Estamos aqui para ajudar', texto: 'Conte o que você precisa e a gente responde pelo WhatsApp.', botao: 'Falar no WhatsApp', vende: 'O que oferecemos', passos: PASSOS_HORA };
/** a frase com foto vem depois do sobre: duas fotos grandes coladas cansam */
export const comDestaque = <T,>(o: T[]): (T | 'destaque')[] => { const i = o.indexOf('sobre' as T) + 1 || 1; return [...o.slice(0, i), 'destaque', ...o.slice(i)]; };
export const ramoDe = (d: Pick<DadosSite, 'segmento' | 'nome' | 'sobre'>): Ramo => { for (const t of [d.segmento, d.nome, d.sobre]) { const r = t && RAMOS.find((x) => x.r.test(liso(t))); if (r) return r; } return GERAL; };

/** o texto do "sobre" sai do que a pessoa contou, nas palavras dela, sem recado interno */
const paraPublico = (s: string) => s.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/).filter((f) => f && !/\b(n[aã]o (conte|diga|fale)|gast|despesa|imposto|fornecedor|lucro|funcion[aá]rio|sal[aá]rio|quero que|responda|joe|agente|cobran[cç]a|cliente que)\b/i.test(f)).join(' ');
/** veste o site com um estilo, sem tocar nos textos nem nas fotos */
export const vestir = (s: SiteSpec, t: Tema, variacao = 0): SiteSpec => ({ ...s, visual: t.visual, letra: t.letra, enfeite: t.enfeite, tema: t.nome, cores: t.cores[variacao % t.cores.length] });
export function siteBasico(d: DadosSite, variacao = 0): SiteSpec {
  const r = ramoDe(d), v = visualDe(r.visual), sobreTexto = corta(paraPublico(d.sobre), 420);
  return arrumar({
    visual: v.id, cores: v.paletas[variacao % v.paletas.length], ordem: ['produtos', 'sobre', 'destaque', 'passos', 'fotos', 'dizem', 'duvidas', 'lugar'],
    titulo: r.titulo, texto: d.cidade && !r.texto.includes(' em ') ? `${r.texto.replace(/\.$/, '')}. Atendemos em ${d.cidade}.` : r.texto, botao: r.botao,
    resumo: corta(`${d.nome}${d.segmento ? `, ${d.segmento.toLowerCase()}` : ''}${d.cidade ? ` em ${d.cidade}` : ''}. ${r.texto}`, 155),
    destaque: r.frase ?? FRASES[v.id], produtos: { titulo: r.vende }, sobre: { titulo: v.id === 'gabinete' ? 'Quem somos' : `Prazer, ${d.nome}`, texto: sobreTexto },
    passos: { titulo: 'Como funciona', itens: r.passos.map(([titulo, texto]) => ({ titulo, texto })) }, duvidas: { titulo: 'Antes de você perguntar', itens: d.faq.slice(0, 6) },
    fotos: { titulo: 'Dê uma olhada', chaves: d.fotos.slice(0, 6) }, dizem: { titulo: 'O que falam da gente' }, lugar: { titulo: 'Onde e quando' }, fim: { titulo: 'Vamos conversar?', texto: 'Mande uma mensagem. A gente responde pelo WhatsApp.' },
  }, d);
}

// ---------- conferir o que veio da IA ou do outro aparelho ----------
const txt = (v: unknown, n: number, p = '') => { const s = typeof v === 'string' ? v.replace(/\s*[—–]\s*/g, ', ').replace(/[ \t]+/g, ' ').trim() : ''; return s ? corta(s, n) : p; };
const lista = <T>(v: unknown, n: number, f: (x: Record<string, unknown>) => T | null): T[] => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === 'object').slice(0, n).map((x) => f(x as Record<string, unknown>)).filter((x): x is T => !!x);
export function lerSite(x: unknown, base: SiteSpec): SiteSpec {
  const s = (x && typeof x === 'object' ? x : {}) as Record<string, any>, id = VISUAIS.some((v) => v.id === s.visual) ? s.visual as VisualId : base.visual;
  // site feito antes da frase com foto: ela entra logo depois do que vende
  const crua: unknown[] = Array.isArray(s.ordem) ? (typeof s.destaque === 'string' || s.ordem.includes('destaque') ? s.ordem : comDestaque(s.ordem)) : base.ordem;
  const ordem = crua.filter((o: unknown, i: number, l: unknown[]): o is SecaoId => SECOES.some((z) => z.id === o) && l.indexOf(o) === i);
  const novo = Array.isArray(s.ordem); // um site guardado diz tudo, até o que não tem
  return {
    tema: txt(s.tema, 30) || (novo ? undefined : base.tema), letra: letraDe(s.letra) ? String(s.letra) : novo ? undefined : base.letra, enfeite: ENFEITES.includes(s.enfeite) ? String(s.enfeite) : novo ? undefined : base.enfeite,
    visual: id, cores: coresOk(s.cores) ? { papel: s.cores.papel, tinta: s.cores.tinta, marca: s.cores.marca, apoio: s.cores.apoio } : id === base.visual ? base.cores : visualDe(id).paletas[0], ordem: ordem.length ? ordem : base.ordem,
    titulo: txt(s.titulo, 70, base.titulo), texto: txt(s.texto, 190, base.texto), botao: txt(s.botao, 28, base.botao), resumo: txt(s.resumo, 160, base.resumo),
    capa: typeof s.capa === 'string' && /^[\w-]{1,80}$/.test(s.capa) ? s.capa : undefined, desenho: typeof s.desenho === 'string' && /^[a-z0-9-]{1,40}$/.test(s.desenho) ? s.desenho : base.desenho,
    destaque: txt(s.destaque, 90, base.destaque), produtos: { titulo: txt(s.produtos?.titulo, 50, base.produtos.titulo) }, sobre: { titulo: txt(s.sobre?.titulo, 60, base.sobre.titulo), texto: txt(s.sobre?.texto, 900, base.sobre.texto) },
    passos: { titulo: txt(s.passos?.titulo, 50, base.passos.titulo), itens: Array.isArray(s.passos?.itens) ? lista(s.passos.itens, 4, (p) => (txt(p.titulo, 40) ? { titulo: txt(p.titulo, 40), texto: txt(p.texto, 140) } : null)) : base.passos.itens },
    duvidas: { titulo: txt(s.duvidas?.titulo, 50, base.duvidas.titulo), itens: Array.isArray(s.duvidas?.itens) ? lista(s.duvidas.itens, 8, (p) => (txt(p.pergunta, 120) && txt(p.resposta, 400) ? { pergunta: txt(p.pergunta, 120), resposta: txt(p.resposta, 400) } : null)) : base.duvidas.itens },
    fotos: { titulo: txt(s.fotos?.titulo, 50, base.fotos.titulo), chaves: (Array.isArray(s.fotos?.chaves) ? s.fotos.chaves : base.fotos.chaves).filter((k: unknown): k is string => typeof k === 'string' && /^[\w-]{1,80}$/.test(k)).slice(0, 9) },
    dizem: { titulo: txt(s.dizem?.titulo, 50, base.dizem.titulo) }, lugar: { titulo: txt(s.lugar?.titulo, 50, base.lugar.titulo) }, fim: { titulo: txt(s.fim?.titulo, 60, base.fim.titulo), texto: txt(s.fim?.texto, 160, base.fim.texto) },
  };
}
/** abertura com foto quando existe uma boa; senão o visual segura só com letra e desenho */
function arrumar(s: SiteSpec, d: DadosSite): SiteSpec { return s.capa || !d.fotos.length ? s : { ...s, capa: d.fotos[0], fotos: { ...s.fotos, chaves: s.fotos.chaves.filter((k) => k !== d.fotos[0]) } }; }

// ---------- pedir uma mudança sem IA ----------
/** entende os pedidos mais comuns; null quando não entendeu */
export function mudarBasico(pedido: string, s: SiteSpec, d: DadosSite): { site: SiteSpec; fiz: string } | null {
  const t = liso(pedido), tem = (r: RegExp) => r.test(t);
  const entre = pedido.match(/["“”']([^"“”']{2,190})["“”']/)?.[1] ?? pedido.match(/\b(?:para|pra|por|dizendo|escrito)\s*:?\s+(.{2,190})$/i)?.[1]?.replace(/[.!]$/, '');
  if (entre && tem(/titul|frase (grande|principal)|letra grande/)) return { site: { ...s, titulo: corta(maiuscula(entre), 70) }, fiz: 'Troquei o título.' };
  if (entre && tem(/botao/)) return { site: { ...s, botao: corta(maiuscula(entre), 28) }, fiz: 'Troquei o texto do botão.' };
  const v = VISUAIS.find((x) => tem(new RegExp(`\\b${liso(x.nome)}\\b`)));
  const tm = tem(/estilo|tema|visual|jeito|cara de|mais |site|deixa|fa[zc]|quero/) ? acharTema(pedido) : undefined, cor0 = CORES_FALADAS.find(([r]) => tem(r));
  if (tm && !entre && !tem(/^(?:quero |mud\w+ |troc\w+ |coloc\w+ |deix\w+ )?(?:as? |o |em |de )*cor(es)?\b/)) { const w = vestir(s, tm, tm.nome === s.tema ? tm.cores.findIndex((x) => x.marca === s.cores.marca) + 1 : 0); return { site: cor0 && !tm.r.test(cor0[0].source) ? { ...w, cores: coresDe(cor0[1], w.cores) } : w, fiz: `Agora está no estilo ${tm.nome.toLowerCase()}.` }; }
  if (v && v.id !== s.visual && !entre) return { site: { ...s, visual: v.id, cores: v.paletas[0], tema: undefined, letra: undefined, enfeite: undefined }, fiz: `Agora está no visual ${v.nome}.` };
  if (tem(/enfeite|estampa|faixa/) && tem(/\b(tir[ae]|remov|sem)/)) return { site: { ...s, enfeite: undefined }, fiz: 'Tirei o enfeite.' };
  const sec = ([['destaque', /frase com foto|foto com frase|destaque/], ['duvidas', /duvida|pergunta/], ['passos', /como funciona|passos/], ['sobre', /sobre|quem (e|somos)/], ['fotos', /fotos|galeria/], ['dizem', /avaliac|depoiment/], ['lugar', /endereco|horario|onde/], ['produtos', /produto|servico|cardapio|preco/]] as [SecaoId, RegExp][]).find(([, r]) => tem(r));
  if (sec && tem(/\b(tir[ae]|remov|apag|exclu|esconde|sem)/)) return s.ordem.length > 1 && s.ordem.includes(sec[0]) ? { site: { ...s, ordem: s.ordem.filter((o) => o !== sec[0]) }, fiz: 'Tirei essa parte.' } : null;
  if (sec && tem(/\b(volta|coloc|bot[ae]|mostr|adicion|po[er])/) && !s.ordem.includes(sec[0])) return { site: { ...s, ordem: [...s.ordem, sec[0]] }, fiz: 'Coloquei essa parte de volta.' };
  if (sec && tem(/\b(primeir|em cima|antes|comeco|sub[ae])/) && s.ordem.includes(sec[0])) return { site: { ...s, ordem: [sec[0], ...s.ordem.filter((o) => o !== sec[0])] }, fiz: 'Subi essa parte para o começo.' };
  const cor = CORES_FALADAS.find(([r]) => tem(r));
  if (cor) return { site: { ...s, cores: coresDe(cor[1], s.cores) }, fiz: 'Troquei as cores.' };
  if (tem(/\b(outr[ao]|muda|troca|divers|diferente)\b.*\b(cor|cores)\b|\b(cor|cores)\b.*\b(outr|divers|diferente)/)) { const p = visualDe(s.visual).paletas, i = p.findIndex((c) => c.marca === s.cores.marca); return { site: { ...s, cores: p[(i + 1) % p.length] }, fiz: 'Troquei as cores.' }; }
  if (tem(/\bescur/)) return { site: { ...s, visual: 'noite', cores: coresDe(s.cores.marca, visualDe('noite').paletas[0]) }, fiz: 'Deixei o site escuro.' };
  if (tem(/visual|estilo|modelo|refa|do zero|outra cara|mais bonit/)) { const l = temasPara(d.segmento || d.nome), n = l[(l.findIndex((x) => x.nome === s.tema) + 1) % l.length]; return { site: vestir(s, n), fiz: `Agora está no estilo ${n.nome.toLowerCase()}.` }; }
  return null;
}

// ---------- a página ----------
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const real = (v: number) => `R$ ${v.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const hora = (x: string) => { const [h, m] = x.split(':'); return m && m !== '00' ? `${+h}h${m}` : `${+h}h`; };
export function horarioTexto(d: Pick<DadosSite, 'dias' | 'abre' | 'fecha'>): string {
  if (!d.abre || !d.fecha || !d.dias?.length) return '';
  const l = [...new Set(d.dias)].filter((x) => x >= 0 && x < 7).sort((a, b) => (a || 7) - (b || 7)), seguidos = l.every((x, i) => !i || (x || 7) === (l[i - 1] || 7) + 1);
  return `${l.length === 7 ? 'Todos os dias' : maiuscula(seguidos && l.length > 2 ? `${DIAS[l[0]]} a ${DIAS[l[l.length - 1]]}` : l.map((x) => DIAS[x]).join(', '))}, ${hora(d.abre)} às ${hora(d.fecha)}`;
}
export const zapDe = (tel: string) => { const n = tel.replace(/\D/g, ''); return n.length >= 10 && n.length <= 13 ? (n.length <= 11 ? `55${n}` : n) : ''; };
const FONTES: Record<string, [string, string][]> = { cartaz: [['Anton', 'anton'], ['Hanken Grotesk', 'hanken']], feira: [['Gabarito', 'gabarito']], sereno: [['Schibsted Grotesk', 'schibsted']], atelie: [['Gloock', 'gloock'], ['Figtree', 'figtree']], oficina: [['Archivo', 'archivo']], gabinete: [['Literata', 'literata'], ['Hanken Grotesk', 'hanken']], festa: [['Baloo 2', 'baloo'], ['Figtree', 'figtree']], noite: [['Big Shoulders Display', 'bigshoulders'], ['Figtree', 'figtree']], cantina: [['Young Serif', 'youngserif'], ['Hanken Grotesk', 'hanken']], revista: [['Bodoni Moda', 'bodoni'], ['Hanken Grotesk', 'hanken']], morada: [['Marcellus', 'marcellus'], ['Hanken Grotesk', 'hanken']] };
const UM_PESO = new Set(['Anton', 'Gloock', 'Young Serif', 'Marcellus', 'Shippori Mincho', 'Chango', 'Rye', 'Limelight', 'Shrikhand', 'Righteous', 'Alfa Slab One', 'Lilita One', 'Yeseva One']);
const SVG_ZAP = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15L2 22l5.2-1.3A10 10 0 1 0 12 2Zm0 18.1c-1.5 0-3-.4-4.2-1.2l-.3-.1-3 .7.8-2.9-.2-.3A8.1 8.1 0 1 1 12 20.1Zm4.5-6c-.3-.2-1.5-.8-1.7-.9-.2 0-.4-.1-.5.2l-.8.9c-.1.2-.3.2-.5.1a6.6 6.6 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3v-.5l-.8-1.8c-.2-.5-.4-.4-.5-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2c0 1.3.9 2.5 1 2.7.2.2 1.9 2.9 4.6 4 1.7.7 2.3.8 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2l-.5-.3Z"/></svg>';

export interface ComoMostrar { foto: (chave: string) => string; desenho: (nome: string) => string; fonte: (arquivo: string) => string; /** i = posição do produto, ou -1 */ zap: (i: number) => string; url?: string }
export function renderSite(s: SiteSpec, d: DadosSite, m: ComoMostrar): string {
  const v = visualDe(s.visual), c = s.cores, temZap = !!zapDe(d.telefone), L = letraDe(s.letra), fichas = d.produtos.slice(0, 40).map((p) => fichaDe(p, d.segmento)), emFichas = fichas.some(Boolean);
  const img = (k: string, alt: string, extra = 'loading="lazy"') => `<img src="${esc(m.foto(k))}" alt="${esc(alt)}" ${extra}>`;
  const botao = (t: string) => (temZap ? `<a class="bt" href="${esc(m.zap(-1))}">${SVG_ZAP}${esc(t)}</a>` : '');
  const desenho = !s.capa && v.desenho && s.desenho ? s.desenho : '', prod = d.produtos.slice(0, 40), nf = prod.filter((p) => p.foto).length;
  const modo = nf >= 2 && nf === prod.length ? 'grade' : nf && nf >= prod.length / 2 ? 'lista com-foto' : 'lista';
  const tag = temZap ? 'a' : 'div', livres = [...new Set(s.fotos.chaves)].filter((k) => k !== s.capa), usa = (o: SecaoId) => s.ordem.includes(o);
  // cada foto tem um papel: a mais forte abre, uma mostra a empresa, uma segura a frase, e o resto vira galeria
  const fSobre = s.sobre.texto && usa('sobre') ? livres.shift() : undefined, fFrase = s.destaque && usa('destaque') ? livres.shift() : undefined;
  const fatos = [horarioTexto(d), d.endereco || [d.cidade, d.uf].filter(Boolean).join(', ')].filter(Boolean);
  const vitrineDeFichas = () => {
    const al = fichas.some((f) => f?.modo === 'al'), ve = fichas.some((f) => f?.modo === 've'), filtra = al && ve && prod.length > 3;
    return `<section class="pr fch" id="vende"><div class="dentro"><h2>${esc(s.produtos.titulo)}</h2>${filtra ? `${['Todos', 'Comprar', 'Alugar'].map((t, i) => `<input type="radio" name="f" id="f${i}" aria-label="${t}"${i ? '' : ' checked'}>`).join('')}<div class="filtro">${['Todos', 'Comprar', 'Alugar'].map((t, i) => `<label for="f${i}">${t}</label>`).join('')}</div>` : ''}<div class="fichas${prod.length > 2 ? ' tres' : ''}">${prod.map((p, i) => {
      const f = fichas[i];
      return `<${tag} class="ficha${filtra && f?.modo ? ` ${f.modo}` : ''}"${temZap ? ` href="${esc(m.zap(i))}"` : ''}>${p.foto ? img(p.foto, p.nome) : ''}${f?.selo ? `<span class="selo">${esc(f.selo)}</span>` : ''}<span class="valor">${p.preco > 0 ? `${real(p.preco).replace(/,00$/, '')}${f?.modo === 'al' ? ' por mês' : ''}` : 'Consulte o valor'}</span><h3>${esc(p.nome)}</h3>${f?.resto ? `<p>${esc(f.resto)}</p>` : !f && p.descricao ? `<p>${esc(p.descricao)}</p>` : ''}${f?.itens.length ? `<ul>${f.itens.map((x) => `<li>${x.icone}${esc(x.texto)}</li>`).join('')}</ul>` : ''}${temZap ? `<span class="ver">${f?.chamada ?? 'Quero saber mais'}</span>` : ''}</${tag}>`; }).join('')}</div></div></section>`;
  };
  const partes: Record<SecaoId, () => string> = {
    produtos: () => (emFichas ? vitrineDeFichas() : prod.length ? `<section class="pr${modo === 'lista' ? ' lst' : ''}" id="vende"><div class="dentro"><h2>${esc(s.produtos.titulo)}</h2><div class="${modo}">${prod.map((p, i) => {
      const foto = p.foto && modo !== 'lista' ? img(p.foto, p.nome) : modo === 'lista com-foto' ? '<span class="semf"></span>' : '', preco = p.preco > 0 ? `<b>${real(p.preco)}</b>` : temZap ? '<small>Consulte</small>' : '';
      return `<${tag} class="item"${temZap ? ` href="${esc(m.zap(i))}"` : ''}>${foto}${modo === 'grade' ? '<div>' : ''}<h3>${esc(p.nome)}</h3>${preco}${p.descricao ? `<p>${esc(p.descricao)}</p>` : ''}${modo === 'grade' ? '</div>' : ''}</${tag}>`; }).join('')}</div></div></section>` : ''),
    destaque: () => (fFrase ? `<section class="frase"><div class="frase-f">${img(fFrase, '')}</div><p class="dentro">${esc(s.destaque)}</p></section>` : ''),
    sobre: () => (s.sobre.texto ? `<section class="sobre${fSobre ? ' cf' : ''}" id="sobre"><div class="dentro">${fSobre ? `<div class="sobre-f">${img(fSobre, d.nome)}</div><div>` : ''}<h2>${esc(s.sobre.titulo)}</h2><p>${esc(s.sobre.texto)}</p>${fSobre ? '</div>' : ''}</div></section>` : ''),
    passos: () => (s.passos.itens.length > 1 ? `<section class="passos"><div class="dentro"><h2>${esc(s.passos.titulo)}</h2><ol>${s.passos.itens.map((p) => `<li><h3>${esc(p.titulo)}</h3><p>${esc(p.texto)}</p></li>`).join('')}</ol></div></section>` : ''),
    fotos: () => { const l = livres; return l.length ? `<section class="fotos"><div class="dentro"><h2>${esc(s.fotos.titulo)}</h2><div class="g n${Math.min(l.length, 5)}">${l.map((k, i) => img(k, `${d.nome}, foto ${i + 1}`)).join('')}</div></div></section>` : ''; },
    dizem: () => (d.dizem.length ? `<section class="dizem"><div class="dentro"><h2>${esc(s.dizem.titulo)}</h2><div class="g">${d.dizem.slice(0, 6).map((x) => `<blockquote>“${esc(x.texto)}”${x.nome ? `<cite>${esc(x.nome)}</cite>` : ''}</blockquote>`).join('')}</div></div></section>` : ''),
    duvidas: () => (s.duvidas.itens.length ? `<section class="duvidas"><div class="dentro"><h2>${esc(s.duvidas.titulo)}</h2><div>${s.duvidas.itens.map((q) => `<details><summary>${esc(q.pergunta)}</summary><p>${esc(q.resposta)}</p></details>`).join('')}</div></div></section>` : ''),
    lugar: () => {
      const h = horarioTexto(d), onde = [d.endereco, [d.cidade, d.uf].filter(Boolean).join(', ')].filter(Boolean).join(', '), ig = d.instagram.replace(/^@|.*instagram\.com\//g, '').replace(/[^\w.]/g, ''), l: string[] = [];
      if (onde) l.push(`<div><dt>${d.endereco ? 'Endereço' : 'Cidade'}</dt><dd>${d.endereco ? `<a href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(`${d.nome} ${onde}`)}">${esc(onde)}</a>` : esc(onde)}</dd></div>`);
      if (h) l.push(`<div><dt>Horário</dt><dd>${esc(h)}</dd></div>`);
      if (d.pagamento) l.push(`<div><dt>Pagamento</dt><dd>${esc(d.pagamento)}</dd></div>`);
      if (temZap) l.push(`<div><dt>WhatsApp</dt><dd><a href="${esc(m.zap(-1))}">${esc(d.telefone.replace(/^(?:\+?55)?\D*(\d{2})\D*(\d{4,5})\D*(\d{4})$/, '($1) $2-$3'))}</a></dd></div>`);
      if (ig) l.push(`<div><dt>Instagram</dt><dd><a href="https://instagram.com/${ig}">@${ig}</a></dd></div>`);
      return l.length > (temZap ? 1 : 0) ? `<section class="lugar" id="onde"><div class="dentro"><h2>${esc(s.lugar.titulo)}</h2><dl>${l.join('')}</dl></div></section>` : ''; },
  };
  const corpo = s.ordem.map((o) => partes[o]()).join(''), marcaT = contraste(c.marca, c.papel) >= 4.5 ? c.marca : c.tinta;
  const vars = `--papel:${c.papel};--tinta:${c.tinta};--marca:${c.marca};--apoio:${c.apoio};--na-marca:${sobre(c.marca, c)};--no-apoio:${sobre(c.apoio, c)};--marca-t:${marcaT};--claro:${mistura(c.papel, lum(c.papel) > 0.4 ? '#ffffff' : c.tinta, lum(c.papel) > 0.4 ? 0.75 : 0.08)};--linha:${mistura(c.papel, c.tinta, 0.2)};--ft:${L ? `"${L.fontes[0][0]}",Georgia,serif` : v.titulo};--fc:${L ? `"${(L.fontes[1] ?? L.fontes[0])[0]}",system-ui,sans-serif` : v.corpo};--pt:${L ? L.peso : v.id === 'noite' ? 900 : v.id === 'oficina' ? 850 : v.id === 'festa' ? 800 : v.id === 'feira' ? 900 : v.id === 'sereno' ? 600 : v.id === 'revista' ? 500 : 400};--lado:max(20px,min(5vw,64px))`;
  // o título nunca estoura a largura: a maior palavra manda no tamanho
  const maior = Math.max(...s.titulo.split(/\s+/).map((w) => w.length)), aperto = Math.max(0.5, Math.min(1, (v.id === 'cartaz' || v.id === 'noite' ? 11 : v.id === 'oficina' ? 9.5 : 10.5) / maior)) * (s.titulo.length > 44 ? 0.74 : s.titulo.length > 30 ? 0.86 : 1);
  const sl = L ? `h1,h2{font-weight:${L.peso};text-transform:${L.maius ? 'uppercase' : 'none'};${L.css}}` : '';
  /** com letra escolhida, a largura de verdade da letra manda: a maior palavra cabe em 320 px */
  const cabe = (palavra: number, vw: number, px: number, quanto = 86) => { const t = Math.min(vw, quanto / (palavra * (L?.larg ?? 0.56))); return `font-size:clamp(${Math.round(Math.min(px * 0.42, t * 3.2))}px,${t.toFixed(1)}vw,${Math.round(px * Math.max(0.5, Math.min(1, t / vw)))}px)`; };
  const pal = (t: string) => Math.max(4, ...t.split(/\s+/).map((w) => w.length)), baseVw = Number(v.css.match(/h1\{[^}]*font-size:clamp\([\d.]+px,([\d.]+)vw/)?.[1] ?? 12), basePx = Number(v.css.match(/h1\{[^}]*font-size:clamp\([^,]+,[^,]+,([\d.]+)px/)?.[1] ?? 100);
  const folga = L ? Math.min(1.05, 0.5 / L.larg) * (s.titulo.length > 44 ? 0.76 : s.titulo.length > 28 ? 0.88 : 1) : 1;
  const sTam = L ? `h1{${cabe(pal(s.titulo), baseVw * folga, basePx * folga)}}.frase p{${cabe(pal(s.destaque), 9.6 * Math.min(1, 0.56 / L.larg), 76)}}h2{font-size:clamp(28px,${(8.4 * Math.min(1, 0.56 / L.larg)).toFixed(1)}vw,${Math.round(58 * Math.min(1, 0.6 / L.larg))}px)}` : '';
  const cssV0 = aperto < 1 ? v.css.replace(/(h1\{[^}]*font-size:clamp\()([\d.]+)px,([\d.]+)vw,([\d.]+)px/, (_, a, x, y, z) => `${a}${(x * aperto).toFixed(0)}px,${(y * aperto).toFixed(1)}vw,${(z * Math.max(0.72, aperto)).toFixed(0)}px`) : v.css;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>${esc(d.nome)}${d.cidade ? ` em ${esc(d.cidade)}` : ''}</title><meta name="description" content="${esc(s.resumo)}"><meta name="theme-color" content="${/ab\{background:var\(--marca/.test(v.css) ? c.marca : c.papel}"><meta property="og:type" content="website"><meta property="og:locale" content="pt_BR"><meta property="og:title" content="${esc(d.nome)}"><meta property="og:description" content="${esc(s.resumo)}">${m.url ? `<link rel="canonical" href="${esc(m.url)}"><meta property="og:url" content="${esc(m.url)}">` : ''}${s.capa ? `<meta property="og:image" content="${esc(m.foto(s.capa))}">` : ''}${d.logo ? `<link rel="icon" href="${esc(m.foto(d.logo))}">` : ''}<style>${(L?.fontes ?? FONTES[v.id]).map(([f, a]) => `@font-face{font-family:"${f}";src:url("${m.fonte(a)}") format("woff2");font-weight:${UM_PESO.has(f) ? 400 : '100 900'};${f === 'Archivo' ? 'font-stretch:100% 125%;' : ''}font-display:swap}`).join('')}:root{${vars}}${CSS_BASE}${cssV0}${sl}${sTam}${emFichas ? CSS_FICHAS : ''}</style></head><body>${v.id === 'festa' ? faixaDe(s.enfeite, 0) : ''}
<div class="ab${s.capa ? '' : desenho ? ' desenho' : ' so-letra'}"><header class="topo dentro"><a class="nome" href="#topo">${d.logo ? img(d.logo, '', '') : ''}<span>${esc(d.nome)}</span></a><nav>${s.ordem.includes('produtos') && prod.length ? `<a href="#vende">${esc(corta(s.produtos.titulo, 22))}</a>` : ''}${corpo.includes('id="sobre"') ? '<a href="#sobre">Sobre</a>' : ''}${corpo.includes('id="onde"') ? '<a href="#onde">Onde fica</a>' : ''}</nav></header><div class="ab-d" id="topo"><div class="ab-t"><h1>${esc(s.titulo)}</h1><p>${esc(s.texto)}</p>${botao(s.botao)}${fatos.length ? `<ul class="fatos">${fatos.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>${s.capa ? `<div class="ab-f">${img(s.capa, d.nome, 'fetchpriority="high"')}</div>` : desenho ? `<div class="ab-f"><img src="${esc(m.desenho(desenho))}" alt="" width="420" height="420"></div>` : ''}</div></div>
${v.id === 'festa' ? '' : faixaDe(s.enfeite, 0)}<main>${corpo}</main>${faixaDe(s.enfeite, 1)}<section class="fim"><div class="dentro"><h2>${esc(s.fim.titulo)}</h2><p>${esc(s.fim.texto)}</p>${botao(s.botao)}</div></section><footer><span>${esc(d.nome)}</span>${d.cidade ? `<span>${esc([d.cidade, d.uf].filter(Boolean).join(', '))}</span>` : ''}</footer>${temZap ? `<a class="zap" href="${esc(m.zap(-1))}">${SVG_ZAP}Chamar no WhatsApp</a>` : ''}</body></html>`;
}

// ---------- os dados guardados do cliente viram os dados do site ----------
type Solto = Record<string, any>;
export function dadosDoSite(e: Solto): DadosSite {
  const c = (e.company ?? {}) as Solto, f = (e.ferramentas ?? {}) as Solto, a = (e.atendimento ?? {}) as Solto, S = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  return {
    nome: S(c.tradeName) || S(c.name) || 'Nossa empresa', segmento: S(c.segment), sobre: S(c.sobre), cidade: S(c.city), uf: S(c.uf), endereco: S(c.address), telefone: S(c.phone), instagram: S(c.instagram), abre: S(c.openHour), fecha: S(c.closeHour), dias: Array.isArray(c.workDays) ? c.workDays.filter((x: unknown) => typeof x === 'number') : [],
    logo: S(e.brand?.logoKey) || undefined, fotos: [S(c.capa), ...(Array.isArray(c.fotos) ? c.fotos : [])].filter((k, i, l): k is string => typeof k === 'string' && !!k && l.indexOf(k) === i),
    produtos: (Array.isArray(e.produtos) ? e.produtos as Solto[] : []).filter((p) => p && p.ativo !== false && S(p.nome)).slice(0, 40).map((p) => ({ nome: S(p.nome), preco: Number(p.preco) || 0, descricao: corta(S(p.descricao), 170), foto: Array.isArray(p.fotos) ? p.fotos[0]?.key : undefined })),
    dizem: lista(f.dizem, 6, (x) => (S(x.texto) ? { nome: S(x.nome), texto: corta(S(x.texto), 260) } : null)), faq: lista(a.faq, 8, (x) => (S(x.pergunta) && S(x.resposta) ? { pergunta: S(x.pergunta), resposta: S(x.resposta) } : null)), pagamento: corta(S(a.ficha?.pagamento), 120) || undefined,
  };
}
/** todas as fotos que a página mostra: só estas ficam abertas para quem visita */
export const fotosDoSite = (s: SiteSpec, d: DadosSite) => new Set([s.capa, d.logo, ...s.fotos.chaves, ...d.produtos.map((p) => p.foto)].filter((x): x is string => !!x));
export const slugDe = (s: string) => corta(liso(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), 40).replace(/-$/, '');
