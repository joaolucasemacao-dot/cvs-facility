// Carrossel que vende, só com o que se sabe da empresa (sem inventar preço, prêmio nem elogio). Puro.
export interface DadosCarrossel { nome: string; faz?: string; segmento?: string; cidade?: string; vende?: string[]; pagamento?: string; oferta?: string }
export interface Lamina { titulo: string; apoio: string; chamada: string; selo: string }
export interface Carrossel { laminas: Lamina[]; legenda: string; hashtags: string[]; assunto: string }

const liso = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** gancho pelo tipo de negócio: fala da vontade do cliente, não da empresa */
const GANCHOS: [RegExp, string, string][] = [
  [/mercad|hortifru|mercearia|sacolao/, 'Faltou alguma coisa em casa?', 'Mande a sua lista pelo WhatsApp'], [/acougue|carnes|churrasc/, 'Já escolheu a carne do fim de semana?', 'Faça o seu pedido pelo WhatsApp'], [/farmacia|drogaria/, 'Precisa de algo da farmácia?', 'Pergunte pelo WhatsApp'],
  [/pizza/, 'Hoje pede pizza', 'Escolha o sabor e chame a gente'], [/hambur|lanche/, 'Bateu a fome?', 'Seu lanche a uma mensagem de distância'],
  [/restaurante|comida|marmit|buffet|gastron/, 'O almoço de hoje já tem dono', 'Peça sem sair de onde você está'], [/doce|bolo|confeit|acai|sorvet|padaria|cafe/, 'Você merece um doce hoje', 'Escolha o seu e chame a gente'],
  [/odont|dentist/, 'Há quanto tempo você não cuida do sorriso?', 'Marque a sua avaliação pelo WhatsApp'], [/clinic|medic|saude|fisio|psico|nutri/, 'Cuidar de você cabe na agenda', 'Escolha o melhor horário pelo WhatsApp'],
  [/estetic|beleza|salao|cabel|unha|manicure|sobrancel|maquia/, 'Tire um tempo só para você', 'Escolha o horário e a gente cuida do resto'], [/barb/, 'Corte em dia, sem fila', 'Escolha o horário pelo WhatsApp'],
  [/academia|treino|personal|crossfit|pilates/, 'O melhor dia para começar é hoje', 'Venha conhecer e tire suas dúvidas'], [/imobili|imovel|corretor/, 'Seu próximo endereço pode estar aqui', 'Conte o que procura e a gente busca'],
  [/pet|veterin|banho e tosa/, 'Seu pet merece esse carinho', 'Marque o horário pelo WhatsApp'], [/oficina|mecanic|auto|carro|pneu/, 'Barulho estranho no carro?', 'Mande uma mensagem e tire a dúvida'],
  [/roupa|moda|calcad|boutique|loja/, 'Aquela peça que faltava', 'Peça fotos e tamanhos pelo WhatsApp'], [/advoc|advog|jurid/, 'Ficou com dúvida? Fale com quem entende', 'Atendimento pelo WhatsApp'],
  [/contab/, 'Imposto não precisa tirar o seu sono', 'Tire suas dúvidas pelo WhatsApp'], [/curso|escola|aula|idioma/, 'Aprender muda tudo', 'Peça as informações da próxima turma'],
  [/reforma|constru|pintur|eletric|encanad|marcen/, 'Aquela obra que ficou para depois', 'Peça o seu orçamento pelo WhatsApp'], [/limpeza|faxina|dedetiz/, 'Casa limpa, cabeça leve', 'Peça o seu orçamento pelo WhatsApp'],
  [/festa|evento|decora/, 'Sua festa começa aqui', 'Conte a data e a gente ajuda'], [/solar|energia/, 'Quanto você pagou de luz este mês?', 'Peça uma simulação pelo WhatsApp'],
];
const corta = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, '')}`);
const frase = (s: string) => { const t = s.trim().replace(/^(a gente|nós|a empresa) (faz|trabalha com|vende)\s+/i, '').replace(/[.!]+$/, ''); return t.charAt(0).toUpperCase() + t.slice(1); };

export function montarCarrossel(d: DadosCarrossel): Carrossel {
  const tudo = liso([d.segmento || d.nome, d.faz, ...(d.vende ?? [])].filter(Boolean).join(' '));
  const g = GANCHOS.find(([r]) => r.test(tudo)), onde = d.cidade ? ` em ${d.cidade}` : '';
  const vende = (d.vende ?? []).map((x) => { const [nome, preco] = x.split(' · '); return { nome: nome.trim(), preco: (preco ?? '').trim() }; }).filter((x) => x.nome).slice(0, 3);
  const oq = frase(d.faz || d.segmento || '');
  const laminas: Lamina[] = [{ titulo: corta(d.oferta?.trim() || g?.[1] || `${d.nome} está pronta para atender você`, 60), apoio: d.cidade ? `Em ${d.cidade}` : 'Dá uma olhada', chamada: 'Arraste para o lado', selo: '' }];
  if (vende.length) for (const v of vende.slice(0, 2)) laminas.push({ titulo: corta(v.nome, 44), apoio: oq && laminas.length === 1 ? corta(oq, 90) : 'Peça mais detalhes pelo WhatsApp', chamada: 'Eu quero', selo: v.preco });
  else if (oq) laminas.push({ titulo: corta(oq, 70), apoio: 'Conte o que você precisa', chamada: 'Veja como é fácil', selo: '' });
  laminas.push({ titulo: 'É só mandar uma mensagem', apoio: 'Tire dúvidas e combine tudo por lá', chamada: 'Sem complicação', selo: '' });
  laminas.push({ titulo: 'Chame agora no WhatsApp', apoio: g?.[2] || 'A gente responde e ajuda você a escolher', chamada: 'Falar com a gente', selo: '' });
  const lista = vende.length ? `\n\n${vende.map((v) => `✅ ${v.nome}${v.preco ? `: ${v.preco}` : ''}`).join('\n')}` : '';
  const tag = (s: string) => `#${liso(s).replace(/[^a-z0-9]+/g, '')}`;
  return {
    laminas, assunto: [vende[0]?.nome, d.segmento, d.faz].filter(Boolean).join(' ') || d.nome,
    legenda: `${laminas[0].titulo}${/[?!.]$/.test(laminas[0].titulo) ? '' : '.'}\n\n${oq ? `${oq}${onde && !liso(oq).includes(liso(d.cidade!)) ? onde : ''}.` : `${d.nome}${onde}.`}${lista}${d.pagamento ? `\n\n💳 ${frase(d.pagamento)}.` : ''}\n\n👉 Chame no WhatsApp e fale com a gente.`,
    hashtags: [...new Set([d.segmento && tag(corta(d.segmento, 24)), d.cidade && tag(d.cidade), tag(d.nome)].filter((x): x is string => !!x && x.length > 2))],
  };
}
