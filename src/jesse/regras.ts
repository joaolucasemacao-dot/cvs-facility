// Regras puras da Jesse (testáveis sem navegador).
import type { PlanoArte } from '../store/types';
import { contraste, lumHex } from './cores.ts';

// ---------------- números inventados ----------------
/** Preços, porcentagens, telefones e números que aparecem no texto mas não vieram do cliente. */
export function numerosInventados(texto: string, fontes: string): string[] {
  const limpa = (s: string) => s.replace(/[^\d]/g, '');
  const permitidos = new Set((fontes.match(/\d[\d.,]*/g) ?? []).map(limpa).filter(Boolean));
  const tudo = limpa(fontes);
  const achados = texto.match(/(R\$\s?\d[\d.,]*)|(\d+[\d.,]*\s?%)|(\(?\d{2}\)?\s?\d{4,5}-?\d{4})|(\b\d{2,}[\d.,]*\b)/g) ?? [];
  return [...new Set(achados.filter((a) => { const n = limpa(a); return n && !permitidos.has(n) && !tudo.includes(n); }))];
}

export function encurtar(t: string): string {
  const p = t.split(/\s+/).filter(Boolean);
  return p.length > 3 ? p.slice(0, Math.max(3, p.length - 2)).join(' ') : t.slice(0, 28);
}

const CORES_NOMES: [RegExp, string][] = [
  [/azul( marinho)?/, '#1F3A5F'], [/verde/, '#2F6B4F'], [/vermelh/, '#B3261E'], [/rosa/, '#D98BA0'], [/preto|escuro/, '#111111'],
  [/branco|claro/, '#F7F5F0'], [/dourad|ouro/, '#B08D57'], [/bege|areia|nude/, '#E9DFD3'], [/roxo|lilas/, '#5B3F8C'], [/laranja/, '#E07A1F'], [/amarel/, '#F2C230'], [/cinza/, '#8A8A8A'],
];

