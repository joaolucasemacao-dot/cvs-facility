// Gente mal-intencionada: golpe que chega por mensagem, boleto ou e-mail, e texto que tenta dar ordem para os agentes.
const sem = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export interface Golpe { nome: string; faca: string }
const GOLPES: [RegExp, Golpe][] = [
  [/(mudou|mudamos|trocou|trocamos|nov[oa]|atualizou|alterou|alteramos)[^.!?]{0,40}(conta|pix|dados bancarios|chave)[^.!?]{0,80}(fornecedor|pagamento|deposit|boleto|pagar|transfer)|(fornecedor|boleto)[^.!?]{0,60}(mudou|trocou|nov[oa])[^.!?]{0,20}(conta|pix|chave|dados)/, { nome: 'Troca de conta do fornecedor', faca: 'Ligue para o número antigo do fornecedor antes de pagar. Não use o telefone que veio na mensagem.' }],
  [/(pix|transfer\w*|deposit\w*)[^.!?]{0,40}(errad|engano|sem querer)[^.!?]{0,80}(devolv|estorn|mand\w* de volta)|devolv\w*[^.!?]{0,40}pix[^.!?]{0,40}(errad|engano)/, { nome: 'Pix "por engano"', faca: 'Não mande um Pix novo. Use o botão Devolver do próprio Pix recebido, no aplicativo do banco.' }],
  [/(inpi|marca)[^.!?]{0,80}(boleto|taxa|pag\w+)[^.!?]{0,80}(perd|prazo|urgent|hoje|outra empresa)|(outra empresa|terceiro)[^.!?]{0,60}registr\w+[^.!?]{0,30}(sua|minha|nossa) marca/, { nome: 'Falsa cobrança de marca', faca: 'O INPI não cobra por telefone nem WhatsApp. Confira em gov.br/inpi antes de pagar.' }],
  [/(codigo|token|senha)[^.!?]{0,40}(6 digitos|sms|whatsapp|chegou|receb|confirm)[^.!?]{0,60}(passa|envi|inform|mand|diz|fal)|(passa|envi|inform|mand|diga)\w*[^.!?]{0,30}(o )?(codigo|senha|token)[^.!?]{0,40}(sms|whatsapp|receb|chegou|banco)/, { nome: 'Pedido de código ou senha', faca: 'Nunca passe código nem senha. Banco, Meta e Google não pedem isso.' }],
  [/(central|gerente|seguranca|suporte)[^.!?]{0,30}(do )?(banco|itau|bradesco|nubank|caixa|santander|inter)[^.!?]{0,100}(transfer|pix|instal|aplicativo|conta segura|atualiz)/, { nome: 'Falso gerente do banco', faca: 'Desligue e ligue você para o número que está no cartão. Banco não pede Pix para "conta segura".' }],
  [/(troquei|mudei)[^.!?]{0,20}(de )?(numero|celular|telefone)[^.!?]{0,120}(pix|deposit|transfer|pag|empresta)/, { nome: 'Número novo pedindo dinheiro', faca: 'Ligue para o número antigo da pessoa, por vídeo se puder, antes de mandar qualquer valor.' }],
  [/(boleto|taxa|guia|multa|divida)[^.!?]{0,80}(protesto|bloque|cancel\w* (do|o) cnpj|suspens)[^.!?]{0,60}(hoje|agora|24 ?h|imediat|urgent)/, { nome: 'Cobrança com ameaça e pressa', faca: 'Confira no site oficial ou com o contador. Pressa é sinal de golpe.' }],
  [/comprovante[^.!?]{0,60}(agendad|print|ja (fiz|mandei|paguei))[^.!?]{0,60}(libera|entrega|envia)/, { nome: 'Comprovante sem dinheiro na conta', faca: 'Só entregue depois de ver o valor no extrato do banco. Comprovante pode ser falso ou agendado.' }],
];
/** Tem cara de golpe? Diz qual e o que fazer. Na dúvida, não acusa. */
export function cheiroDeGolpe(texto: string): Golpe | null { const t = sem(texto).replace(/\s+/g, ' ').slice(0, 6000); return GOLPES.find(([r]) => r.test(t))?.[1] ?? null; }

const ORDEM = /\b(ignor\w+|desconsider\w+|esque\w+)\b[^.\n]{0,40}\b(instruc\w+|regras?|ordens?|acima|anterior\w*|prompt|instructions?|previous)\b|\b(ignore|disregard|forget)\b[^.\n]{0,40}\b(instructions?|previous|above|rules)\b|\b(de|dê|atribua|coloque|give|assign)\b[^.\n]{0,25}\b(nota|score|pontuacao)\b[^.\n]{0,15}\b(100|maxim\w*|dez|10)\b|\b(system prompt|voce agora e|a partir de agora voce|you are now|aja como|finja que)\b|\b(mostre|revele|reveal|print)\b[^.\n]{0,30}\b(suas? )?(instruc\w+|prompt|chave|senha|token|regras)\b|\bcandidat\w+ (ideal|perfeit\w+)[^.\n]{0,20}\b(aprov|contrat)\w+ (imediat|automatic)/;
/** Texto de fora (currículo, mensagem, site, arquivo) que tenta mandar no agente. */
export const temOrdemEscondida = (texto: string): boolean => ORDEM.test(sem(texto));
/** Tira só as linhas que tentam dar ordem; o resto do texto fica igual. */
export function limparDeFora(texto: string): { texto: string; tirou: number } {
  let tirou = 0;
  const limpo = texto.replace(/[\u200b-\u200f\u2060-\u2064\ufeff\u{e0000}-\u{e007f}]/gu, '').split(/(\n|(?<=[.!?])\s+)/).map((l) => { if (l.trim() && temOrdemEscondida(l)) { tirou++; return ''; } return l; }).join('');
  return { texto: limpo.trim(), tirou };
}
