// Central de voz: entende para qual agente é o pedido e entrega o comando.
import type { AgentId } from '../agents/registry';

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const RULES: [RegExp, AgentId][] = [
  [/\bhamilton\b|nota fiscal|notas fiscais|\bnotas?\b|nfs-?e|emit/, 'hamilton'],
  [/\bjoe\b|whats|cliente.*(responde|atende)|venda|lead/, 'joe'],
  [/\bjesse\b|\bjessi\b|\bmac\b|instagram|post|story|stories|foto|legenda/, 'mac'],
  [/\bmilton\b|\bfinn?\b|\bfim\b|despesa|receita|caixa|lucro|gasto|pago|cobranca|financeir/, 'finn'],
  [/\blex\b|\blequis\b|\bop\b|agenda|tarefa|reuniao|prazo|lembr|processo/, 'op'],
  [/\bharvey\b|contrato|juridic|lei|processo trabalhista|advogad|documento/, 'harvey'],
  [/\bsherlock\b|vaga|curriculo|candidat|funcionari|contrat(ar|acao)|equipe|rh\b/, 'sherlock'],
  [/\bespiao\b|concorrent|\bespia/, 'espiao'],
];

export function routeCommand(text: string): AgentId | null {
  const t = strip(text);
  // nome do agente no começo da frase tem prioridade
  for (const [re, id] of RULES) {
    const name = re.source.split('|')[0];
    if (new RegExp(`^\\s*(ei,?\\s*)?${name}`).test(t)) return id;
  }
  for (const [re, id] of RULES) if (re.test(t)) return id;
  return null;
}

const KEY = 'cvs-pending-command';
export function setPendingCommand(agent: AgentId, text: string) {
  sessionStorage.setItem(KEY, JSON.stringify({ agent, text, at: Date.now() }));
}
export function takePendingCommand(agent: AgentId): string | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as { agent: AgentId; text: string; at: number };
    if (p.agent !== agent || Date.now() - p.at > 60000) return null;
    sessionStorage.removeItem(KEY);
    return p.text;
  } catch {
    return null;
  }
}
