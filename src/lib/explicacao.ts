// "Explique como é a sua empresa": lembretes durante a gravação e leitura básica (sem IA) do que foi dito.
// Puro, para testar. O Hamilton recebe só o que o dono disser: nenhuma regra de imposto sai daqui.

export const MINIMO_SEGUNDOS = 180;

export interface Lembrete { id: string; texto: string; cobre: RegExp; /** só interessa para quem contratou (agente ou ferramenta) */ para?: string }

export const LEMBRETES: Lembrete[] = [
  { id: 'negocio', texto: 'Conte o que a sua empresa faz e para quem.', cobre: /\b(a gente faz|n[oó]s fazemos|somos|trabalhamos com|atendemos|minha empresa|nossa empresa|cl[ií]nica|loja|academia|restaurante|escrit[oó]rio)\b/i },
  { id: 'servicos', texto: 'Quais são os serviços ou produtos, e quanto custa cada um?', cobre: /\b(r\$|reais|pre[cç]o|custa|valor|servi[cç]o|produto|pacote|consulta|sess[aã]o)\b/i },
  { id: 'whatsapp', texto: 'Explique como o WhatsApp deve funcionar: como atender, o que responder e quando passar para você.', cobre: /\b(whats|whatsapp|mensagem|responder|atendimento|atender|cliente pergunta|me chama|passar pra mim|passa pra mim)\b/i },
  { id: 'gastos', para: 'finn|gastos', texto: 'Quais são os gastos fixos do mês? Aluguel, salários, contas, fornecedores…', cobre: /\b(aluguel|sal[aá]rio|conta de luz|[aá]gua|internet|fornecedor|gasto|despesa|pago por m[eê]s|todo m[eê]s)\b/i },
  { id: 'horario', texto: 'Qual é o horário de funcionamento e como funciona a agenda?', cobre: /\b(hor[aá]rio|abre|abrimos|fecha|fechamos|segunda|s[aá]bado|domingo|agenda|marcar|agendamento)\b/i },
  { id: 'instagram', para: 'mac', texto: 'Como deve ser o Instagram: estilo, cores e o que nunca mostrar?', cobre: /\b(instagram|post|story|stories|rede social|redes sociais|foto|cores|minha marca)\b/i },
  { id: 'equipe', para: 'sherlock', texto: 'Quem trabalha com você? Precisa contratar alguém?', cobre: /\b(funcion[aá]ri|equipe|secret[aá]ria|recepcionista|s[oó]cio|contratar|vaga|colaborador)\b/i },
  { id: 'cobranca', texto: 'Como os clientes pagam e como você cobra quem atrasa?', cobre: /\b(pix|cart[aã]o|boleto|parcel|dinheiro|cobrar|cobran[cç]a|atras)\b/i },
  { id: 'anuncios', para: 'espiao', texto: 'O que você quer vender mais? Tem algum concorrente que você admira?', cobre: /\b(concorrent|an[uú]ncio|anunciar|tr[aá]fego|vender mais)\b/i },
  { id: 'contato', texto: 'Em que cidade fica? Qual é o WhatsApp e o Instagram da empresa?', cobre: /\b(cidade|fica em|ficamos em|insta|instagram [eé]|telefone|n[uú]mero)\b/i },
  { id: 'notas', para: 'hamilton', texto: 'Quando a nota fiscal deve ser emitida e o que vai escrito nela?', cobre: /\b(nota|notas|nf|imposto|contador)\b/i },
  { id: 'cuidados', para: 'harvey', texto: 'Tem contratos, documentos ou cuidados legais importantes?', cobre: /\b(contrato|documento|alvar[aá]|licen[cç]a|lgpd|jur[ií]dic|advogad|termo)\b/i },
];

/** Próximo lembrete: pula o que a pessoa já falou; troca a cada ~20 s. */
export function lembreteDaVez(transcricao: string, segundos: number, lista = LEMBRETES): { lembrete: Lembrete | null; cobertos: string[] } {
  const cobertos = lista.filter((l) => l.cobre.test(transcricao)).map((l) => l.id);
  const faltam = lista.filter((l) => !cobertos.includes(l.id));
  if (!faltam.length) return { lembrete: null, cobertos };
  return { lembrete: faltam[Math.floor(segundos / 20) % faltam.length], cobertos };
}

