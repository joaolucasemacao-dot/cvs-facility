// O jeito de atender desta empresa: ficha (o que ela vende, regras, pagamento…), perguntas e respostas certas,
// o que fazer quando perguntam o preço, objetivo e tom. Puro: o app e o servidor montam as mesmas instruções.

export type Preco = 'falar' | 'ideia' | 'reuniao';
export type Objetivo = 'agendar' | 'vender' | 'informar';
export type Tom = 'amigo' | 'profissional' | 'divertido';
export type FichaId = 'servicos' | 'funciona' | 'pagamento' | 'entrega' | 'regras' | 'diferenciais' | 'nunca' | 'chamar';
export interface PerguntaCerta { id: string; pergunta: string; resposta: string }
export interface ConfigAtendimento { preco: Preco; objetivo: Objetivo; tom: Tom; emojis: boolean; duracaoMin: number; ficha: Partial<Record<FichaId, string>>; faq: PerguntaCerta[] }

export const ATENDIMENTO_PADRAO: ConfigAtendimento = { preco: 'falar', objetivo: 'agendar', tom: 'amigo', emojis: true, duracaoMin: 60, ficha: {}, faq: [] };

export const FICHA: { id: FichaId; emoji: string; titulo: string; exemplo: string }[] = [
  { id: 'servicos', emoji: '🛍️', titulo: 'O que vende e quanto custa', exemplo: 'Corte masculino: R$ 45\nBarba: R$ 30\nCorte + barba: R$ 65' },
  { id: 'funciona', emoji: '🧭', titulo: 'Como funciona', exemplo: 'O cliente marca um horário, a gente conversa sobre o estilo e o corte leva uns 40 minutos.' },
  { id: 'pagamento', emoji: '💳', titulo: 'Formas de pagamento', exemplo: 'Pix, dinheiro e cartão em até 3x sem juros.' },
  { id: 'entrega', emoji: '📍', titulo: 'Onde atende e entrega', exemplo: 'Atendemos na loja e entregamos em Santos e São Vicente. Taxa de R$ 8.' },
  { id: 'regras', emoji: '📋', titulo: 'Regras da casa', exemplo: 'Para remarcar, avise com 4 horas de antecedência. Troca em até 7 dias.' },
  { id: 'diferenciais', emoji: '⭐', titulo: 'Por que escolher vocês', exemplo: '10 anos no bairro, barbeiros formados e café por conta da casa.' },
  { id: 'nunca', emoji: '🚫', titulo: 'O que nunca dizer ou prometer', exemplo: 'Nunca dar desconto sem falar comigo. Nunca prometer entrega no mesmo dia.' },
  { id: 'chamar', emoji: '🙋', titulo: 'Quando chamar você', exemplo: 'Reclamação, pedido acima de R$ 500 ou se pedirem para falar com o dono.' },
];

/** aceita dados de versões antigas ou incompletas */
export function lerAtendimento(v: unknown): ConfigAtendimento {
  const x = (v ?? {}) as Partial<ConfigAtendimento>, p = ATENDIMENTO_PADRAO;
  const um = <T extends string>(a: unknown, ok: readonly T[], d: T) => (ok.includes(a as T) ? (a as T) : d);
  const dur = Number(x.duracaoMin);
  return {
    preco: um(x.preco, ['falar', 'ideia', 'reuniao'], p.preco), objetivo: um(x.objetivo, ['agendar', 'vender', 'informar'], p.objetivo), tom: um(x.tom, ['amigo', 'profissional', 'divertido'], p.tom),
    emojis: x.emojis !== false, duracaoMin: dur >= 15 && dur <= 480 ? Math.round(dur) : p.duracaoMin,
    ficha: Object.fromEntries(FICHA.map((f) => [f.id, String(x.ficha?.[f.id] ?? '').trim().slice(0, 3000)]).filter(([, t]) => t)),
    faq: (Array.isArray(x.faq) ? x.faq : []).filter((q) => q?.pergunta?.trim() && q?.resposta?.trim()).slice(0, 80),
  };
}