/** Sem IA: entende pedidos simples de alteração. */
export function alteracaoDemo(texto: string, plano: PlanoArte): { plano: PlanoArte; resposta: string; preferencia: string } {
  const t = texto.toLowerCase();
  const n = { ...plano, paleta: { ...plano.paleta } };
  const feitas: string[] = [];
  const aspas = texto.match(/["“”']([^"“”']{2,80})["“”']/);
  const corNoTexto = () => CORES_NOMES.find(([r]) => r.test(t))?.[1];
  if (/t[ií]tulo/.test(t) && aspas) { n.titulo = aspas[1].trim(); feitas.push('troquei o título'); }
  else if (/t[ií]tulo\s*(para|:)\s*(.+)$/i.test(texto)) { n.titulo = texto.replace(/^.*t[ií]tulo\s*(para|:)\s*/i, '').trim().replace(/[."]+$/, ''); feitas.push('troquei o título'); }
  if (/(apoio|subt[ií]tulo|linha de baixo)/.test(t) && /(tir|remov|sem )/.test(t)) { n.apoio = ''; feitas.push('tirei a linha de apoio'); }
  if (/fundo/.test(t) && corNoTexto()) { n.paleta.fundo = corNoTexto()!; if (contraste(lumHex(n.paleta.fundo), lumHex(n.paleta.texto)) < 4.5) n.paleta.texto = lumHex(n.paleta.fundo) > 0.4 ? '#141414' : '#FFFFFF'; Object.assign(n, fundoVisivel(n, true)); feitas.push(n.layout !== plano.layout ? 'mudei a cor do fundo (e abri espaço para ele aparecer ao lado da foto)' : 'mudei a cor do fundo'); }
  else if (/(cor|destaque|acento)/.test(t) && corNoTexto()) { n.paleta.acento = corNoTexto()!; feitas.push('mudei a cor de destaque'); }
  if (/(mais claro|clarear|iluminar|mais luz)/.test(t)) { n.look = 'clean'; feitas.push('deixei a foto mais clara'); }
  if (/(mais escuro|dram[aá]tic|noir|preto e branco)/.test(t)) { n.look = /preto e branco|noir/.test(t) ? 'noir' : 'cinema'; feitas.push('deixei mais dramático'); }
  if (/(minimal|mais limpo|menos coisa|simples)/.test(t)) { n.layout = 'minimal'; feitas.push('deixei mais minimalista'); }
  if (/(luxo|sofisticad|elegante)/.test(t)) { n.layout = 'luxo'; n.fontes = 'luxo'; feitas.push('deixei mais sofisticado'); }
  if (/(impacto|mais forte|chamativ)/.test(t)) { n.layout = n.fotoKey ? 'impacto' : 'tipografico'; n.fontes = 'impacto'; feitas.push('deixei com mais impacto'); }
  if (/texto (em cima|no topo|para cima)/.test(t)) { n.posicaoTexto = 'topo'; feitas.push('subi o texto'); }
  if (/texto (embaixo|na base|para baixo)/.test(t)) { n.posicaoTexto = 'base'; feitas.push('desci o texto'); }
  if (/(texto|letra).*(maior|ler|legivel|legível)|mais leg[ií]vel/.test(t)) { n.reforco = (n.reforco ?? 0) + 2; feitas.push('reforcei a leitura do texto'); }
  if (/(tir|remov|sem).*(chamada|bot[aã]o)/.test(t)) { n.chamada = ''; feitas.push('tirei a chamada'); }
  if (!feitas.length && aspas) { n.titulo = aspas[1].trim(); feitas.push('troquei o título'); }
  const resposta = feitas.length ? `Pronto: ${feitas.join(', ')}. O resto ficou como estava.` : 'Não entendi exatamente o que mudar sem a inteligência ligada. Tente, por exemplo: título "Novo título", fundo azul, mais claro, mais minimalista.';
  const preferencia = /sempre|prefiro|gosto mais/.test(t) && feitas.length ? feitas.join(', ') : '';
  return { plano: n, resposta, preferencia };
}


// ---------------- texto da arte sem IA (modo básico) ----------------
const TEMPLATES: Record<string, string[]> = {
  odonto: ['Sorria com confiança', 'Seu sorriso em boas mãos', 'Cuidado que aparece no sorriso'],
  saude: ['Cuidado de perto', 'Sua saúde em boas mãos', 'Atenção que faz diferença'],
  beleza: ['Seu momento de cuidado', 'Beleza com calma', 'Feito para você'],
  fitness: ['Seu treino começa hoje', 'Mais forte a cada dia', 'Bora treinar'],
  restaurante: ['Feito para provar', 'Direto da nossa cozinha', 'Sabor que fica'],
  imobiliaria: ['Seu próximo endereço', 'Espaço para viver bem', 'A casa certa'],
  arquitetura: ['Espaços com intenção', 'Projeto que acolhe'],
  barbearia: ['Corte na medida', 'Estilo de verdade', 'Seu estilo, nosso ofício'],
  moda: ['Nova estação', 'Vista sua história', 'Feito para usar'],
  juridico: ['Segurança para decidir', 'Clareza em cada passo'],
  ecommerce: ['Chegou para você', 'Peça já o seu'],
  hotel: ['Fique mais um pouco', 'Seu descanso começa aqui'],
  pet: ['Cuidado com carinho', 'Feito para quem tem pet'],
  educacao: ['Aprender muda tudo', 'Seu próximo passo'],
  tecnologia: ['Simples de usar', 'Tecnologia que resolve'],
};
const TEMPLATE_GERAL = ['Feito com cuidado', 'Pensado para você', 'Detalhes que importam'];

const PALAVRAS_SEGMENTO = /\b(na|no|da|do|de|para a|para o|para|pra|pro)?\s*(minha|nossa|meu|nosso)?\s*(cl[ií]nica( odontol[oó]gica| m[eé]dica)?|consult[oó]rio|academia|restaurante|imobili[aá]ria|barbearia|loja( de roupas| online)?|sal[aã]o|empresa|escrit[oó]rio|pet ?shop|escola|hotel|pousada|lanchonete|pizzaria|padaria|cafeteria)\b\s*/gi;
const ABRE = [
  /^(ei|oi|ol[aá])[,!\s]+/i,
  /^jesse[,:!\s]+/i,
  /^(eu\s+)?(preciso|quero|queria|gostaria|vamos)\s+(de\s+)?/i,
  /^(por favor\s+)?(me\s+)?(faz|fa[cç]a|cria|crie|monta|monte|gera|gere|prepara|prepare|desenvolve|desenvolva|divulga|divulgar|divulgue|anuncia|anunciar|mostra|mostrar|pode fazer|poderia fazer|fazer|criar)\s+/i,
  /^(um|uma|uns|umas|o|a|os|as)\s+/i,
  /^(\d{1,2}|dois|duas|tr[eê]s|quatro|cinco)\s+(?=(novos?\s+|novas?\s+)?(posts?|publica[cç][oõ]es|artes?|stories|pe[cç]as|imagens|vers[oõ]es|op[cç][oõ]es|banners?|flyers?|an[uú]ncios)\b)/i,
  /^(novo|nova)?\s*(post|posts|publica[cç][aã]o|publica[cç][oõ]es|arte|artes|story|stories|thumbnail|miniatura|banner|flyer|panfleto|an[uú]ncio|campanha|capa( de revista)?|pe[cç]as?|imagens|imagem|vers[oõ]es|op[cç][oõ]es|carrossel|outdoor|editorial)\b\s*/i,
  /^(editorial)\s+/i,
  /^(para|pra|pro|no|do|de)\s+(o\s+)?(instagram|youtube|feed|story|stories|tiktok|linkedin|pinterest|facebook)\b[:\s]*/i,
  /^[:\-–—,]\s*/,
  /^(divulgando|anunciando|avisando( que)?|sobre|da|do|de|das|dos|com|mostrando|falando( de| sobre)?|que mostre|que divulgue)\s+/i,
  /^(avisar|avisando|dizer|dizendo|falar|falando|contar|contando|lembrar|lembrando|informar|informando|comunicar|agradecer)\s+(a todos\s+|os clientes\s+)?(que|de que|sobre|o|a|os|as)\s+/i,
  /^(bem\s+)?(minimalista|elegante|sofisticad[oa]|modern[oa]|bonit[oa]|chamativ[oa]|luxuos[oa]|de luxo|clean|discret[oa]|simples)\s+(de|do|da|para|sobre|com)\s+/i,
  /^(parecid[oa]|igual|semelhante)\s+(com|a|ao)\s+(essa|esta|a)\s+refer[eê]ncia[,.\s]*/i,
];

const capitaliza = (t: string) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
const FESTAS: [RegExp, string][] = [[/\bnatal\b/gi, 'Natal'], [/\bano novo\b/gi, 'Ano Novo'], [/\bp[aá]scoa\b/gi, 'Páscoa'], [/\bcarnaval\b/gi, 'Carnaval'], [/\bdia das m[aã]es\b/gi, 'Dia das Mães'], [/\bdia dos pais\b/gi, 'Dia dos Pais'], [/\bblack friday\b/gi, 'Black Friday']];

/** "Jesse, preciso de um post para minha clínica divulgando clareamento dental." → "clareamento dental" */
export function assuntoDoPedido(pedido: string, objetivo = ''): string {
  let t = pedido.trim().replace(/[.!?]+$/, '');
  for (let i = 0; i < 12; i++) {
    const antes = t;
    for (const r of ABRE) t = t.replace(r, '').trim();
    if (objetivo === 'promocao') t = t.replace(/^(a\s+)?promo[cç][aã]o\s+(de|da|do)\s+/i, '').trim();
    t = t.replace(PALAVRAS_SEGMENTO, ' ').replace(/\s{2,}/g, ' ').trim().replace(/^[,:\-–—]\s*|[,:\-–—]\s*$/g, '').trim();
    t = t.replace(/^(nosso|nossa|meu|minha)\s+/i, '').trim();
    if (t === antes) break;
  }
  // condições ficam fora do título (viram selo): "com 30% de desconto", "até sexta"
  t = t.split(/(?:^|\s+)(de\s+(?:r\$\s*)?\d+[\d.,]*(?:\s*reais)?\s+por|por\s+(?:s[oó]\s+|apenas\s+)?(?:r\$\s*)?\d|r\$|a\s+\d+\s*reais|\d+[\d.,]*\s*reais|\d+\s*%|com\s+\d|at[eé]\s|a partir\s|por apenas|por r\$|valendo|v[aá]lid[oa])/i)[0].trim();
  t = t.replace(/\s+(para|pra|aos|a)\s+(todos\s+)?(os\s+)?(meus\s+|nossos\s+)?clientes?$/i, '').trim();
  for (const [r, v] of FESTAS) t = t.replace(r, v);
  return t;
}

/** Condições reais do pedido (desconto e prazo) para o selo — nunca inventa. */
export function seloDoPedido(pedido: string): string {
  const pct = pedido.match(/(\d{1,2})\s?%/);
  const ate = pedido.match(/at[eé]\s+(o dia \d{1,2}(\/\d{1,2})?|\d{1,2}\/\d{1,2}|segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo|amanh[aã]|hoje|o fim do m[eê]s|o fim de semana|dia \d{1,2})/i);
  // "de 200 por 120 reais" → vale o último preço
  const precos = [...pedido.matchAll(/r\$\s*(\d[\d.]*(?:,\d{2})?)|(\d[\d.]*(?:,\d{2})?)\s*reais|\bpor\s+(?:apenas\s+|s[oó]\s+)?(\d[\d.]*(?:,\d{2})?)(?![\d%]|\s*(?:%|dias?|horas?|h\b|min|m[eê]s|anos?|pessoas?|vezes|x\b))/gi)];
  const ult = precos.at(-1);
  const preco = !pct && ult ? `R$ ${(ult[1] ?? ult[2] ?? ult[3]).replace(/[.]$/, '')}` : '';
  return [pct ? `${pct[1]}% OFF` : '', preco, ate ? `Até ${ate[1].toLowerCase()}` : ''].filter(Boolean).join(' · ');
}

export function copiaBasica(pedido: string, segmento: string | null, objetivo: string, empresa: string, variacao = 0): { titulo: string; apoio: string; selo: string } {
  const assunto = assuntoDoPedido(pedido, objetivo);
  const palavras = assunto.split(/\s+/).filter(Boolean);
  const lista = (segmento && TEMPLATES[segmento]) || TEMPLATE_GERAL;
  const modelo = lista[variacao % lista.length];
  const selo = seloDoPedido(pedido);
  if (/^(uma? )?(novidade|promo[cç][aã]o|promo|oferta|surpresa)s?$/i.test(assunto)) return { titulo: `Tem ${assunto.replace(/^uma? /i, '').toLowerCase()} aqui`, apoio: modelo, selo };
  if (palavras.length && palavras.length <= 12 && assunto.length <= 76) return { titulo: capitaliza(assunto), apoio: palavras.join(' ').toLowerCase() === modelo.toLowerCase() ? empresa : modelo, selo };
  if (palavras.length) {
    const parte = assunto.split(/[,.;:]\s+|\s+(?:porque|e tamb[eé]m|que)\s+/i).find((x) => x.split(/\s+/).length >= 2 && x.length <= 76);
    if (parte) return { titulo: capitaliza(parte), apoio: modelo, selo };
    let corte = palavras.slice(0, 11);
    while (corte.length > 3 && /^(d[aeo]s?|n[ao]s?|em|e|a|o|as|os|com|para|pra|por|que|um|uma|todas?|todos?)$/i.test(corte.at(-1)!)) corte = corte.slice(0, -1);
    return { titulo: capitaliza(corte.join(' ')), apoio: modelo, selo };
  }
  return { titulo: modelo, apoio: empresa, selo };
}

/** Legenda pronta sem IA: fala do pedido, com as condições que o dono deu e os dados do cadastro. Nada inventado. */
export function legendaBasica(e: { titulo: string; apoio: string; selo: string; segmento: string | null; empresa: string; endereco: string; variacao: number; objetivo: string; chamada: string }): string {
  const EMOJI: Record<string, string> = { odonto: '🦷', saude: '💙', beleza: '💅', fitness: '💪', restaurante: '😋', imobiliaria: '🏡', arquitetura: '📐', barbearia: '💈', moda: '👗', juridico: '⚖️', ecommerce: '📦', hotel: '🌴', pet: '🐾', educacao: '📚', tecnologia: '📱' };
  const em = /natal/i.test(e.titulo) ? '🎄' : (e.segmento && EMOJI[e.segmento]) || '✨';
  const [a, b] = e.selo.split(' · ');
  const preco = /^R\$/.test(a) ? ` por ${a}` : /%/.test(a) ? ` com ${a.replace(/ OFF/i, ' de desconto')}` : '';
  const prazo = /^At[eé]/i.test(b ?? '') ? b : /^At[eé]/i.test(a) ? a : '';
  const recado = /\b(feliz|boas festas|obrigad)/i.test(e.titulo);
  const gancho = recado ? `${e.titulo}! ${em}` : [`${em} ${e.titulo}${preco}!`, `Olha só: ${e.titulo.charAt(0).toLowerCase()}${e.titulo.slice(1)}${preco} ${em}`, `${e.titulo}${preco}. É pra você ${em}`][e.variacao % 3];
  const meio = recado ? `Toda a equipe da ${e.empresa} agradece a sua companhia. É muito bom ter você com a gente.`
    : `${e.apoio && e.apoio !== e.empresa ? `${e.apoio}. ` : ''}${['Aqui na', 'Vem conhecer a', 'Você encontra na'][e.variacao % 3]} ${e.empresa}.`;
  const linhas = [gancho, meio, prazo ? `⏰ ${prazo.replace(/^at[eé]/i, 'Só até')}.` : '', e.endereco && !recado ? `📍 ${e.endereco}` : '', recado ? '' : e.chamada ? `💬 ${e.chamada}: é só chamar no direct ou no WhatsApp.` : '💬 Conta pra gente nos comentários o que você achou.'];
  return linhas.filter(Boolean).join('\n\n');
}

/** Tira um número inventado do texto sem deixar "por", "de", "a partir de" sobrando. */
export function tirarNumero(texto: string, numero: string): string {
  const n = numero.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return texto
    .replace(new RegExp(`(?:^|\\s+)(?:(?:a partir|apenas|s[oó]|por|de|com|at[eé]|desde|a)\\s+)*${n}(?:\\s*(?:off|de desconto|desconto))?`, 'gi'), '')
    .replace(/\s+(por|de|com|at[eé]|a partir de|apenas|s[oó]|e|ou)\s*$/i, '')
    .replace(/\s{2,}/g, ' ').replace(/\s+([,.!?])/g, '$1').replace(/^[,.\s]+|[,\s]+$/g, '').trim();
}

const LAYOUTS_FOTO_INTEIRA = ['foto-cheia', 'impacto', 'revista', 'luxo'];
/** Pediu outra cor de fundo numa arte em que a foto cobre tudo: muda para um layout em que o fundo aparece. */
export function fundoVisivel(p: PlanoArte, mudouFundo: boolean): PlanoArte {
  if (!mudouFundo || !p.fotoKey || !LAYOUTS_FOTO_INTEIRA.includes(p.layout)) return p;
  return { ...p, layout: p.layout === 'luxo' ? 'minimal' : 'dividido', posicaoTexto: 'centro' };
}