// ---------------- leitura básica (sem IA) ----------------
const DIAS: Record<string, number> = { domingo: 0, segunda: 1, terca: 2, 'terça': 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6, 'sábado': 6 };
const hh = (h: string, m?: string) => `${String(Math.min(23, Number(h))).padStart(2, '0')}:${String(Number(m ?? 0)).padStart(2, '0')}`;

/** "abrimos de segunda a sexta das 8h às 18h" → { abre: '08:00', fecha: '18:00', dias: [1..5] } */
export function horarioFalado(t: string): { abre?: string; fecha?: string; dias?: number[] } {
  const r: { abre?: string; fecha?: string; dias?: number[] } = {};
  const h = t.match(/\b(?:das|de)\s+(\d{1,2})(?:[:h](\d{2}))?\s*(?:h|horas)?\s*(?:[aà]s|até|a)\s+(\d{1,2})(?:[:h](\d{2}))?\s*(?:h|horas)?/i);
  if (h && Number(h[1]) < Number(h[3]) && Number(h[3]) <= 24) { r.abre = hh(h[1], h[2]); r.fecha = hh(h[3], h[4]); }
  const d = t.toLowerCase().match(/\bde\s+(segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo)(?:-feira)?\s+(?:a|at[eé])\s+(segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo)/);
  if (d) {
    const ini = DIAS[d[1].replace('ç', 'c').replace('á', 'a')] ?? DIAS[d[1]];
    const fim = DIAS[d[2].replace('ç', 'c').replace('á', 'a')] ?? DIAS[d[2]];
    if (ini !== undefined && fim !== undefined) {
      const dias: number[] = [];
      for (let i = ini; ; i = (i + 1) % 7) { dias.push(i); if (i === fim || dias.length > 7) break; }
      r.dias = dias.sort((a, b) => a - b);
    }
  }
  return r;
}

export type AgenteConfig = 'joe' | 'mac' | 'finn' | 'op' | 'harvey' | 'sherlock' | 'hamilton' | 'espiao';
const ASSUNTOS: Record<AgenteConfig, RegExp> = {
  joe: /\b(whats|whatsapp|cliente|atend|respond|mensagem|pre[cç]o|valor|or[cç]amento|venda|vender|desconto|promo[cç])/i,
  mac: /\b(instagram|post|story|stories|rede social|redes sociais|foto|marca|cores|propaganda|divulga)/i,
  finn: /\b(gasto|aluguel|conta|pagamento|pago|pagar|sal[aá]rio|despesa|fornecedor|cobr|pix|cart[aã]o|boleto|caixa|lucro|faturamento)/i,
  op: /\b(hor[aá]rio|agenda|reuni[aã]o|marcar|abre|abrimos|fecha|fechamos|segunda|s[aá]bado|domingo|tarefa|organiza)/i,
  harvey: /\b(contrato|documento|alvar[aá]|licen[cç]a|lgpd|jur[ií]dic|advogad|termo|processo)/i,
  hamilton: /\b(nota fiscal|notas fiscais|notas?|nfs?-?e|imposto|simples nacional|mei|contador|cnpj)\b/i,
  sherlock: /\b(funcion[aá]ri|equipe|contrat|vaga|curr[ií]culo|entrevista|colaborador|recepcionista|secret[aá]ria)/i,
  espiao: /\b(concorrent|an[uú]ncio|anunciar|tr[aá]fego|impulsion|p[uú]blico|cliente ideal|vender mais)/i,
};

export function frases(t: string): string[] {
  return t.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+|\s+(?=(?:e |mas )?(?:outra coisa|tamb[eé]m|al[eé]m disso|sobre o|sobre a|no whatsapp|no instagram)\b)/i).map((x) => x.trim()).filter((x) => x.length > 12);
}

/** Separa o que foi dito por agente (cada frase vai para quem cuida daquele assunto). */
export function separarPorAgente(t: string): Partial<Record<AgenteConfig, string>> {
  const r: Partial<Record<AgenteConfig, string[]>> = {};
  for (const f of frases(t)) for (const [ag, re] of Object.entries(ASSUNTOS) as [AgenteConfig, RegExp][]) if (re.test(f)) (r[ag] ??= []).push(f.replace(/[.!?]*$/, '.'));
  const out: Partial<Record<AgenteConfig, string>> = {};
  for (const [ag, l] of Object.entries(r) as [AgenteConfig, string[]][]) out[ag] = `O que o dono explicou: ${l.join(' ')}`.slice(0, 3000);
  return out;
}
