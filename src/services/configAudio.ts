import { n } from '../lib/nomes';
import { agenteDoPlano, planoCliente, temFerramenta, temNoPlano } from '../agents/registry';
// Áudio de boas-vindas → configuração pronta da equipe (o dono revisa antes de salvar).
// Um áudio configura todos os agentes e também as ferramentas (Pix, página, compras, catálogo).
import { getApp } from '../store/store';
import type { Company } from '../store/types';
import { AGENTS } from '../agents/registry';
import { aiReady, arr, enm, int, nullable, num, obj, str, structured } from '../lib/ai';
import { demoExtract, EXPENSE_CATEGORIES, type ExtractedTx } from '../lib/extract';
import { frases, separarPorAgente, type AgenteConfig } from '../lib/explicacao';
import { entenderFala } from '../lib/entenderFala';
import { toTransaction } from './finn';
import { FICHA, lerAtendimento, somarFicha, type ConfigAtendimento, type Objetivo, type Preco, type Tom } from '../lib/atendimento';
import { dadosDaFala, produtosDaFicha, type DadosFalados } from '../lib/falaDados';
import { lerChavePix } from '../lib/pix';
import { UFS } from '../lib/anuncios';
import { achadosDaFala } from '../lib/cacaGastos';
import { nowISO, uid } from '../lib/util';

export const AGENTES_CONFIG: AgenteConfig[] = ['joe', 'mac', 'finn', 'op', 'harvey', 'sherlock', 'hamilton'];

export interface PropostaConfig {
  resumo: string;
  segmento: string;
  horario: { abre?: string; fecha?: string; dias?: number[] };
  agentes: Partial<Record<AgenteConfig, string>>;
  despesas: ExtractedTx[];
  marca: { tom: string; publico: string; evitar: string };
  /** partes da ficha da empresa e respostas certas tiradas da fala */
  ficha: ConfigAtendimento['ficha'];
  faq: { pergunta: string; resposta: string }[];
  preco: Preco | '';
  /** duração de cada horário, em minutos (0 = não disse) */
  duracao: number;
  /** jeito de atender, nome e endereço ditos na fala ('' ou null = não disse) */
  tom: Tom | ''; objetivo: Objetivo | ''; emojis: boolean | null; nome: string; endereco: string;
  /** cidade, contato, Pix, produtos e compras: ligam as ferramentas sozinhas */
  dados: DadosFalados;
  pendencias: string[];
  usouIA: boolean;
}

const MASTER = `Você é a responsável pela implantação da CVS Facility numa empresa nova.
O dono gravou um áudio explicando como a empresa funciona. A transcrição foi automática e pode ter palavras trocadas ou sem pontuação: entenda pelo sentido e escreva certo (ex.: "terça-sábado" = de terça a sábado), sem inventar. Transforme a fala dele numa configuração pronta para a equipe de agentes:
- Joe (vendas e WhatsApp), Jesse (Instagram e artes), Milton (finanças), Lex (operações e agenda), Harvey (jurídico), Sherlock (RH e contratações), Hamilton (notas fiscais).
- Para o Hamilton, escreva só o que o dono disse sobre notas (quando emitir, para quem, a descrição do serviço). Nunca escreva alíquota, código de serviço ou regra de imposto que ele não falou.
Escreva as instruções de cada agente na segunda pessoa ("Você deve…"), práticas, curtas e fiéis ao que o dono disse.
Nunca invente preço, valor, horário, nome ou regra que ele não falou. Nas instruções de cada agente, não escreva quem ele é nem "CVS Facility" (o app já cuida disso): só o que fazer e como falar, com as regras do dono.
Ordem do dono sobre como falar (um bordão, uma despedida, "em toda resposta diga…") vai no agente certo com as palavras exatas dele, começando por "Em toda resposta, diga" quando valer sempre.
O que faltar vai em "pendencias" (perguntas curtas para o dono responder depois).`;

