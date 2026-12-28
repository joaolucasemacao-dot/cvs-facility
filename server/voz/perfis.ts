// Identidade vocal de cada agente: que voz ele tem em cada fornecedor e com que jeito fala. Dados puros, sem rede.
import type { AgentId } from '../../src/agents/registry';
import type { DB } from '../db.ts';
import { HttpError } from '../http.ts';
import { EMOCOES, type Emocao, type IdFornecedor, type Jeito } from './fornecedores.ts';

export interface Perfil extends Jeito { fornecedor: IdFornecedor | ''; vozes: Partial<Record<IdFornecedor, { id: string; nome: string }>>; genero: 'feminina' | 'masculina'; estilo: string; demo: string }

/** ponto de partida. A voz em si o administrador escolhe ouvindo, no laboratório: nome no catálogo não diz como ela soa. */
export const PADRAO: Record<AgentId, Perfil> = {
  joe: { fornecedor: '', vozes: {}, genero: 'masculina', ritmo: 1.04, emocao: 'confiante', expressao: 0.7, estilo: 'Comercial, confiante, simpático e persuasivo, sempre profissional', demo: 'Oi, aqui é o Joe, da CVS! Olha, entendi o seu ponto sobre o preço. Me conta uma coisa: hoje, o que mais toma o seu tempo no atendimento?' },
  mac: { fornecedor: '', vozes: {}, genero: 'feminina', ritmo: 1.05, emocao: 'animada', expressao: 0.85, estilo: 'Comunicativa, expressiva, carismática e moderna', demo: 'Oi, gente! Tive uma ideia ótima para o post de amanhã... E se a gente mostrasse os bastidores? O pessoal adora ver como as coisas são feitas!' },
  hamilton: { fornecedor: '', vozes: {}, genero: 'masculina', ritmo: 0.97, emocao: 'firme', expressao: 0.35, estilo: 'Grave, firme e preciso', demo: 'Bom dia. As notas de hoje foram emitidas, e uma delas precisa da sua atenção: o CNPJ do cliente está com um número a menos.' },
  finn: { fornecedor: '', vozes: {}, genero: 'masculina', ritmo: 0.96, emocao: 'calma', expressao: 0.4, estilo: 'Maduro, calmo e claro com números', demo: 'Fechei o mês aqui. Sobrou um pouco mais do que em novembro, mas vale olhar o aluguel, que subiu.' },
  op: { fornecedor: '', vozes: {}, genero: 'feminina', ritmo: 1, emocao: 'gentil', expressao: 0.5, estilo: 'Objetiva, tranquila e organizada', demo: 'Você tem três compromissos amanhã. O primeiro é às nove... quer que eu avise o contador que pode atrasar uns minutinhos?' },
  harvey: { fornecedor: '', vozes: {}, genero: 'masculina', ritmo: 0.94, emocao: 'firme', expressao: 0.35, estilo: 'Grave, elegante e seguro', demo: 'Li o contrato inteiro. A multa da cláusula sete está alta. Eu pediria para reduzir antes de assinar.' },
  sherlock: { fornecedor: '', vozes: {}, genero: 'masculina', ritmo: 1.02, emocao: 'curiosa', expressao: 0.65, estilo: 'Leve, atento e curioso', demo: 'Achei um currículo interessante! A pessoa mudou de área há dois anos... fiquei curioso para saber por quê.' },
};
export const AGENTES = Object.keys(PADRAO) as AgentId[];

const num = (v: unknown, a: number, b: number, padrao: number) => { const n = Number(v); return Number.isFinite(n) && v !== null && v !== '' ? Math.min(b, Math.max(a, n)) : padrao; };
export const lerJeito = (d: Record<string, unknown>, p: Jeito = { ritmo: 1, emocao: 'neutra', expressao: 0.5 }): Jeito => ({
  ritmo: num(d.ritmo, 0.7, 1.2, p.ritmo), emocao: EMOCOES.includes(d.emocao as Emocao) ? d.emocao as Emocao : p.emocao, expressao: num(d.expressao, 0, 1, p.expressao),
});

export function perfis(db: DB) {
  db.exec('CREATE TABLE IF NOT EXISTS voz_perfis (agente TEXT PRIMARY KEY, dado TEXT NOT NULL)');
  const ler = (a: AgentId): Perfil => {
    const l = db.prepare('SELECT dado FROM voz_perfis WHERE agente = ?').get(a) as { dado: string } | undefined;
    return { ...PADRAO[a], ...(l ? JSON.parse(l.dado) as Partial<Perfil> : {}) };
  };
  const gravar = (a: AgentId, p: Partial<Perfil>) => { db.prepare('INSERT INTO voz_perfis (agente, dado) VALUES (?, ?) ON CONFLICT(agente) DO UPDATE SET dado = excluded.dado').run(a, JSON.stringify(p)); };
  return {
    ler, todos: () => Object.fromEntries(AGENTES.map((a) => [a, ler(a)])) as Record<AgentId, Perfil>,
    salvar(agente: string, d: Record<string, unknown>): Perfil {
      if (!AGENTES.includes(agente as AgentId)) throw new HttpError(404, 'Agente não encontrado.');
      const a = agente as AgentId, p = ler(a), vozes = { ...p.vozes };
      for (const f of ['cartesia', 'elevenlabs'] as const) {
        const v = (d.vozes as Record<string, { id?: unknown; nome?: unknown } | null> | undefined)?.[f];
        if (v === null) delete vozes[f];
        else if (v) {
          if (!/^[\w-]{8,80}$/.test(String(v.id ?? ''))) throw new HttpError(400, 'Esta voz não é válida.');
          vozes[f] = { id: String(v.id), nome: String(v.nome ?? '').slice(0, 80) };
        }
      }
      const fornecedor = d.fornecedor === undefined ? p.fornecedor : d.fornecedor === 'cartesia' || d.fornecedor === 'elevenlabs' ? d.fornecedor : '';
      if (fornecedor && !vozes[fornecedor]) throw new HttpError(400, 'Escolha antes uma voz deste fornecedor.');
      gravar(a, { fornecedor, vozes, ...lerJeito(d, p) });
      return ler(a);
    },
    /** uma voz foi apagada: ninguém continua apontando para ela */
    soltar(f: IdFornecedor, voz: string) {
      for (const a of AGENTES) {
        const p = ler(a);
        if (p.vozes[f]?.id !== voz) continue;
        const vozes = { ...p.vozes }; delete vozes[f];
        gravar(a, { ritmo: p.ritmo, emocao: p.emocao, expressao: p.expressao, vozes, fornecedor: p.fornecedor === f ? '' : p.fornecedor });
      }
    },
  };
}