/** fatos da ficha em texto, para todos os agentes lerem */
export const fichaTexto = (c: ConfigAtendimento) => FICHA.filter((f) => c.ficha[f.id]).map((f) => `### ${f.titulo}\n${c.ficha[f.id]}`).join('\n');

const REGRA_PRECO: Record<Preco, string> = {
  falar: 'Perguntou o preço: diga o valor direto, se ele estiver na ficha, nas instruções ou no catálogo, e só isso (o que está incluído, só se ele perguntar). Se o valor não foi informado, diga com naturalidade do que ele depende, faça UMA pergunta que ajude a chegar no valor certo e ofereça resolver isso com a equipe (ou na conversa marcada).',
  ideia: 'Perguntou o preço: dê só uma noção ("a partir de…"), usando o menor valor informado para aquilo, explique em uma frase o que faz o valor mudar e diga que o valor fechado sai na conversa com a equipe. Se nenhum valor foi informado, diga do que depende. Nunca passe a tabela inteira.',
  reuniao: 'Perguntou o preço: NÃO informe valores, nem os que você conhece. Explique com honestidade e simpatia que o valor muda conforme o caso (cite 1 ou 2 fatores reais deste negócio) e que é melhor ver isso na conversa com a equipe, para passar o valor certo. Se a pessoa insistir, reconheça que ela quer uma ideia antes, diga que a equipe passa o valor fechado na conversa, sem compromisso, e pergunte algo sobre o caso dela. Não repita a mesma frase.',
};
const REGRA_OBJETIVO: Record<Objetivo, string> = {
  agendar: 'O próximo passo costuma ser marcar um horário. Ofereça quando a pessoa mostrar interesse ou perguntar por horário, não em toda mensagem.',
  vender: 'O próximo passo costuma ser fechar o pedido por aqui mesmo: ajude a escolher, confirme item, quantidade, entrega ou retirada e forma de pagamento, e avise a equipe com chamar_responsavel quando o pedido estiver fechado. Só marque horário se a pessoa pedir.',
  informar: 'O seu papel é tirar dúvidas muito bem. Não empurre venda nem agendamento: ofereça só se a pessoa pedir ou demonstrar que quer.',
};
const REGRA_TOM: Record<Tom, string> = {
  amigo: 'Tom: profissional e acolhedor, como um atendente simpático que conhece bem a casa. Sem gíria.',
  profissional: 'Tom: profissional e cordial, frases completas, sem gíria.',
  divertido: 'Tom: leve e simpático, com bom humor na medida, sem perder o profissionalismo.',
};

/** Tudo o que molda o atendente a esta empresa. Vai no contexto da IA, logo depois dos dados da empresa. */
export function instrucoesDoAtendimento(c: ConfigAtendimento): string {
  return [
    '## Ficha da empresa (contada pelo dono; é a sua fonte da verdade)',
    fichaTexto(c) || 'O dono ainda não preencheu a ficha. Use os dados da empresa e as instruções gravadas.',
    c.faq.length ? `## Respostas certas (o dono ensinou; use o conteúdo com as suas palavras sempre que a pergunta for parecida)\n${c.faq.map((q) => `- Pergunta: ${q.pergunta.trim()}\n  Resposta certa: ${q.resposta.trim()}`).join('\n')}` : '',
    '## Como atender nesta empresa',
    `- ${REGRA_PRECO[c.preco]}`,
    `- ${REGRA_OBJETIVO[c.objetivo]}`,
    `- ${REGRA_TOM[c.tom]} ${c.emojis ? 'No máximo 1 emoji por mensagem, e nem sempre.' : 'Não use emojis.'}`,
    `- Duração padrão de cada horário: ${c.duracaoMin} minutos.`,
    '- Se a regra de preço acima bater de frente com uma instrução gravada pelo dono, vale a instrução gravada.',
  ].filter(Boolean).join('\n');
}

