// Sherlock: vagas, triagem de candidatos e comunicação com a equipe (sempre com aprovação do dono).
import { limparDeFora } from '../lib/golpes';
import { n } from '../lib/nomes';
import { getApp } from '../store/store';
import type { Candidate, Job } from '../store/types';
import { SHERLOCK_PROMPT } from '../agents/prompts';
import { aiReady, arr, ask, int, obj, str, structured } from '../lib/ai';
import { waLink } from '../lib/util';

export const JOB_PLATFORMS = [
  { id: 'linkedin', name: 'LinkedIn Vagas', how: 'API de Vagas (parceiros) ou publicação manual guiada' },
  { id: 'indeed', name: 'Indeed', how: 'Indeed Job Sync / XML feed' },
  { id: 'gupy', name: 'Gupy', how: 'API Gupy (plano empresas)' },
  { id: 'infojobs', name: 'InfoJobs', how: 'Integração por feed de vagas' },
  { id: 'catho', name: 'Catho', how: 'Integração por feed de vagas' },
  { id: 'vagas', name: 'Vagas.com', how: 'Integração por feed de vagas' },
  { id: 'solides', name: 'Sólides', how: 'API Sólides' },
  { id: 'whatsapp', name: 'Divulgação no WhatsApp', how: 'Texto pronto para status e grupos' },
];

export async function writeJob(title: string, notes: string): Promise<{ description: string; requirements: string }> {
  if (!aiReady()) {
    const { company } = getApp();
    return {
      description: `A ${company.tradeName || company.name || 'nossa empresa'} está contratando ${title}!\n\nProcuramos uma pessoa comprometida, que goste de gente e queira crescer junto com a equipe.\n\nResponsabilidades:\n• ${notes || 'Atividades da função conforme alinhamento'}\n\nOferecemos ambiente acolhedor, treinamento e oportunidade de crescimento.`,
      requirements: 'Obrigatório: experiência ou vontade de aprender, boa comunicação, pontualidade.\nDesejável: experiência na área.',
    };
  }
  const r = await structured<{ descricao: string; requisitos: string }>({
    agent: 'sherlock', master: SHERLOCK_PROMPT, effort: 'medium',
    content: `Escreva a vaga de "${title}". Observações do dono: ${notes || 'nenhuma'}. Texto pronto para publicar.`,
    schema: obj({ descricao: str('Texto da vaga, até 120 palavras, com quebras de linha'), requisitos: str('Até 5 requisitos, um por linha') }),
  });
  if (!r?.descricao?.trim()) throw new Error(n('O Sherlock não conseguiu escrever a vaga agora. Tente de novo.'));
  return { description: r.descricao.trim(), requirements: String(r.requisitos ?? '').trim() };
}

export async function screenCandidate(cru: Candidate, job: Job): Promise<{ score: number; summary: string }> {
  const l = limparDeFora(cru.resume), c = { ...cru, resume: l.texto }, r = await triagem(c, job);
  return l.tirou ? { ...r, summary: `Atenção: este currículo tinha um texto tentando mandar na nota. Ignorei essa parte.\n${r.summary}` } : r;
}
async function triagem(c: Candidate, job: Job): Promise<{ score: number; summary: string }> {
  if (!aiReady()) {
    const req = (job.requirements + ' ' + job.title).toLowerCase().split(/\W+/).filter((w) => w.length > 4);
    const res = c.resume.toLowerCase();
    const hits = [...new Set(req)].filter((w) => res.includes(w));
    const score = Math.min(95, Math.round(30 + (hits.length / Math.max(1, new Set(req).size)) * 65));
    return { score, summary: `Triagem automática por palavras-chave (${hits.length} correspondências: ${hits.slice(0, 6).join(', ') || 'nenhuma'}). Conecte o cérebro dos agentes para uma análise completa.` };
  }
  const r = await structured<{ nota: number; pontos_fortes: string[]; lacunas: string[]; perguntas: string[] }>({
    agent: 'sherlock', master: SHERLOCK_PROMPT, effort: 'medium',
    content: `Vaga: ${job.title}\nDescrição: ${job.description}\nRequisitos: ${job.requirements}\n\nCandidato: ${c.name}\nCurrículo:\n"""${c.resume}"""`,
    schema: obj({ nota: int('0 a 100'), pontos_fortes: arr(str()), lacunas: arr(str()), perguntas: arr(str('pergunta para a entrevista')) }),
  });
  const list = (v: unknown) => (Array.isArray(v) ? (v.filter((x) => typeof x === 'string') as string[]).slice(0, 3) : []);
  if (typeof r?.nota !== 'number' || Number.isNaN(r.nota)) throw new Error(n('O Sherlock não conseguiu avaliar este currículo agora. Tente de novo.'));
  const summary = `Pontos fortes: ${list(r.pontos_fortes).join('; ') || '—'}\nLacunas: ${list(r.lacunas).join('; ') || 'nenhuma relevante'}\nPerguntas para a entrevista:\n${list(r.perguntas).map((p, i) => `${i + 1}. ${p}`).join('\n')}`;
  return { score: Math.max(0, Math.min(100, Math.round(r.nota))), summary };
}

export async function draftTeamMessage(goal: string): Promise<string> {
  if (!aiReady()) return goal;
  return ask({ agent: 'sherlock', master: SHERLOCK_PROMPT, effort: 'low', messages: [{ role: 'user', content: `Escreva uma mensagem de WhatsApp para funcionário(s) com este objetivo: ${goal}\nAté 4 frases curtas, com respeito. Responda só com a mensagem.` }] });
}

/** Mensagem aprovada → abre o WhatsApp de cada destinatário com o texto pronto. */
export function openWhatsAppFor(recipients: { name: string; phone: string }[], text: string) {
  recipients.forEach((r, i) => setTimeout(() => window.open(waLink(r.phone, text.replace(/\{nome\}/gi, r.name.split(' ')[0])), '_blank'), i * 400));
}
