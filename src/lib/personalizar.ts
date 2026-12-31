// Personalização de cada agente por áudio: perguntas que aparecem enquanto o dono fala.
// As perguntas padrão servem sem IA; com IA, elas são refeitas para o tipo de negócio (ver services/personalizar.ts).
// Puro, para testar. O Hamilton guarda só o que o dono disser; imposto vem do cadastro da empresa.

export type AgentePersonalizavel = 'joe' | 'mac' | 'finn' | 'op' | 'harvey' | 'sherlock' | 'hamilton' | 'espiao';
export const ORDEM: AgentePersonalizavel[] = ['joe', 'mac', 'finn', 'op', 'harvey', 'sherlock', 'hamilton', 'espiao'];

export interface Pergunta { texto: string; palavras: string[] }

const p = (texto: string, palavras: string) => ({ texto, palavras: palavras.split('|') });

export const PERGUNTAS_PADRAO: Record<AgentePersonalizavel, Pergunta[]> = {
  joe: [
    p('Quais são os serviços ou produtos e o preço de cada um?', 'r$|reais|preco|custa|valor|tabela'),
    p('Se o cliente pedir desconto, o que o Joe deve fazer?', 'desconto|abatimento|negoci|mais barato'),
    p('Quais são as formas de pagamento e o parcelamento?', 'pix|cartao|parcel|boleto|dinheiro|vezes'),
    p('Como o Joe deve falar? Mais formal ou descontraído? Como cumprimenta?', 'formal|descontra|simpat|educad|bom dia|ola|oi |tom|jeito'),
    p('Quais perguntas os clientes mais fazem, e o que responder?', 'pergunta|duvida|sempre perguntam|frequente|querem saber'),
    p('O que o Joe nunca pode dizer ou prometer?', 'nunca|nao pode|proibid|jamais|nao prometer'),
    p('Quando o Joe deve chamar você ou uma funcionária?', 'chamar|passar|responsavel|funcionaria|me chama|gerente'),
    p('Como marcar: quanto tempo dura cada atendimento e o que o cliente precisa trazer?', 'dura|minutos|hora|trazer|agend|marcar'),
  ],
  mac: [
    p('Como você quer que o Instagram pareça: cores, estilo, fotos?', 'cor|cores|estilo|foto|elegante|minimal|moderno|clean'),
    p('Quem é o seu público?', 'publico|cliente|mulher|homem|idade|bairro|familia|empresa'),
    p('O que nunca pode aparecer nos posts?', 'nunca|nao pode|proibid|sem autoriza'),
    p('Com que frequência você quer posts e stories?', 'por semana|todo dia|frequen|vezes|diario'),
  ],
  finn: [
    p('Quais são os gastos fixos do mês e em que dia vencem?', 'aluguel|salario|conta|venc|todo mes|fornecedor'),
    p('Como o Milton deve cobrar quem atrasa?', 'cobrar|atras|lembrete|cobranca'),
    p('Quais formas de pagamento você aceita?', 'pix|cartao|boleto|dinheiro'),
    p('Tem alguma meta de faturamento ou limite de gasto?', 'meta|faturar|faturamento|lucro|limite'),
  ],
  op: [
    p('Qual é o horário de funcionamento e quais os dias?', 'segunda|sabado|domingo|horario|abre|fecha|das '),
    p('Quanto tempo dura cada tipo de atendimento?', 'minutos|hora|dura'),
    p('Tem intervalo entre atendimentos ou horário de almoço?', 'intervalo|almoco|pausa'),
    p('Que tarefas da rotina a Lex deve lembrar você?', 'lembrar|tarefa|rotina|toda semana|todo dia'),
  ],
  harvey: [
    p('Você tem contratos com clientes ou fornecedores?', 'contrato|fornecedor'),
    p('Quais documentos e licenças a empresa precisa manter em dia?', 'alvara|licenca|documento|vigilancia|cro|crm|registro'),
    p('Como as pessoas são contratadas: CLT, PJ, autônomo?', 'clt|pj|carteira|autonom|contrat'),
  ],
  sherlock: [
    p('Quantas pessoas trabalham com você e em quais funções?', 'funcionari|pessoas|equipe|recepcion|secretari|trabalham'),
    p('Precisa contratar alguém agora? Para qual função?', 'contratar|vaga|preciso de'),
    p('Que perfil de pessoa combina com a sua empresa?', 'perfil|pontual|simpat|experien|comprometid'),
  ],
  hamilton: [
    p('Quando a nota deve ser emitida: na hora, no dia ou só quando o cliente pede?', 'na hora|no dia|quando pede|emit|sempre'),
    p('O que escrever na descrição da nota?', 'descri|escrev|servico|nota de'),
    p('Para onde vai a nota: e-mail ou WhatsApp do cliente? Tem contador?', 'email|e-mail|whats|contador|mandar|enviar'),
  ],
  espiao: [
    p('O que você quer vender mais nos próximos meses?', 'vender|produto|servico|quero|mais'),
    p('Quem é o seu cliente ideal: idade, lugar, o que essa pessoa procura?', 'cliente|publico|mulher|homem|idade|procura|mora'),
    p('Tem algum concorrente ou anúncio que você admira?', 'concorrente|admiro|gosto|perfil|anuncio|nao tenho'),
    p('O que nunca pode aparecer num anúncio seu?', 'nunca|nao pode|proibid|jamais'),
  ],
};

/** O Joe precisa estar 100% contextualizado: todas as perguntas dele têm resposta ou "não se aplica". */
export const EXIGE_TODAS: Record<AgentePersonalizavel, boolean> = { joe: true, mac: false, finn: false, op: false, harvey: false, sherlock: false, hamilton: false, espiao: false };

export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function respondida(pg: Pergunta, transcricao: string): boolean {
  const t = norm(transcricao);
  return pg.palavras.some((w) => { const x = norm(w).trim(); return x.length >= 2 && t.includes(x); });
}

/** Qual pergunta mostrar agora: a próxima que ainda não foi respondida (troca a cada ~25 s se a pessoa não tocar nela). */
export function perguntaDaVez(perguntas: Pergunta[], transcricao: string, segundos: number): { atual: number; respondidas: boolean[] } {
  const respondidas = perguntas.map((pg) => respondida(pg, transcricao));
  const faltam = perguntas.map((_, i) => i).filter((i) => !respondidas[i]);
  return { atual: faltam.length ? faltam[Math.floor(segundos / 25) % faltam.length] : -1, respondidas };
}

/** Limpa perguntas vindas da IA (texto curto, palavras simples) e completa com as padrão se faltar. */
export function validarPerguntas(lista: unknown, padrao: Pergunta[]): Pergunta[] {
  const ok = (Array.isArray(lista) ? lista : [])
    .map((x) => x as Partial<Pergunta>)
    .filter((x) => typeof x.texto === 'string' && x.texto.trim().length >= 8 && x.texto.length <= 220)
    .map((x) => ({ texto: x.texto!.trim(), palavras: (Array.isArray(x.palavras) ? x.palavras : []).filter((w): w is string => typeof w === 'string' && w.trim().length >= 2 && w.length <= 30).map((w) => norm(w).trim()).slice(0, 10) }))
    .filter((x) => x.palavras.length > 0)
    .slice(0, 10);
  return ok.length >= 3 ? ok : padrao;
}