const SCHEMA = obj({
  resumo: str('Como a empresa funciona, em 3 a 6 frases, para todos os agentes lerem'),
  segmento: str('Segmento em poucas palavras (ex.: Clínica odontológica)'),
  horario_abre: str('HH:MM ou vazio'), horario_fecha: str('HH:MM ou vazio'),
  dias_semana: arr(int('0=domingo … 6=sábado')),
  joe: str('Como atender no WhatsApp: tom, serviços e preços ditos, o que responder, quando passar para o dono. Vazio se nada foi dito'),
  mac: str('Instagram: estilo, público, cores, o que nunca mostrar. Vazio se nada foi dito'),
  finn: str('Finanças: formas de pagamento, como cobrar, cuidados. Vazio se nada foi dito'),
  op: str('Agenda e operação: horários, duração dos atendimentos, regras. Vazio se nada foi dito'),
  harvey: str('Cuidados jurídicos e documentos. Vazio se nada foi dito'),
  sherlock: str('Equipe e contratações. Vazio se nada foi dito'),
  hamilton: str('Notas fiscais: quando emitir, para quem e a descrição, só o que foi dito. Vazio se nada foi dito'),
  despesas_fixas: arr(obj({ descricao: str(), valor: num(), dia_vencimento: nullable(int() as Record<string, unknown>), categoria: enm(EXPENSE_CATEGORIES) })),
  tom_da_marca: str(), publico: str(), nunca_mostrar_ou_dizer: str(),
  ficha: obj({
    servicos: str('O que vende e quanto custa: um item por linha, no formato "Item: R$ valor". Só preços ditos. Vazio se nada'),
    funciona: str('Como funciona o serviço ou a compra, do ponto de vista do cliente'), pagamento: str('Formas de pagamento e parcelas'), entrega: str('Onde atende, endereço dito, entrega, frete, região'),
    regras: str('Remarcação, cancelamento, troca, garantia, prazo'), diferenciais: str('Por que escolher a empresa'), nunca: str('O que o dono proibiu dizer, prometer ou fazer'), chamar: str('Quando chamar o dono ou uma pessoa'),
  }),
  perguntas_e_respostas: arr(obj({ pergunta: str('Pergunta que um cliente faria'), resposta: str('Resposta fiel ao que o dono disse') })),
  duracao_min: num('Quanto dura cada atendimento ou horário, em minutos, se o dono disse; senão 0'),
  regra_de_preco: enm(['falar', 'ideia', 'reuniao', 'nao_disse']),
  tom_do_atendimento: enm(['amigo', 'profissional', 'divertido', 'nao_disse']), objetivo_do_atendimento: enm(['agendar', 'vender', 'informar', 'nao_disse']), emojis: enm(['sim', 'nao', 'nao_disse']),
  nome_da_empresa: str('Só se foi dito'), endereco: str('Endereço do local de atendimento, se foi dito'),
  cidade: str('Só se foi dita'), uf: str('Sigla do estado, só se foi dito ou se a cidade é uma capital'), telefone: str('WhatsApp ou telefone da empresa com DDD, se foi dito'), instagram: str('@perfil, se foi dito'), chave_pix: str('Chave Pix, exatamente como foi dita'),
  compras: arr(obj({ item: str('O que a empresa compra sempre'), fornecedor: str(), valor: num('Quanto paga por mês') })),
  pendencias: arr(str()),
});

interface RespostaIA {
  resumo: string; segmento: string; horario_abre: string; horario_fecha: string; dias_semana: number[];
  joe: string; mac: string; finn: string; op: string; harvey: string; sherlock: string; hamilton?: string;
  despesas_fixas: { descricao: string; valor: number; dia_vencimento: number | null; categoria: string }[];
  tom_da_marca: string; publico: string; nunca_mostrar_ou_dizer: string; pendencias: string[];
  ficha?: ConfigAtendimento['ficha']; perguntas_e_respostas?: { pergunta: string; resposta: string }[]; regra_de_preco?: string; duracao_min?: number; tom_do_atendimento?: string; objetivo_do_atendimento?: string; emojis?: string; nome_da_empresa?: string; endereco?: string;
  cidade?: string; uf?: string; telefone?: string; instagram?: string; chave_pix?: string; compras?: { item: string; fornecedor: string; valor: number }[];
}

const escolha = <T extends string>(v: string | undefined, ok: readonly T[], padrao: T | ''): T | '' => (ok.includes(v as T) ? (v as T) : padrao);
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Sem IA: separa a fala por assunto e acha horário e gastos fixos com regras. */
/** no app do cliente, a proposta só fala dos agentes que ele contratou (e gastos fixos só com o Milton) */
function soDoPlano(p: PropostaConfig): PropostaConfig {
  const plano = planoCliente();
  if (!plano) return p;
  return { ...p, agentes: Object.fromEntries(Object.entries(p.agentes).filter(([a]) => plano.includes(a as AgenteConfig))), despesas: plano.includes('finn') || temFerramenta('gastos') ? p.despesas : [], dados: { ...p.dados, compras: temFerramenta('fornecedores') ? p.dados.compras : [], pix: temFerramenta('cobrar') ? p.dados.pix : '' } };
}

