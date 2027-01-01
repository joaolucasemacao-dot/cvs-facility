// Harvey: consultoria jurídica, revisão e redação de contratos.
import { regrasPara, respostaDaBase } from '../lib/baseHarvey';
import type { BetaContentBlockParam, BetaMessageParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { getApp } from '../store/store';
import type { LegalDoc } from '../store/types';
import { HARVEY_PROMPT } from '../agents/prompts';
import { aiReady, ask, AIUnavailableError } from '../lib/ai';
import { getBlob } from '../lib/blobs';
import { fileToBase64 } from '../lib/util';
import { downscaleForAI } from '../lib/postStudio';

export const LEGAL_SOURCES = [
  { name: 'Constituição Federal', url: 'https://www.planalto.gov.br/ccivil_03/constituicao/constituicao.htm' },
  { name: 'CLT — Consolidação das Leis do Trabalho', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452.htm' },
  { name: 'Código Civil', url: 'https://www.planalto.gov.br/ccivil_03/leis/2002/l10406compilada.htm' },
  { name: 'Código de Defesa do Consumidor', url: 'https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm' },
  { name: 'LGPD — Lei Geral de Proteção de Dados', url: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm' },
  { name: 'Lei do Inquilinato', url: 'https://www.planalto.gov.br/ccivil_03/leis/l8245.htm' },
  { name: 'Simples Nacional (LC 123/2006)', url: 'https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm' },
  { name: 'ISS (LC 116/2003)', url: 'https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp116.htm' },
  { name: 'Reforma Tributária (LC 214/2025)', url: 'https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm' },
  { name: 'Lei do Estágio (11.788/2008)', url: 'https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2008/lei/l11788.htm' },
];

export const CONTRACT_TEMPLATES = [
  { id: 'servicos', name: 'Prestação de serviços', ask: 'Contrato de prestação de serviços entre a minha empresa e um cliente.' },
  { id: 'trabalho', name: 'Contrato de trabalho (CLT)', ask: 'Contrato individual de trabalho CLT, com período de experiência de 45 + 45 dias.' },
  { id: 'pj', name: 'Prestador PJ', ask: 'Contrato com profissional PJ prestador de serviços, evitando caracterizar vínculo empregatício.' },
  { id: 'nda', name: 'Confidencialidade (NDA)', ask: 'Acordo de confidencialidade bilateral.' },
  { id: 'imagem', name: 'Autorização de uso de imagem', ask: 'Termo de autorização de uso de imagem para redes sociais da empresa, conforme LGPD.' },
  { id: 'lgpd', name: 'Termo de consentimento LGPD', ask: 'Termo de consentimento para tratamento de dados pessoais de clientes.' },
];

const HISTORY_LIMIT = 16;

export async function askHarvey(question: string): Promise<string> {
  const regras = regrasPara(question);
  if (!aiReady()) return regras.length ? respostaDaBase(regras[0]) : 'Essa ainda não está na minha base. Conte com outras palavras ou pergunte sobre contrato, funcionário, troca, cobrança, aluguel ou dados de clientes.';
  const history: BetaMessageParam[] = getApp().harveyChat.slice(-HISTORY_LIMIT).map((m) => ({ role: m.role, content: m.text }));
  while (history.length && history[0].role !== 'user') history.shift();
  const docs = getApp().documents.map((d) => `${d.name} (${d.category})`).join('; ');
  return ask({
    agent: 'harvey', master: HARVEY_PROMPT, effort: 'high',
    extra: [docs ? `## Documentos no cofre\n${docs}` : '', regras.length ? `## Regras conferidas que podem servir (use só se couber no caso)\n${regras.map((r) => `- ${r.titulo}: ${r.resposta} (${r.lei})`).join('\n')}` : ''].filter(Boolean).join('\n\n'),
    messages: [...history, { role: 'user', content: question }],
  });
}

export async function reviewDocument(doc: LegalDoc): Promise<string> {
  if (!aiReady()) throw new AIUnavailableError();
  const blob = await getBlob(doc.fileKey);
  if (!blob) throw new Error('Arquivo não encontrado neste aparelho.');
  let block: BetaContentBlockParam; const fim = doc.name.toLowerCase().split('.').pop() ?? '', tipo = doc.mime && doc.mime !== 'application/octet-stream' ? doc.mime : fim === 'pdf' ? 'application/pdf' : fim === 'txt' ? 'text/plain' : /^(jpe?g|png|webp|heic|heif)$/.test(fim) ? 'image/jpeg' : '';
  if (tipo === 'application/pdf') {
    if (blob.size > 15 * 1024 * 1024) throw new Error('Este PDF é grande demais. Mande só as páginas do contrato, ou fotos delas.');
    block = { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: await fileToBase64(blob) } };
  }
  // foto do celular vem em HEIC ou pesada demais: vai sempre em JPEG, num tamanho que dá para ler
  else if (tipo.startsWith('image/')) block = { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await downscaleForAI(blob, 2200).catch(() => { throw new Error('Não consegui abrir esta foto. Tire um print dela e mande o print.'); }) } };
  else if (tipo.startsWith('text/')) { const t = (await blob.text()).trim(); if (!t) throw new Error('Este arquivo está vazio.'); block = { type: 'text', text: t.slice(0, 200_000) }; }
  else throw new Error('Para análise, envie PDF, imagem ou texto.');
  return ask({
    agent: 'harvey', master: HARVEY_PROMPT, effort: 'high',
    messages: [{ role: 'user', content: [block, { type: 'text', text: `Revise o documento "${doc.name}" (categoria ${doc.category}). Responda em até 150 palavras, com uma linha para cada ponto: o que é o documento; até 3 riscos para a minha empresa, com o nível (alto, médio ou baixo); até 3 coisas que faltam; prazos e datas, se houver. Sem sugerir redação, a não ser que eu peça.` }] }],
  });
}

export async function draftContract(kind: string, details: string): Promise<string> {
  if (!aiReady()) throw new AIUnavailableError();
  return ask({
    agent: 'harvey', master: HARVEY_PROMPT, effort: 'high',
    messages: [{ role: 'user', content: `Redija o seguinte documento completo, pronto para revisão e assinatura: ${kind}\nDetalhes informados pelo dono: ${details || '(nenhum — use campos [ENTRE COLCHETES])'}\nUse os dados da minha empresa como contratante/empregadora quando fizer sentido.` }],
  });
}
