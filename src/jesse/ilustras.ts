// Ilustrações da Jesse (Fluent Emoji, da Microsoft, licença MIT): vetoriais, então ficam nítidas em qualquer tamanho.
// Escolhe pelo assunto do pedido; sem assunto claro, pelo segmento da empresa.
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const ASSUNTOS: [RegExp, string][] = [
  [/natal|natalin/, 'christmas-tree'], [/ano novo|reveillon|brinde/, 'clinking-glasses'], [/pascoa|coelh/, 'rabbit-face'],
  [/dia das maes|dia da mulher|namorad/, 'red-heart'], [/dia dos pais/, 'trophy'], [/dia das criancas|brinquedo|infantil/, 'teddy-bear'], [/carnaval/, 'performing-arts'], [/aniversario|festa|comemora/, 'party-popper'],
  [/vestid|saia/, 'dress'], [/camis|blusa|cropped|regata/, 't-shirt'], [/jeans|calca|short|bermuda/, 'jeans'], [/bolsa|mochila/, 'handbag'], [/tenis|corrida/, 'running-shoe'], [/salto|sandalia|sapato|calcado/, 'high-heeled-shoe'], [/oculos/, 'sunglasses'], [/anel|alianca|joia|semijoia|brinco|colar|pulseira/, 'ring'],
  [/clareamento|dent[ae]|dental|sorriso|faceta|implante|aparelho|canal|odonto/, 'tooth'], [/coracao|cardio/, 'anatomical-heart'], [/remedio|farmacia|vitamina/, 'pill'], [/consulta|medic|exame|checkup|check-up/, 'stethoscope'],
  [/unha|manicure|pedicure|esmalt/, 'nail-polish'], [/batom|maquiagem|make\b/, 'lipstick'], [/creme|hidrat|pele|limpeza de pele|facial|skincare|massag|spa\b/, 'lotion-bottle'],
  [/barba|barbear/, 'razor'], [/corte|cabelo|escova|progressiva|mechas|luzes/, 'scissors'],
  [/pizza/, 'pizza'], [/hamburgu|burger|lanche|x-/, 'hamburger'], [/batata/, 'french-fries'], [/hot ?dog|cachorro.quente/, 'hot-dog'], [/sushi|japones|temaki/, 'sushi'], [/taco|mexican|burrito/, 'taco'], [/churrasc|carne|picanha|espet|costela/, 'cut-of-meat'], [/frango|galeto|asinha/, 'poultry-leg'], [/croissant/, 'croissant'], [/pao\b|paes|padaria/, 'baguette-bread'], [/bolo|doce|brigadeiro|confeit|torta|sobremesa/, 'wrapped-gift'], [/sorvete|gelato|acai|picole/, 'ice-cream'], [/cafe\b|cafeteria|cappuc|cha\b/, 'hot-beverage'], [/cerveja|chopp?|happy hour/, 'beer-mug'], [/vinho/, 'wine-glass'], [/drink|caipirinha|suco|bebida/, 'tropical-drink'], [/salada|saudavel|fit\b|marmita|hortifr|sacolao|verdura|fruta/, 'green-salad'], [/mercad|mercear|emporio/, 'shopping-bags'], [/almoco|jantar|prato|buffet|rodizio|restaurante|cardapio/, 'fork-and-knife-with-plate'],
  [/futebol|escolinha/, 'soccer-ball'], [/bike|bicicleta|pedal/, 'bicycle'], [/treino|academia|muscul|personal|crossfit|matricula na academia/, 'flexed-biceps'],
  [/chave|aluguel|alugar/, 'key'], [/casa|apartamento|imovel|terreno|condominio/, 'house-with-garden'], [/sofa|movel|moveis|decora/, 'couch-and-lamp'], [/planta|jardim|paisag/, 'potted-plant'], [/flor|buque/, 'tulip'],
  [/gato|gatinh|felin/, 'cat-face'], [/cachorr|dog|banho e tosa|canin/, 'dog-face'], [/\bpets?\b|racao|veterinar/, 'paw-prints'],
  [/formatura|graduacao/, 'graduation-cap'], [/aula|curso|matricula|escola|reforco|ingles|livro/, 'books'], [/violao|guitarra/, 'guitar'], [/musica|show/, 'musical-notes'], [/celular|smartphone|iphone|capinha/, 'mobile-phone'], [/fone/, 'headphone'], [/sistema|software|automac|tecnolog/, 'gear'],
  [/moto\b|motos|motoc/, 'motorcycle'], [/carro|auto(motiv|mov)|lavagem|lava.?jato|pneu/, 'automobile'], [/oleo|oficina|conserto|manutenc|reparo|encanad/, 'wrench'], [/eletric/, 'high-voltage'], [/obra|reforma|constru|pedreiro/, 'hammer-and-wrench'], [/limpeza|faxina|diarista/, 'broom'], [/agua|piscina/, 'droplet'],
  [/advog|direito|juridic|processo|inventario|contrato/, 'balance-scale'], [/imposto|contab|nota fiscal|\bmei\b/, 'page-facing-up'], [/praia|verao/, 'beach-with-umbrella'], [/viage|viaj|passag|turismo|pacote/, 'airplane'], [/hospedag|hotel|pousada/, 'luggage'], [/foto(s|graf)?|ensaio/, 'camera-with-flash'], [/bebe|gestante|enxoval/, 'baby-bottle'],
  [/entrega|delivery|frete/, 'delivery-truck'], [/feriado|horario|aberto|fechad|fecharemos|agenda/, 'calendar'], [/cupom|black ?friday|liquida|queima|oferta|desconto|promo/, 'shopping-bags'], [/sorteio|brinde|presente|vale/, 'wrapped-gift'], [/lancamento|chegou|novidade|inaugura/, 'rocket'], [/dica|voce sabia|sabia que|cuidados/, 'light-bulb'], [/vaga|contrata|parceria/, 'handshake'], [/obrigad|agradec|client/, 'red-heart'],
];
const DO_SEGMENTO: Record<string, string> = {
  odonto: 'tooth', saude: 'stethoscope', beleza: 'sparkles', fitness: 'flexed-biceps', restaurante: 'fork-and-knife-with-plate', imobiliaria: 'house-with-garden', arquitetura: 'triangular-ruler', barbearia: 'barber-pole', moda: 'shopping-bags',
  juridico: 'balance-scale', ecommerce: 'package', hotel: 'luggage', pet: 'paw-prints', educacao: 'books', tecnologia: 'mobile-phone',
};
export const ILUSTRAS = [...new Set([...ASSUNTOS.map((a) => a[1]), ...Object.values(DO_SEGMENTO), 'star', 'megaphone', 'fire'])];