// ---------------- ordens do dono que dá para cumprir ao pé da letra, mesmo sem IA ----------------
export interface Ordens { inicio: string[]; fim: string[]; chamarDe: string; saudacao: string }
const limpa = (x: string) => x.replace(/^["“'«\s]+|["”'»\s.,;]+$/g, '').trim();
/** "sempre que responder, fale te amo" · "termine com 'Deus abençoe'" · "chame o cliente de meu querido" · "cumprimente com 'Paz!'" */
export function ordensDoDono(textos: string[]): Ordens {
  const o: Ordens = { inicio: [], fim: [], chamarDe: '', saudacao: '' };
  const DIZ = '(?:fal[ae]r?|diz(?:er)?|diga|escrev[ae]r?|coloc(?:a|ar|que)|bot(?:a|ar|e)|acrescent(?:a|ar|e)|mand(?:a|ar|e)|respond(?:a|er))';
  const SEMPRE = '(?:sempre que (?:\\S+ ){0,3}(?:respond\\w*|fal\\w*|atend\\w*|mand\\w*)(?: (?:um[a]?|a|o|as|os|algu[eé]m|cliente|clientes|pergunta|perguntas|mensagem|mensagens|para|pra|ao|aos|qualquer|dele|deles))*|em (?:toda|todas|cada)(?: as?)? (?:resposta|respostas|mensagem|mensagens)|toda (?:resposta|mensagem|vez(?: que \\S+){0,4})|no (?:fim|final) d[ea]s? (?:toda |cada )?(?:as )?(?:resposta|respostas|mensagem|mensagens|conversa))';
  for (const t of textos) for (const f of t.replace(/^O que o dono explicou:\s*/i, '').split(/\n+|(?<=[.!?])\s+(?=[A-ZÀ-Ú"“])/)) {
    let m = f.match(new RegExp(`${SEMPRE}\\W+(?:[^"“.]{0,30}?\\b)??${DIZ}\\s+(?:que |assim:? |tamb[eé]m |sempre |a frase |a palavra )*["“']?([^"”\\n]{2,80})`, 'i')) ?? f.match(new RegExp(`(?:sempre|deve|tem que|precisa) ${DIZ}\\s+["“']([^"”']{2,80})["”']`, 'i'));
    if (m) { const x = limpa(m[1].split(/\s+(?:no (?:fim|final|come[cç]o|in[ií]cio)|depois de|antes de|em toda|em cada|quando|sempre)\b/i)[0]); if (x) (/no (come[cç]o|in[ií]cio)|antes de responder/i.test(f) ? o.inicio : o.fim).push(x); continue; }
    m = f.match(/(?:termin\w*|finaliz\w*|despe[cç]\w*|assin\w*)[^"“.]{0,40}?\b(?:com|dizendo|falando|como)\s+["“']?([^"”\n.]{2,80})/i); if (m && /sempre|toda|mensagem|resposta|conversa/i.test(f)) { o.fim.push(limpa(m[1])); continue; }
    m = f.match(/(?:chame|chamar|trate|tratar)\s+(?:o|os|a|as|todo|todos os|cada)?\s*clientes?\s+(?:de|por|como)\s+["“']?([^"”\n.,]{2,40})/i); if (m) { o.chamarDe = limpa(m[1]); continue; }
    m = f.match(/(?:cumpriment\w*|come[cç]\w*|sa[uú]d\w*|abr[ae]\w*)[^"“.]{0,40}?\b(?:com|dizendo|falando)\s+["“']?([^"”\n.]{2,80})/i); if (m) o.saudacao = limpa(m[1]);
  }
  o.fim = [...new Set(o.fim)].slice(0, 3); o.inicio = [...new Set(o.inicio)].slice(0, 2);
  return o;
}
/** aplica as ordens na mensagem pronta, sem dobrar o que já está nela */
export function aplicarOrdens(texto: string, o: Ordens, primeiroNome: string, primeira: boolean): string {
  const tem = (x: string) => texto.toLowerCase().includes(x.toLowerCase());
  const frase = (x: string) => x.charAt(0).toUpperCase() + x.slice(1) + (/[.!?\p{Extended_Pictographic}]$/u.test(x) ? '' : '.');
  if (o.chamarDe && primeiroNome) texto = texto.replace(new RegExp(`, ${primeiroNome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[!.,?])`), `, ${o.chamarDe}`);
  if (primeira && o.saudacao && !tem(o.saudacao)) texto = `${frase(o.saudacao)} ${texto}`;
  for (const x of o.inicio) if (!tem(x)) texto = `${frase(x)} ${texto}`;
  for (const x of o.fim) if (!tem(x)) texto = `${texto} ${frase(x)}`;
  return texto;
}

// ---------------- leitura básica (sem IA): separa a fala do dono nas partes da ficha ----------------
const ONDE: [FichaId, RegExp][] = [
  ['nunca', /\b(nunca|jamais|proibid\w*|n[aã]o (pode|deve|prometer?|prometa|fal(e|ar)|pass(e|ar)|inform(e|ar)|d(ar|ê)(?!\p{L})))/iu],
  ['chamar', /\b(me cham\w*|me avis\w*|chamar? (eu|o dono|a dona|algu[eé]m)|pass(a|ar) (pra|para) mim|falar comigo)\b/i],
  ['servicos', /(r\$\s*\d|\b\d+([.,]\d+)? ?reais\b|\b(custa|pre[cç]os?|a partir de|vendemos|oferecemos|fazemos|trabalhamos com)\b)/i],
  ['pagamento', /\b(pix|cart[aã]o|boleto|parcel\w*|dinheiro|pagamento)\b/i],
  ['entrega', /\b(entreg\w*|frete|retirada|bairros?|regi[aã]o|atendemos em|ficamos|endere[cç]o|estacionamento|em domic[ií]lio)\b/i],
  ['regras', /\b(remarc\w*|cancel\w*|troca\w*|garantia|devolu\w*|anteced[eê]ncia|prazo|sinal|toler[aâ]ncia)\b/i],
  ['diferenciais', /\b(anos de|diferencial|melhor|qualidade|especialista|formad\w*|artesana\w*|premiad\w*|refer[eê]ncia)\b/i],
  ['funciona', /\b(funciona\w*|primeiro|depois|leva|demora|dura|minutos|avalia[cç][aã]o|etapas?|sess[oõ]\w*|processo)\b/i],
];
export function fichaDaFala(fala: string): Partial<Record<FichaId, string>> {
  const r: Partial<Record<FichaId, string[]>> = {};
  for (const f of fala.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => x.length > 7)) {
    const alvo = ONDE.filter(([, re]) => re.test(f)).map(([id]) => id);
    // proibição e "me chame" mandam na frase inteira; o resto pode caber em até 2 partes
    for (const id of alvo[0] === 'nunca' || alvo[0] === 'chamar' ? [alvo[0]] : alvo.slice(0, 2)) (r[id] ??= []).push(f);
  }
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v!.join(' ')]));
}
/** junta sem repetir nem apagar o que o dono já tinha escrito */
export function somarFicha(antes: ConfigAtendimento['ficha'], novo: ConfigAtendimento['ficha']): ConfigAtendimento['ficha'] {
  const out = { ...antes };
  for (const [k, v] of Object.entries(novo) as [FichaId, string][]) { const a = out[k]?.trim(); if (!v?.trim() || a?.includes(v.trim())) continue; out[k] = a ? `${a}\n${v.trim()}` : v.trim(); }
  return out;
}
/** o que ainda falta contar para ele atender bem, em ordem de importância */
export const faltaNaFicha = (c: ConfigAtendimento) => FICHA.filter((f) => ['servicos', 'funciona', 'pagamento', 'entrega', 'regras'].includes(f.id) && !c.ficha[f.id]);