export function propostaBasica(cru: string): PropostaConfig {
  const f = entenderFala(cru), t = f.texto;
  const dados = { ...dadosDaFala(t), produtos: produtosDaFicha(f.ficha.servicos) };
  // a frase da compra já foi entendida inteira: vira um gasto só, com o nome certo
  const semCompras = dados.compras.length ? frases(t).filter((x) => !dados.compras.some((c) => x.includes(c.fornecedor) && x.toLowerCase().includes(c.item.toLowerCase()))).join(' ') : t;
  const despesas: ExtractedTx[] = [...demoExtract(semCompras).filter((x) => x.tipo === 'despesa' && x.recorrencia === 'mensal'),
    ...dados.compras.map((c) => ({ tipo: 'despesa' as const, descricao: `${c.item} (fornecedor ${c.fornecedor})`, valor: c.valor, recorrencia: 'mensal' as const, dia_vencimento: null, categoria: 'Fornecedores' as const, precisa_confirmar: false }))];
  const marca = separarPorAgente(t).mac ?? '';
  const evitar = (t.match(/nunca (mostrar|postar|falar|dizer)[^.]*\./i)?.[0] ?? '').trim();
  return soDoPlano({
    resumo: t.slice(0, 1500),
    segmento: '',
    horario: f.horario,
    agentes: separarPorAgente(t),
    despesas,
    marca: { tom: '', publico: '', evitar: evitar || (marca.includes('nunca') ? marca.replace('O que o dono explicou: ', '') : '') },
    ficha: f.ficha,
    faq: f.faq,
    preco: f.preco,
    duracao: f.duracao, tom: f.tom, objetivo: f.objetivo, emojis: f.emojis, nome: f.nome, endereco: f.endereco,
    dados,
    pendencias: [!f.ficha.servicos && 'Quais são os serviços ou produtos e quanto custa cada um?', !f.horario.abre && 'Que dias e horários vocês atendem?', !f.ficha.pagamento && 'Quais formas de pagamento vocês aceitam?', !f.endereco && !f.ficha.entrega && 'Qual é o endereço?'].filter((x): x is string => !!x),
    usouIA: false,
  });
}