export function ilustraDoPedido(pedido: string, segmento: string | null, empresa = ''): string {
  const t = norm(pedido);
  // a palavra mais concreta vence: a lista está em ordem (data > produto > tema genérico)
  return ASSUNTOS.find(([r]) => r.test(t))?.[1] ?? ((segmento && DO_SEGMENTO[segmento]) || ASSUNTOS.find(([r]) => r.test(norm(empresa)))?.[1] || 'megaphone');
}

let todas: Promise<Record<string, string>> | null = null;
/** o desenho como endereço de imagem (prévia do site) */
export async function uriDaIlustra(nome?: string): Promise<string> {
  if (!nome) return '';
  try { todas ??= import('./ilustras.json').then((m) => (m.default ?? m) as Record<string, string>).catch((e) => { todas = null; throw e; }); const c = (await todas)[nome]; return c ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 32 32">${c}</svg>`)}` : ''; } catch { return ''; }
}
/** devolve a imagem já no tamanho pedido (nítida); undefined se não deu para carregar */
export async function carregarIlustra(nome: string | undefined, tam: number): Promise<HTMLImageElement | undefined> {
  if (!nome) return undefined;
  try {
    todas ??= import('./ilustras.json').then((m) => (m.default ?? m) as Record<string, string>).catch((e) => { todas = null; throw e; });
    const corpo = (await todas)[nome];
    if (!corpo) return undefined;
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${Math.round(tam)}" height="${Math.round(tam)}" viewBox="0 0 32 32">${corpo}</svg>`)}`;
    await img.decode();
    return img;
  } catch { return undefined; }
}