export async function proporConfiguracao(transcricao: string): Promise<PropostaConfig> {
  const t = transcricao.trim();
  if (!aiReady()) return propostaBasica(t);
  const r = await structured<RespostaIA>({ agent: agenteDoPlano('op'), master: MASTER, schema: SCHEMA, effort: 'medium', content: `Transcrição do áudio do dono (pode ter erros de reconhecimento de voz):\n"""${t}"""` });
  const base = propostaBasica(t);
  const agentes: Partial<Record<AgenteConfig, string>> = {};
  const plano = planoCliente();
  for (const a of AGENTES_CONFIG) { if (plano && !plano.includes(a)) continue; const v = typeof r[a] === 'string' ? r[a].trim() : ''; if (v) agentes[a] = v.slice(0, 3000); }
  const dias = Array.isArray(r.dias_semana) ? [...new Set(r.dias_semana.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [];
  return soDoPlano({
    resumo: (r.resumo || base.resumo).trim().slice(0, 1500),
    segmento: (r.segmento || '').trim().slice(0, 80),
    horario: {
      abre: HORA.test(r.horario_abre) ? r.horario_abre : base.horario.abre,
      fecha: HORA.test(r.horario_fecha) ? r.horario_fecha : base.horario.fecha,
      dias: dias.length ? dias : base.horario.dias,
    },
    agentes,
    despesas: (Array.isArray(r.despesas_fixas) ? r.despesas_fixas : [])
      .filter((d) => d && typeof d.descricao === 'string' && Number(d.valor) > 0)
      .map((d) => ({
        tipo: 'despesa' as const, descricao: d.descricao.slice(0, 80), valor: Math.round(Number(d.valor) * 100) / 100, recorrencia: 'mensal' as const,
        dia_vencimento: Number.isInteger(d.dia_vencimento) && d.dia_vencimento! >= 1 && d.dia_vencimento! <= 31 ? d.dia_vencimento : null,
        categoria: (EXPENSE_CATEGORIES.includes(d.categoria as never) ? d.categoria : 'Outras despesas') as ExtractedTx['categoria'], precisa_confirmar: false,
      })),
    marca: { tom: (r.tom_da_marca || '').slice(0, 200), publico: (r.publico || '').slice(0, 200), evitar: (r.nunca_mostrar_ou_dizer || '').slice(0, 400) },
    ficha: Object.fromEntries(FICHA.map((f) => [f.id, String(r.ficha?.[f.id] ?? '').trim().slice(0, 3000)]).filter(([, v]) => v)),
    faq: (Array.isArray(r.perguntas_e_respostas) ? r.perguntas_e_respostas : []).filter((q) => q?.pergunta?.trim() && q?.resposta?.trim()).slice(0, 12),
    preco: r.regra_de_preco === 'falar' || r.regra_de_preco === 'ideia' || r.regra_de_preco === 'reuniao' ? r.regra_de_preco : base.preco,
    duracao: Number(r.duracao_min) >= 10 && Number(r.duracao_min) <= 480 ? Math.round(Number(r.duracao_min)) : base.duracao,
    tom: escolha(r.tom_do_atendimento, ['amigo', 'profissional', 'divertido'], base.tom), objetivo: escolha(r.objetivo_do_atendimento, ['agendar', 'vender', 'informar'], base.objetivo),
    emojis: r.emojis === 'sim' ? true : r.emojis === 'nao' ? false : base.emojis,
    nome: (r.nome_da_empresa || base.nome).trim().slice(0, 80), endereco: (r.endereco || base.endereco).trim().slice(0, 160),
    dados: {
      cidade: (r.cidade || base.dados.cidade).trim().slice(0, 60), uf: UFS[(r.uf ?? '').trim().toUpperCase()] ? r.uf!.trim().toUpperCase() : base.dados.uf,
      telefone: [10, 11].includes((r.telefone ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').length) ? r.telefone!.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '') : base.dados.telefone,
      instagram: /^@?[\w.]{2,30}$/.test((r.instagram ?? '').trim()) ? `@${r.instagram!.trim().replace(/^@/, '')}` : base.dados.instagram,
      pix: lerChavePix(r.chave_pix ?? '')?.chave ?? base.dados.pix, produtos: produtosDaFicha(r.ficha?.servicos || base.ficha.servicos),
      compras: (Array.isArray(r.compras) ? r.compras : []).filter((c) => c?.item?.trim() && Number(c.valor) > 0).slice(0, 10).map((c) => ({ item: c.item.trim().slice(0, 60), fornecedor: (c.fornecedor ?? '').trim().slice(0, 60), valor: Number(c.valor) })),
    },
    pendencias: (Array.isArray(r.pendencias) ? r.pendencias : []).filter((x) => typeof x === 'string' && x.trim()).slice(0, 10),
    usouIA: true,
  });
}

export interface Escolhas { agentes: Partial<Record<AgenteConfig, boolean>>; despesas: boolean[]; horario: boolean }

/** o que foi dito já deixa as ferramentas prontas: catálogo, chave Pix e compras do mês */
function ligarFerramentas(p: PropostaConfig): string[] {
  const s = getApp(), d = p.dados, feito: string[] = [], igual = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  let novos = 0;
  for (const x of d.produtos) {
    const ja = getApp().produtos.find((y) => igual(y.nome, x.nome));
    if (ja) { if (ja.preco !== x.preco) s.upsertProduto({ ...ja, preco: x.preco }); continue; }
    s.upsertProduto({ id: uid('pr_'), nome: x.nome, preco: x.preco, descricao: '', apelidos: '', fotos: [], ativo: true, createdAt: nowISO() }); novos++;
  }
  if (novos) feito.push(`${novos} ${novos === 1 ? 'produto entrou' : 'produtos entraram'} no catálogo.`);
  const chave = temFerramenta('cobrar') ? lerChavePix(d.pix) : null;
  if (chave) { const c = getApp().company; s.setFerramentas({ pix: { chave: chave.chave, nome: s.ferramentas.pix?.nome || c.owner || c.tradeName || c.name || 'Empresa', cidade: c.city || 'Brasil' } }); feito.push('Cobrar no Pix: pronto para usar.'); }
  if (temFerramenta('fornecedores') && d.compras.length) {
    const antes = getApp().compras, mais = d.compras.filter((c) => !antes.some((y) => igual(y.item, c.item)));
    if (mais.length) { s.patch({ compras: [...mais.map((c) => ({ id: uid('k_'), item: c.item, opcoes: [{ id: uid('f_'), nome: c.fornecedor || 'Fornecedor atual', contato: '', preco: c.valor, atual: true }], createdAt: nowISO() })), ...antes] }); feito.push(`Comprar mais barato: ${mais.map((c) => c.item.toLowerCase()).join(', ')}.`); }
  }
  return feito;
}

/** Grava a configuração aprovada pelo dono. Devolve um resumo do que foi feito. */
export function aplicarConfiguracao(p: PropostaConfig, e: Escolhas, duracaoSeg: number): string[] {
  const s = getApp();
  const feito: string[] = [];
  const company: Partial<Company> = { sobre: p.resumo.trim() || undefined };
  if (p.segmento && !s.company.segment) company.segment = p.segmento;
  if (e.horario && p.horario.abre && p.horario.fecha) { company.openHour = p.horario.abre; company.closeHour = p.horario.fecha; feito.push(`Horário: ${p.horario.abre}–${p.horario.fecha}.`); }
  if (e.horario && p.horario.dias?.length) company.workDays = p.horario.dias;
  if (p.nome && !s.company.tradeName && !s.company.name) { company.tradeName = p.nome; feito.push(`Nome da empresa: ${p.nome}.`); }
  if (p.endereco && !s.company.address) company.address = p.endereco;
  const d = p.dados;
  if (d.cidade) { company.city = d.cidade; if (d.uf) company.uf = d.uf; }
  if (d.telefone) company.phone = d.telefone;
  if (d.instagram) company.instagram = d.instagram;
  s.patch({ company: { ...s.company, ...company } });
  const at = lerAtendimento(s.atendimento);
  const ficha = somarFicha(at.ficha, p.ficha);
  s.patch({ atendimento: { ...at, ficha, preco: p.preco || at.preco, tom: p.tom || at.tom, objetivo: p.objetivo || at.objetivo, emojis: p.emojis ?? at.emojis, duracaoMin: p.duracao || at.duracaoMin, faq: [...p.faq.filter((q) => !at.faq.some((x) => x.pergunta === q.pergunta)).map((q) => ({ ...q, id: uid('q_') })), ...at.faq] } });
  if (Object.keys(p.ficha).length) feito.push('A ficha da empresa foi preenchida.');
  feito.push(...ligarFerramentas(p));
  feito.push(planoCliente()?.length === 1 ? `O ${AGENTS[planoCliente()![0]].name} já sabe como a sua empresa funciona.` : 'Todos os agentes já sabem como a empresa funciona.');
  for (const a of AGENTES_CONFIG) {
    const txt = p.agentes[a]?.trim();
    if (!txt || e.agentes[a] === false) continue;
    s.addTraining(a, { title: 'Como a empresa funciona (áudio de boas-vindas)', transcript: txt, durationSec: duracaoSeg, active: true });
    if ((planoCliente()?.length ?? 0) !== 1) feito.push(`${AGENTS[a].name} recebeu as instruções dele.`);
  }
  const brand = s.brand;
  const nova = { ...brand };
  if (p.marca.tom && /Profissional, acolhedor e confiante/.test(brand.tone)) nova.tone = p.marca.tom;
  if (p.marca.publico && !brand.audience) nova.audience = p.marca.publico;
  if (p.marca.evitar && !brand.avoid) nova.avoid = p.marca.evitar;
  if (JSON.stringify(nova) !== JSON.stringify(brand)) { s.patch({ brand: nova }); feito.push(n('A Jesse guardou o estilo da marca.')); }
  const desp = p.despesas.filter((_, i) => e.despesas[i] !== false);
  if (desp.length && temFerramenta('gastos')) s.setFerramentas({ achados: [...achadosDaFala(desp), ...(getApp().ferramentas.achados ?? [])].filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i) });
  if (desp.length && temNoPlano('finn')) { s.addTransactions(desp.map((d) => ({ ...toTransaction(d), source: 'audio' as const }))); feito.push(n(`O Milton lançou ${desp.length} gasto(s) fixo(s) do mês.`)); }
  s.log('system', 'A equipe foi configurada pelo áudio de boas-vindas do dono.');
  return feito;
}
