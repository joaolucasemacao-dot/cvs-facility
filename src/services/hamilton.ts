// Motor fiscal do Hamilton: valida, prepara e transmite notas fiscais de serviço.
// Regra de ouro: NENHUMA nota é transmitida com erro de validação. A IA só interpreta comandos;
// cálculos, validações e transmissão são determinísticos e auditáveis (histórico em cada nota).
import { erroClaro } from '../lib/erroClaro.ts';
import { n as nm } from '../lib/nomes';
import { getApp } from '../store/store';
import type { FiscalCustomer, FiscalService, Invoice, PendingSale, ValidationIssue } from '../store/types';
import {
  limpaDocumento, isValidCNAE, isValidCNPJ, isValidDocument, isValidEmail, isValidIBGE, isValidNationalServiceCode,
} from '../lib/validators';
import { nowISO, parseMoneyInput, valorNaFrase, plural, round2, uid, money } from '../lib/util';
import { addDays, toYMD } from '../lib/dates';
import { HAMILTON_PROMPT } from '../agents/prompts';
import { aiReady, enm, nullable, num, obj, str, structured } from '../lib/ai';
import { cApi, ConnectorError, connectorConf, getPapelNome, podeEmitirNotas } from './connector';
import { classificar, servicoPorCodigo } from '../lib/servicosNota';
import { acharCliente, semNota, type SemNota } from '../lib/notas';

export const MEI_ANNUAL_LIMIT = 81000;

const hist = (text: string) => ({ at: nowISO(), text });

export function computeTaxes(amount: number, deductions: number, service: FiscalService | undefined) {
  const { hamilton, company } = getApp();
  const base = round2(Math.max(0, amount - deductions));
  const issRate = company.regime === 'mei' ? 0 : service?.issRate ?? 0;
  const issValue = round2((base * issRate) / 100);
  // 2026 foi o ano de teste (0,9% e 0,1%). De 2027 em diante quem calcula é o sistema nacional: o app não inventa valor
  const teste = hamilton.showReformTaxes && new Date().getFullYear() === 2026 && ['presumido', 'real'].includes(company.regime);
  const cbsValue = teste ? round2((base * hamilton.cbsRate) / 100) : 0;
  const ibsValue = teste ? round2((base * hamilton.ibsRate) / 100) : 0;
  return { issRate, issValue, cbsValue, ibsValue };
}

export function validateInvoice(inv: Invoice, opts: { allowDuplicate?: boolean } = {}): ValidationIssue[] {
  const { company, customers, services, invoices, hamilton } = getApp();
  const issues: ValidationIssue[] = [];
  const err = (field: string, message: string) => issues.push({ field, message, level: 'erro' });
  const warn = (field: string, message: string) => issues.push({ field, message, level: 'aviso' });

  // Prestador (sua empresa)
  if (!isValidCNPJ(company.cnpj)) err('prestador', 'CNPJ da sua empresa ausente ou inválido (Ajustes → Empresa).');
  if (!company.city || !company.uf) err('prestador', 'Cidade/UF da sua empresa não informadas.');
  if (!isValidIBGE(company.ibgeCode)) err('prestador', 'Código IBGE do município da empresa inválido (7 dígitos).');
  if (!company.inscricaoMunicipal.trim() && company.regime !== 'mei') warn('prestador', 'Inscrição municipal não informada — muitos municípios exigem.');

  // Tomador
  const c = customers.find((x) => x.id === inv.customerId);
  if (!c) err('tomador', 'Cliente (tomador) não encontrado.');
  else {
    if (c.name.trim().length < 3) err('tomador', 'Nome do tomador muito curto.');
    const doc = limpaDocumento(c.document);
    if (!doc && c.semDocumento) { if (inv.issWithheld) err('tomador', 'Com ISS retido a nota precisa do CPF ou CNPJ do cliente.'); else warn('tomador', 'A nota sai sem identificar o cliente, como foi pedido.'); }
    else if (!isValidDocument(c.document)) err('tomador', doc ? `CPF/CNPJ do tomador "${c.name}" é inválido.` : `Falta o CPF ou CNPJ de ${c.name}.`);
    if (doc.length === 14 && (c.cep.replace(/\D/g, '').length !== 8 || !isValidIBGE(c.ibgeCode) || !c.street.trim() || !c.district.trim())) err('endereco', `Cliente com CNPJ precisa do endereço completo (CEP, rua e bairro): ${c.name}.`);
    if (doc && doc === limpaDocumento(company.cnpj)) err('tomador', 'O tomador não pode ser a própria empresa.');
    if (c.email && !isValidEmail(c.email)) err('tomador', `E-mail do tomador "${c.name}" é inválido.`);
    if (!c.email) warn('tomador', 'Tomador sem e-mail: a nota não será enviada automaticamente para ele.');
  }

  // Serviço
  const s = services.find((x) => x.id === inv.serviceId);
  if (!s) err('servico', 'Serviço não encontrado no catálogo.');
  else {
    if (!isValidNationalServiceCode(s.nationalCode)) err('servico', `Código de tributação nacional do serviço "${s.name}" deve ter 6 dígitos.`);
    else if (!servicoPorCodigo(s.nationalCode)) err('servico', `O código ${s.nationalCode} não existe na lista nacional de serviços. Escolha o serviço de novo.`);
    if (!/^\d{1,2}\.\d{2}$/.test(s.lc116Item)) err('servico', `Item da LC 116 do serviço "${s.name}" inválido (formato 4.01).`);
    if (s.cnae && !isValidCNAE(s.cnae)) warn('servico', `CNAE do serviço "${s.name}" deve ter 7 dígitos.`);
    if ((company.regime === 'presumido' || company.regime === 'real' || inv.issWithheld) && (s.issRate < 2 || s.issRate > 5)) err('servico', `Alíquota de ISS ${s.issRate}% fora do limite legal (2% a 5%).`);
  }

  // Valores
  if (!(inv.amount > 0)) err('valor', 'O valor da nota deve ser maior que zero.');
  if (Math.abs(round2(inv.amount) - inv.amount) > 1e-9) err('valor', 'Valor com mais de 2 casas decimais.');
  if (inv.deductions < 0 || inv.deductions > inv.amount) err('valor', 'Deduções inválidas.');
  if (inv.deductions > 0 && (company.regime === 'mei' || company.regime === 'simples')) err('valor', 'No MEI e no Simples a nota não aceita dedução. Deixe o campo zerado.');
  const expected = computeTaxes(inv.amount, inv.deductions, s);
  if (Math.abs(expected.issValue - inv.issValue) > 0.009) err('valor', 'Valor do ISS não confere com a alíquota. Recalcule a nota.');

  // Descrição e datas
  if (inv.description.trim().length < 10) err('descricao', 'Descrição do serviço muito curta (mínimo 10 caracteres).');
  if (inv.description.length > 2000) err('descricao', 'Descrição longa demais (máximo 2000 caracteres).');
  const today = toYMD(new Date());
  if (inv.competence > today) err('competencia', 'A data de competência não pode estar no futuro.');
  if (inv.competence < toYMD(addDays(new Date(), -60))) warn('competencia', 'Competência com mais de 60 dias — confirme com o contador.');

  // Duplicidade
  if (!opts.allowDuplicate && !inv.allowDuplicate) {
    const dup = invoices.find(
      (x) =>
        x.id !== inv.id &&
        (x.status === 'autorizada' || x.status === 'processando') &&
        x.customerId === inv.customerId &&
        x.serviceId === inv.serviceId &&
        Math.abs(x.amount - inv.amount) < 0.005 &&
        x.competence === inv.competence,
    );
    if (dup) err('duplicidade', `Possível nota duplicada: já existe a nota ${dup.number ?? ''} para este cliente, serviço, valor e data.`);
  }

  // Ambiente
  if (inv.environment === 'producao' && hamilton.provider === 'simulador') {
    err('ambiente', 'Para emitir com valor fiscal, conecte um emissor de NFS-e em Conexões.');
  }

  // MEI
  if (company.regime === 'mei') {
    const year = today.slice(0, 4);
    const total = invoices.filter((x) => x.status === 'autorizada' && x.competence.startsWith(year) && x.environment === 'producao')
      .reduce((a, x) => a + x.amount, 0);
    if (total + inv.amount > MEI_ANNUAL_LIMIT) warn('mei', `Atenção: o faturamento do ano passará de ${money(MEI_ANNUAL_LIMIT)} (limite do MEI).`);
  }
  return issues;
}

export const hasErrors = (issues: ValidationIssue[]) => issues.some((i) => i.level === 'erro');

export function buildInvoice(input: {
  customerId: string; serviceId: string; amount: number; description: string; competence: string; saleId?: string; deductions?: number;
}): Invoice {
  const { services, hamilton } = getApp();
  const s = services.find((x) => x.id === input.serviceId);
  const amount = round2(input.amount);
  const deductions = round2(input.deductions ?? 0);
  const taxes = computeTaxes(amount, deductions, s);
  const inv: Invoice = {
    id: uid('nf_'),
    ref: input.saleId ? `sale:${input.saleId}` : uid('ref_'),
    saleId: input.saleId,
    customerId: input.customerId,
    serviceId: input.serviceId,
    amount,
    deductions,
    ...taxes,
    issWithheld: false,
    description: input.description.trim(),
    competence: input.competence,
    status: 'rascunho',
    environment: hamilton.environment,
    issues: [],
    approvedByOwner: false,
    createdAt: nowISO(),
    history: [hist(nm('Nota preparada pelo Hamilton.'))],
  };
  inv.issues = validateInvoice(inv);
  return inv;
}

/** Cria (ou reaproveita) a nota de uma venda pendente — nunca gera duas notas para a mesma venda. */
export function invoiceForSale(sale: PendingSale): Invoice {
  const { invoices, services, upsertInvoice, updateSale } = getApp();
  const existing = invoices.find((i) => i.ref === `sale:${sale.id}` && i.status !== 'rejeitada' && i.status !== 'cancelada');
  if (existing) return existing;
  const s = services.find((x) => x.id === sale.serviceId);
  const inv = buildInvoice({
    customerId: sale.customerId,
    serviceId: sale.serviceId,
    amount: sale.amount,
    description: sale.description || s?.description || s?.name || '',
    competence: sale.date,
    saleId: sale.id,
  });
  // se havia uma nota rejeitada para a venda, a nova recebe outra referência de tentativa
  const retries = invoices.filter((i) => i.saleId === sale.id).length;
  if (retries) inv.ref = `sale:${sale.id}#${retries}`;
  upsertInvoice(inv);
  updateSale(sale.id, { invoiceId: inv.id });
  return inv;
}

// ------------------------- Emissores (provedores) -------------------------

interface TransmitResult {
  ok: boolean;
  /** resultado ainda incerto (prefeitura processando ou sem resposta): o Hamilton confere depois, nunca reemite às cegas */
  pending?: boolean;
  number?: string;
  verificationCode?: string;
  accessKey?: string;
  reason?: string;
  simulada?: boolean;
  danfseUrl?: string;
  portalUrl?: string;
  temXml?: boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function randomCode(len: number, alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789') {
  const a = new Uint32Array(len);
  crypto.getRandomValues(a);
  return Array.from(a, (n) => alphabet[n % alphabet.length]).join('');
}

/** Simulador do Sistema Nacional NFS-e (homologação local, sem valor fiscal). */
async function transmitSimulator(inv: Invoice): Promise<TransmitResult> {
  await sleep(150 + Math.random() * 250);
  const { company, hamilton, setHamilton, customers } = getApp();
  const c = customers.find((x) => x.id === inv.customerId);
  if (!c) return { ok: false, reason: 'E0040 — Tomador não informado.' };
  if (inv.amount > 1_000_000) return { ok: false, reason: 'E0310 — Valor do serviço acima do permitido para emissão simplificada.' };
  const number = String(hamilton.nextNumber);
  setHamilton({ nextNumber: hamilton.nextNumber + 1 });
  const ibge = (company.ibgeCode || '0000000').replace(/\D/g, '').padStart(7, '0').slice(0, 7);
  const cnpj = limpaDocumento(company.cnpj).padStart(14, '0');
  const ym = inv.competence.slice(2, 4) + inv.competence.slice(5, 7);
  const accessKey = (ibge + '2' + cnpj + number.padStart(13, '0') + ym + randomCode(9, '0123456789')).slice(0, 50).padEnd(50, '0');
  return { ok: true, simulada: true, number: `SIM-${number}`, verificationCode: randomCode(8), accessKey };
}

/** Emissor real pelo CVS Connector (servidor). O certificado A1 fica no emissor (Focus NFe), nunca no aparelho. */
function connectorPayload(inv: Invoice) {
  const { customers, services, company, hamilton } = getApp();
  const s = services.find((x) => x.id === inv.serviceId), k = s && classificar(s.nationalCode, `${s.name} ${s.description}`, s.nbs);
  const servico = s ? { nationalCode: s.nationalCode, lc116Item: s.lc116Item, cnae: s.cnae, nbs: k?.nbs } : null;
  // MEI não destaca CBS e IBS: fica tudo na guia mensal
  const ibscbs = k && company.regime !== 'mei' && hamilton.showReformTaxes ? { situacao: k.situacao, classe: k.classe, indicador: k.indicador } : null;
  return {
    ref: inv.ref,
    ambiente: inv.environment,
    prestador: { cnpj: company.cnpj, inscricao_municipal: company.inscricaoMunicipal, codigo_municipio: company.ibgeCode, regime: company.regime },
    tomador: customers.find((c) => c.id === inv.customerId) ?? null,
    servico,
    ibscbs,
    tributos_simples: hamilton.tributosSimples,
    valores: { servico: inv.amount, deducoes: inv.deductions, aliquota_iss: inv.issRate, iss: inv.issValue, iss_retido: inv.issWithheld, cbs: inv.cbsValue, ibs: inv.ibsValue },
    discriminacao: inv.description,
    competencia: inv.competence,
  };
}

type ServerNfse = { status: 'autorizada' | 'processando' | 'erro' | 'cancelada' | 'nao_encontrada'; numero?: string; codigo_verificacao?: string; chave_acesso?: string; url_danfse?: string; url_portal?: string; tem_xml?: boolean; mensagem?: string; consertos?: string[] };

const fromServer = (r: ServerNfse): TransmitResult =>
  r.status === 'autorizada'
    ? { ok: true, number: r.numero, verificationCode: r.codigo_verificacao, accessKey: r.chave_acesso, danfseUrl: r.url_danfse, portalUrl: r.url_portal, temXml: !!r.tem_xml }
    : r.status === 'processando'
      ? { ok: false, pending: true, reason: r.mensagem || 'A prefeitura ainda está processando.' }
      : { ok: false, reason: r.mensagem || 'O emissor recusou a nota.' };

async function transmitConnector(inv: Invoice): Promise<TransmitResult> {
  try {
    return fromServer(await cApi<ServerNfse>('/api/nfse/emitir', { method: 'POST', body: JSON.stringify(connectorPayload(inv)) }));
  } catch (e) {
    const status = e instanceof ConnectorError ? e.status : 0;
    // sem resposta: pode ter saído ou não — conferimos pela referência antes de qualquer nova tentativa
    if (status === 0 || status === 502 || status === 504) return { ok: false, pending: true, reason: erroClaro(e) };
    return { ok: false, reason: erroClaro(e) };
  }
}

async function transmit(inv: Invoice) {
  return getApp().hamilton.provider === 'simulador' ? transmitSimulator(inv) : transmitConnector(inv);
}

// ------------------------- Pipeline -------------------------

const getInv = (id: string) => getApp().invoices.find((i) => i.id === id);

function markAuthorized(inv: Invoice, r: TransmitResult): Invoice {
  const { upsertInvoice, log, setHamilton, addTransactions } = getApp();
  if (getInv(inv.id)?.status === 'autorizada') return getInv(inv.id)!; // já registrada (ex.: conferência em paralelo)
  const done: Invoice = {
    ...inv,
    status: 'autorizada',
    number: r.number,
    verificationCode: r.verificationCode,
    accessKey: r.accessKey,
    simulada: !!r.simulada,
    danfseUrl: r.danfseUrl,
    portalUrl: r.portalUrl,
    temXml: r.temXml,
    authorizedAt: nowISO(),
    rejectionReason: undefined,
    history: [...inv.history, hist(r.simulada ? `SIMULAÇÃO nº ${r.number}: nada foi enviado à prefeitura (conecte o emissor em Conexões para emitir de verdade).` : `Autorizada pelo emissor — nº ${r.number}${inv.environment === 'homologacao' ? ' (homologação, sem valor fiscal)' : ''}.`)],
  };
  upsertInvoice(done);
  const customer = getApp().customers.find((c) => c.id === done.customerId);
  log('hamilton', r.simulada ? `Simulação de nota (${customer?.name ?? ''} · ${money(done.amount)}) — sem valor fiscal.` : `Nota nº ${r.number} autorizada — ${customer?.name ?? ''} · ${money(done.amount)}`, '#/agente/hamilton');
  if (done.approvedByOwner) setHamilton({ approvedCount: getApp().hamilton.approvedCount + 1 });
  // lança a receita no Milton (só em produção, para não sujar o caixa com testes)
  const veioDe = getApp().sales.find((x) => x.id === done.saleId)?.origem; // já está no caixa (cobrança paga ou extrato): não lança de novo
  if (done.environment === 'producao' && !done.simulada && !veioDe) {
    addTransactions([{
      type: 'receita', description: `NFS-e ${r.number} — ${customer?.name ?? ''}`, category: 'Vendas de serviços',
      amount: done.amount, date: done.competence, recurrence: 'unica', status: 'pendente', source: 'hamilton',
    }]);
  }
  return done;
}

/** Transmite uma nota já validada/aprovada. Idempotente: não retransmite nota autorizada ou em processamento. */
export async function emitInvoice(id: string, opts: { ownerApproved?: boolean; allowDuplicate?: boolean } = {}): Promise<Invoice | undefined> {
  const { upsertInvoice, log } = getApp();
  let inv = getInv(id);
  if (!inv) return undefined;
  if (inv.status === 'autorizada' || inv.status === 'processando' || inv.status === 'cancelada') return inv;
  if (!podeEmitirNotas()) {
    upsertInvoice({ ...inv, history: [...inv.history, hist(`Emissão bloqueada: o acesso de ${getPapelNome()} não permite emitir notas.`)] });
    return getInv(id);
  }

  // recalcula e revalida no momento da transmissão (os dados podem ter mudado)
  const s = getApp().services.find((x) => x.id === inv!.serviceId);
  inv = { ...inv, ...computeTaxes(inv.amount, inv.deductions, s), environment: getApp().hamilton.environment };
  const issues = validateInvoice(inv, opts);
  if (hasErrors(issues)) {
    inv = { ...inv, issues, status: 'rascunho', history: [...inv.history, hist('Bloqueada na validação — corrija os erros antes de emitir.')] };
    upsertInvoice(inv);
    return inv;
  }
  inv = { ...inv, issues, status: 'processando', approvedByOwner: inv.approvedByOwner || !!opts.ownerApproved, history: [...inv.history, hist('Transmitindo ao emissor…')] };
  upsertInvoice(inv);

  const r = await transmit(inv);
  inv = getInv(id)!;
  if (r.ok) return markAuthorized(inv, r);
  if (r.pending) {
    inv = { ...inv, status: 'processando', history: [...inv.history, hist(nm(`Aguardando a prefeitura: ${r.reason ?? ''} O Hamilton confere sozinho em instantes.`))] };
    upsertInvoice(inv);
    return inv;
  }
  inv = { ...inv, status: 'rejeitada', rejectionReason: r.reason, history: [...inv.history, hist(`Rejeitada: ${r.reason}`)] };
  upsertInvoice(inv);
  log('hamilton', `Nota rejeitada pelo emissor: ${r.reason}`, '#/agente/hamilton');
  return inv;
}

/**
 * Processa um lote conforme o modo do Hamilton:
 * - manual: cada nota vai para aprovação individual;
 * - supervisionado: o lote inteiro vai para UMA aprovação;
 * - automático: valida e emite na hora.
 * Notas com erro nunca seguem: ficam em rascunho com a lista de problemas.
 */
export async function processBatch(invoiceIds: string[], opts: { ownerApproved?: boolean; onProgress?: (done: number, total: number) => void } = {}) {
  const { hamilton, addApproval, upsertInvoice, customers, log } = getApp();
  const valid: Invoice[] = [];
  const blocked: Invoice[] = [];
  for (const id of invoiceIds) {
    const inv = getInv(id);
    if (!inv || inv.status === 'autorizada' || inv.status === 'cancelada' || inv.status === 'processando') continue;
    const issues = validateInvoice(inv);
    const updated = { ...inv, issues };
    upsertInvoice(updated);
    (hasErrors(issues) ? blocked : valid).push(updated);
  }

  const result = { emitted: 0, rejected: 0, blocked: blocked.length, awaiting: 0 };
  if (!valid.length) return result;

  const direct = opts.ownerApproved || hamilton.mode === 'automatico';
  if (!direct) {
    const total = valid.reduce((a, i) => a + i.amount, 0);
    const markAwaiting = (inv: Invoice) =>
      upsertInvoice({ ...inv, status: 'aguardando_aprovacao', history: [...inv.history, hist('Aguardando sua aprovação.')] });
    if (hamilton.mode === 'manual') {
      for (const inv of valid) {
        markAwaiting(inv);
        const c = customers.find((x) => x.id === inv.customerId);
        addApproval({
          agent: 'hamilton', type: 'hamilton.emit',
          title: `Emitir nota para ${c?.name ?? 'cliente'}`,
          detail: `${money(inv.amount)} · ${inv.description.slice(0, 80)}`,
          payload: { invoiceIds: [inv.id] },
        });
      }
    } else {
      valid.forEach(markAwaiting);
      addApproval({
        agent: 'hamilton', type: 'hamilton.emit',
        title: `Emitir lote de ${valid.length} nota${valid.length > 1 ? 's' : ''}`,
        detail: `Total ${money(total)} — todas validadas sem erros.`,
        payload: { invoiceIds: valid.map((i) => i.id) },
      });
    }
    result.awaiting = valid.length;
    log('hamilton', plural(`${valid.length} nota(s) validada(s) e aguardando sua aprovação.`), '#/aprovacoes');
    return result;
  }

  let done = 0;
  for (const inv of valid) {
    const r = await emitInvoice(inv.id, { ownerApproved: opts.ownerApproved });
    if (r?.status === 'autorizada') result.emitted++;
    else if (r?.status === 'rejeitada') result.rejected++;
    else result.blocked++;
    opts.onProgress?.(++done, valid.length);
  }
  return result;
}

export async function cancelInvoice(id: string, reason: string): Promise<{ ok: boolean; message: string }> {
  const { upsertInvoice, log, hamilton } = getApp();
  const inv = getInv(id);
  if (!inv) return { ok: false, message: 'Nota não encontrada.' };
  if (inv.status !== 'autorizada') return { ok: false, message: 'Só é possível cancelar notas autorizadas.' };
  if (!podeEmitirNotas()) return { ok: false, message: 'Seu acesso não permite cancelar notas. Peça ao dono ou a quem cuida do fiscal.' };
  if (inv.simulada) return { ok: false, message: 'Esta nota é uma simulação: não existe na prefeitura para cancelar.' };
  if (reason.trim().length < 15) return { ok: false, message: 'A justificativa precisa ter pelo menos 15 caracteres.' };
  // emissor real: o cancelamento precisa ser aceito pela prefeitura antes de marcarmos aqui
  if (hamilton.provider !== 'simulador') {
    try {
      const r = await cApi<ServerNfse>('/api/nfse/cancelar', { method: 'POST', body: JSON.stringify({ ref: inv.ref, ambiente: inv.environment, justificativa: reason.trim() }) });
      if (r.status !== 'cancelada') return { ok: false, message: r.mensagem || 'O emissor recusou o cancelamento.' };
    } catch (e) {
      return { ok: false, message: `${erroClaro(e)} Nada foi cancelado.` };
    }
  }
  upsertInvoice({ ...inv, status: 'cancelada', cancelReason: reason.trim(), history: [...inv.history, hist(`Cancelada: ${reason.trim()}`)] });
  log('hamilton', `Nota nº ${inv.number} cancelada.`);
  return { ok: true, message: 'Nota cancelada.' };
}

// ------------------------- Comandos (voz/texto) -------------------------

export type Period = 'hoje' | 'ontem' | 'semana' | 'mes' | 'todas';

export interface HamiltonCommand {
  acao: 'emitir_lote' | 'emitir_avulsa' | 'consultar' | 'desconhecido';
  periodo: Period;
  cliente: string;
  avulsa: { tomador_nome: string; documento: string; valor: number; servico: string } | null;
  resposta: string;
}

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ------------------------- Resolver todas -------------------------

interface LoteServidor { lote: string; total: number; prontas: number; erros: number; faltam: number; segundos: number; itens: { ref: string; estado: string; resultado: ServerNfse | null }[]; recusadas?: { ref: string; mensagem: string }[] }
const naFocus = (ref: string) => ref.replace(/[:#]/g, '-');

/** traz para o app o que o servidor já resolveu (inclusive com o app fechado) */
function aplicarLote(l: LoteServidor) {
  for (const x of l.itens) {
    const inv = x.resultado && getApp().invoices.find((i) => naFocus(i.ref) === x.ref && i.status === 'processando'); if (!inv || !x.resultado) continue;
    if (x.resultado.status === 'autorizada') markAuthorized(x.resultado.consertos?.length ? { ...inv, history: [...inv.history, hist(nm('O Hamilton ajustou a nota às regras da sua cidade e enviou de novo.'))] } : inv, fromServer(x.resultado));
    else getApp().upsertInvoice({ ...inv, status: 'rejeitada', rejectionReason: x.resultado.mensagem, history: [...inv.history, hist(`Rejeitada: ${x.resultado.mensagem ?? ''}`)] });
  }
}

/** tudo que foi recebido e ainda não tem nota, de qualquer agente. Olha os últimos 60 dias. */
export function listaSemNota(): SemNota[] {
  const { sales, invoices, charges, transactions, customers, services, hamilton, company } = getApp();
  return semNota({ sales, invoices, charges, transactions, customers, services, ignoradas: hamilton.ignoradas, donos: [company.owner, company.name, company.tradeName], desde: toYMD(addDays(new Date(), -60)) });
}
export const naoPrecisaNota = (id: string) => { if (id.startsWith('v:')) getApp().removeSale(id.slice(2)); else getApp().setHamilton({ ignoradas: [...(getApp().hamilton.ignoradas ?? []), id].slice(-2000) }); };

/** completa um item com o que a pessoa respondeu; cria o cliente se ainda não existe */
export function completar(x: SemNota, p: { nome?: string; documento?: string; semDocumento?: boolean; email?: string; serviceId?: string; valor?: number }): void {
  const a = getApp(); let id = x.customerId;
  const nome = (p.nome ?? x.nome).trim(), cliente = id ? undefined : acharCliente(a.customers, nome, x.fone, p.documento);
  if (!id && cliente) id = cliente.id;
  if (!id && nome) id = a.addCustomer({ name: nome, document: '', phone: x.fone, email: '', cep: '', street: '', number: '', district: '', city: '', uf: '', ibgeCode: '' });
  if (id) a.updateCustomer(id, { ...(p.nome ? { name: nome } : {}), ...(p.documento !== undefined ? { document: limpaDocumento(p.documento), semDocumento: false } : {}), ...(p.semDocumento ? { semDocumento: true, document: '' } : {}), ...(p.email ? { email: p.email.trim() } : {}), ...(x.fone && !a.customers.find((c) => c.id === id)?.phone ? { phone: x.fone } : {}) });
  virarVenda({ ...x, customerId: id, serviceId: p.serviceId ?? x.serviceId, valor: p.valor ?? x.valor });
}
/** cobrança ou entrada do banco vira venda (com a marca de onde veio, para nunca faturar duas vezes) */
function virarVenda(x: SemNota): string | undefined {
  const a = getApp(), s = a.services.find((y) => y.id === x.serviceId);
  if (x.origem === 'venda') { const id = x.id.slice(2); a.updateSale(id, { ...(x.customerId ? { customerId: x.customerId } : {}), ...(x.serviceId ? { serviceId: x.serviceId } : {}), amount: x.valor }); return id; }
  const ja = a.sales.find((y) => y.origem === x.id); if (ja) { a.updateSale(ja.id, { customerId: x.customerId ?? ja.customerId, serviceId: x.serviceId ?? ja.serviceId, amount: x.valor }); return ja.id; }
  if (!x.customerId) return undefined;
  return a.addSale({ customerId: x.customerId, serviceId: x.serviceId ?? '', amount: x.valor, date: x.dia, description: s?.description ?? x.descricao, origem: x.id });
}

export interface ResultadoLote { emitidas: number; valor: number; simulada: boolean; problemas: { nome: string; invoiceId: string; motivo: string; ajuda: string; campo?: string }[]; noServidor: number }
/** O botão do Hamilton: emite tudo que está completo. O toque da pessoa é a aprovação. */
export async function resolverTodas(itens: SemNota[], andou: (feitas: number, total: number) => void = () => undefined, largou: () => boolean = () => false): Promise<ResultadoLote> {
  const notas: Invoice[] = [];
  for (const x of itens) {
    if (x.falta.length) continue;
    const id = virarVenda(x), venda = id && getApp().sales.find((s) => s.id === id); if (!venda) continue;
    const inv = invoiceForSale(venda); if (inv.status === 'autorizada' || inv.status === 'processando') continue;
    const s = getApp().services.find((y) => y.id === venda.serviceId);
    notas.push({ ...inv, customerId: venda.customerId, serviceId: venda.serviceId, amount: round2(venda.amount), description: (inv.description.length >= 10 ? inv.description : s?.description || s?.name || '').trim(), ...computeTaxes(venda.amount, inv.deductions, s), environment: getApp().hamilton.environment });
  }
  const ids = notas.map((n) => n.id), boas: Invoice[] = [];
  for (const n of notas) {
    const issues = validateInvoice(n), ok = !hasErrors(issues) && podeEmitirNotas();
    const nova: Invoice = { ...n, issues, status: 'rascunho', approvedByOwner: true }; getApp().upsertInvoice(nova); if (ok) boas.push(nova);
  }
  andou(0, boas.length);
  if (getApp().hamilton.provider === 'simulador') {
    let f = 0; for (let i = 0; i < boas.length; i += 6) await Promise.all(boas.slice(i, i + 6).map(async (n) => { await emitInvoice(n.id, { ownerApproved: true }); andou(++f, boas.length); }));
  } else if (boas.length) {
    for (const n of boas) getApp().upsertInvoice({ ...n, status: 'processando', history: [...n.history, hist(nm('Na fila do Hamilton. Pode fechar o app.'))] });
    let l: LoteServidor | null = null;
    try { l = await cApi<LoteServidor>('/api/nfse/lote', { method: 'POST', body: JSON.stringify({ notas: boas.map(connectorPayload) }) }); }
    catch (e) {
      const st = e instanceof ConnectorError ? e.status : 0;
      // sem resposta pode ter chegado: fica "processando" e a conferência resolve. Recusa clara volta para rascunho.
      if (st && st < 500 || st === 503) for (const n of boas) getApp().upsertInvoice({ ...n, status: 'rejeitada', rejectionReason: (e as Error).message, history: [...n.history, hist(`Não saiu: ${(e as Error).message}`)] });
    }
    for (const r of l?.recusadas ?? []) { const n = boas.find((b) => b.ref === r.ref); if (n) getApp().upsertInvoice({ ...n, status: 'rejeitada', rejectionReason: r.mensagem, history: [...n.history, hist(`Não saiu: ${r.mensagem}`)] }); }
    while (l) { aplicarLote(l); andou(l.prontas + l.erros, l.total); if (!l.faltam || largou()) break; await sleep(l.total > 30 ? 4000 : 2000); l = await cApi<LoteServidor>(`/api/nfse/lote?id=${l.lote}`).catch(() => l); }
  }
  const fim = ids.map(getInv).filter((x): x is Invoice => !!x), certas = fim.filter((x) => x.status === 'autorizada');
  return {
    emitidas: certas.length, valor: certas.reduce((a, x) => a + x.amount, 0), simulada: certas.some((x) => x.simulada), noServidor: fim.filter((x) => x.status === 'processando').length,
    problemas: fim.filter((x) => x.status === 'rejeitada' || x.status === 'rascunho').map((x) => {
      const e = x.issues.find((i) => i.level === 'erro'), motivo = x.status === 'rejeitada' ? x.rejectionReason ?? '' : e?.message ?? `O acesso de ${getPapelNome()} não permite emitir.`;
      return { nome: getApp().customers.find((c) => c.id === x.customerId)?.name ?? 'Cliente', invoiceId: x.id, motivo, ajuda: x.status === 'rejeitada' ? explicarErro(motivo) : motivo, campo: x.status === 'rascunho' ? e?.field : undefined };
    }),
  };
}

function demoInterpret(text: string): HamiltonCommand {
  const t = strip(text);
  const periodo: Period = /\bontem\b/.test(t) ? 'ontem' : /semana/.test(t) ? 'semana' : /\bmes\b/.test(t) ? 'mes' : /\bhoje\b|\bdo dia\b/.test(t) ? 'hoje' : 'todas';
  const valor = valorNaFrase(t) || parseMoneyInput(t.replace(/\b(uma|1)\s+nota\b/g, '').match(/\d[\d.,]*(?:\s*mil\b)?/)?.[0] ?? '');
  const para = text.match(/\bpara\s+(?:o\s+|a\s+)?([A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wÀ-ú]+(?:\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wÀ-ú]+)*)/);
  if (/\b(uma|1)\s+nota\b|nota\s+(avulsa|de\s+\d)/.test(t) && valor && para) {
    const v = valor;
    return { acao: 'emitir_avulsa', periodo, cliente: para[1], avulsa: { tomador_nome: para[1], documento: '', valor: v, servico: '' }, resposta: `Vou preparar uma nota de ${money(v)} para ${para[1]}.` };
  }
  if (/emit|faz|fazer|gera|gerar|solta|manda/.test(t)) {
    return { acao: 'emitir_lote', periodo, cliente: para?.[1] ?? '', avulsa: null, resposta: 'Vou separar as vendas pendentes e preparar as notas.' };
  }
  if (/quant|consult|mostra|ver|lista/.test(t)) return { acao: 'consultar', periodo, cliente: '', avulsa: null, resposta: 'Aqui está o resumo.' };
  return { acao: 'desconhecido', periodo, cliente: '', avulsa: null, resposta: nm('Não entendi o comando. Tente: "Hamilton, emite as notas de hoje".') };
}

export async function interpretCommand(text: string): Promise<HamiltonCommand> {
  if (!aiReady()) return demoInterpret(text);
  const { customers, services } = getApp();
  const schema = obj({
    acao: enm(['emitir_lote', 'emitir_avulsa', 'consultar', 'desconhecido']),
    periodo: enm(['hoje', 'ontem', 'semana', 'mes', 'todas']),
    cliente: str('nome do cliente para filtrar o lote, ou vazio'),
    avulsa: nullable(obj({ tomador_nome: str(), documento: str('CPF/CNPJ só se foi dito; senão vazio'), valor: num(), servico: str('nome do serviço do catálogo, se identificável') })),
    resposta: str('frase curta para o dono confirmando o que você entendeu'),
  });
  const r = await structured<HamiltonCommand>({
    agent: 'hamilton',
    master: HAMILTON_PROMPT,
    extra: `Clientes cadastrados: ${customers.map((c) => c.name).join('; ') || 'nenhum'}\nServiços: ${services.map((s) => s.name).join('; ') || 'nenhum'}`,
    content: `Comando do dono: "${text}"`,
    schema,
    effort: 'low',
  });
  // o Hamilton nunca age com base em uma resposta fora do formato: usa a leitura local
  const acoes = ['emitir_lote', 'emitir_avulsa', 'consultar', 'desconhecido'];
  const periodos = ['hoje', 'ontem', 'semana', 'mes', 'todas'];
  if (!r || !acoes.includes(r.acao) || !periodos.includes(r.periodo)) return demoInterpret(text);
  if (r.acao === 'emitir_avulsa' && !(r.avulsa && typeof r.avulsa.valor === 'number' && r.avulsa.valor > 0)) return demoInterpret(text);
  return { ...r, cliente: String(r.cliente ?? ''), resposta: String(r.resposta ?? '') };
}

export function salesForPeriod(periodo: Period, cliente = ''): PendingSale[] {
  const { sales, customers, invoices } = getApp();
  const today = new Date();
  const ymd = toYMD(today);
  const inPeriod = (d: string) => {
    switch (periodo) {
      case 'hoje': return d === ymd;
      case 'ontem': return d === toYMD(addDays(today, -1));
      case 'semana': return d >= toYMD(addDays(today, -today.getDay())) && d <= ymd;
      case 'mes': return d.slice(0, 7) === ymd.slice(0, 7);
      default: return true;
    }
  };
  const name = strip(cliente);
  return sales.filter((s) => {
    const inv = invoices.find((i) => i.id === s.invoiceId);
    const pending = !inv || inv.status === 'rascunho' || inv.status === 'rejeitada';
    const c = customers.find((x) => x.id === s.customerId);
    return pending && inPeriod(s.date) && (!name || strip(c?.name ?? '').includes(name));
  });
}

export function findCustomerByName(name: string): FiscalCustomer | undefined {
  const n = strip(name);
  return getApp().customers.find((c) => strip(c.name) === n) || getApp().customers.find((c) => strip(c.name).includes(n));
}

export function canGoAutomatic() {
  const { hamilton } = getApp();
  return hamilton.approvedCount >= hamilton.approvalsRequired;
}

export function fiscalSummary() {
  const { invoices } = getApp();
  const today = toYMD(new Date());
  const month = today.slice(0, 7);
  // simulações não contam como notas emitidas (não foram à prefeitura)
  const auth = invoices.filter((i) => i.status === 'autorizada' && !i.simulada);
  return {
    today: auth.filter((i) => i.authorizedAt && toYMD(new Date(i.authorizedAt)) === today).length,
    monthCount: auth.filter((i) => i.competence.startsWith(month)).length,
    monthValue: auth.filter((i) => i.competence.startsWith(month)).reduce((a, i) => a + i.amount, 0),
    awaiting: invoices.filter((i) => i.status === 'aguardando_aprovacao').length,
    blocked: invoices.filter((i) => i.status === 'rascunho' && hasErrors(i.issues)).length,
    rejected: invoices.filter((i) => i.status === 'rejeitada').length,
    processing: invoices.filter((i) => i.status === 'processando').length,
    simulated: invoices.filter((i) => i.status === 'autorizada' && i.simulada).length,
  };
}


/**
 * Se o app foi fechado no meio de uma transmissão, a nota ficaria presa em "processando".
 * Simulador: volta para rascunho. Emissor real: fica em processando e a conferência abaixo resolve pela referência.
 */
/** `paradas`: as que já estavam no meio quando o app abriu (as de agora não podem ser mexidas) */
export function recoverInterrupted(paradas?: Set<string>) {
  const { invoices, upsertInvoice, hamilton } = getApp();
  if (hamilton.provider !== 'simulador') return;
  for (const inv of invoices) {
    if (inv.status !== 'processando' || (paradas && !paradas.has(inv.id))) continue;
    upsertInvoice({ ...inv, status: 'rascunho', history: [...inv.history, hist('Transmissão interrompida (o app foi fechado). Pode emitir de novo com segurança.')] });
  }
}

let reconciling = false;
/** Confere no emissor as notas que ficaram "processando" (prefeitura lenta, internet caiu, app fechado). */
export async function reconcileProcessing() {
  const { hamilton, upsertInvoice, log } = getApp();
  if (reconciling || hamilton.provider === 'simulador' || !connectorConf()) return;
  reconciling = true;
  try {
    const fila = await cApi<LoteServidor>('/api/nfse/lote').catch(() => null); if (fila) aplicarLote(fila);
    for (const inv of getApp().invoices.filter((i) => i.status === 'processando')) {
      const last = inv.history[inv.history.length - 1]?.at;
      if (last && Date.now() - new Date(last).getTime() < 60_000) continue; // pode estar sendo emitida agora
      let r: ServerNfse;
      try { r = await cApi<ServerNfse>(`/api/nfse/${encodeURIComponent(inv.ref)}`); } catch { return; } // sem internet: tenta depois
      const cur = getInv(inv.id);
      if (!cur || cur.status !== 'processando') continue;
      if (r.status === 'autorizada') markAuthorized(cur, fromServer(r));
      else if (r.status === 'nao_encontrada') upsertInvoice({ ...cur, status: 'rascunho', history: [...cur.history, hist('Conferido no emissor: a nota NÃO foi emitida. Pode emitir de novo com segurança.')] });
      else if (r.status === 'erro') {
        upsertInvoice({ ...cur, status: 'rejeitada', rejectionReason: r.mensagem, history: [...cur.history, hist(`Rejeitada: ${r.mensagem ?? ''}`)] });
        log('hamilton', `Nota rejeitada pelo emissor: ${r.mensagem ?? ''}`, '#/agente/hamilton');
      }
    }
  } finally {
    reconciling = false;
  }
}

/** Baixa o XML oficial da nota (o servidor busca no emissor com o token, que nunca chega ao aparelho). */
export async function baixarXml(inv: Invoice): Promise<{ ok: boolean; message: string; blob?: Blob }> {
  const conf = connectorConf();
  if (inv.simulada) return { ok: false, message: 'Esta nota é uma simulação: não existe XML oficial.' };
  if (!conf) return { ok: false, message: 'O XML fica guardado no servidor. Conecte este aparelho para baixar.' };
  try {
    const r = await fetch(`${conf.url}/api/nfse/${encodeURIComponent(inv.ref)}/xml`, { headers: { Authorization: `Bearer ${conf.token}` } });
    if (!r.ok) {
      const d = (await r.json().catch(() => ({}))) as { mensagem?: string };
      return { ok: false, message: d.mensagem || `O servidor não entregou o XML (HTTP ${r.status}).` };
    }
    return { ok: true, message: 'XML baixado.', blob: await r.blob() };
  } catch (e) {
    return { ok: false, message: `Sem conexão com o servidor (${erroClaro(e)}).` };
  }
}

/** Explica um erro do emissor/validação em linguagem simples (sem IA: regras para os casos mais comuns). */
export function explicarErro(msg: string): string {
  const t = strip(msg);
  const cod = msg.match(/E0\d{3}\b/)?.[0] ?? '', PRONTAS: Record<string, string> = {
    E0188: 'O CNPJ do cliente está errado. Peça de novo e corrija o cadastro.', E0190: 'Este CNPJ não existe na Receita. Confira com o cliente.', E0202: 'O cliente da nota é a sua própria empresa. Troque o cliente.', E0206: 'O CPF do cliente está errado. Peça de novo e corrija o cadastro.', E0207: 'Este CPF não existe na Receita. Confira com o cliente.',
    E0235: 'Cliente com CNPJ precisa do endereço completo. Coloque o CEP no cadastro.', E0240: 'O CEP não bate com a cidade do cliente. Corrija o CEP.', E0238: 'A cidade do cliente não bate. Coloque o CEP de novo no cadastro.',
    E0116: 'A cidade exige a inscrição municipal. Coloque em Ajustes, Empresa.', E0160: 'O regime em Ajustes não é o mesmo da Receita (MEI, Simples ou outro). Confirme com o contador.', E0310: 'A sua cidade não aceita este código de serviço. Escolha outro em Serviços ou pergunte ao contador.', E0178: 'A cidade não aceita este regime especial. Fale com o contador.',
  };
  if (PRONTAS[cod]) return PRONTAS[cod];
  if (/recusou a chave|token/.test(t)) return 'A chave do emissor não foi aceita. Confira em Conexões, Emissor de notas.';
  if (/cnpj|cpf|documento/.test(t) && /invalid|inexist|nao encontr/.test(t)) return 'O CPF/CNPJ do cliente está errado ou não existe na Receita. Confira o cadastro do cliente.';
  if (/tributacao nacional|ctribnac|codigo de servico|lista de servico/.test(t)) return 'O código do serviço não é aceito pela prefeitura. Confirme com o contador o código de tributação nacional (6 dígitos) e o item da LC 116 do serviço.';
  if (/aliquota|iss/.test(t)) return 'A alíquota de ISS não confere com a do município para esse serviço. Confirme a alíquota com o contador.';
  if (/inscricao municipal|\bim\b/.test(t)) return 'A inscrição municipal da empresa está faltando ou errada (Ajustes › Empresa).';
  if (/certificado/.test(t)) return 'Problema com o certificado digital no emissor (vencido ou não cadastrado). Atualize o certificado A1 no painel da Focus NFe.';
  if (/prazo/.test(t) && /cancel/.test(t)) return 'Passou o prazo de cancelamento. Agora só por substituição da nota ou processo na prefeitura — fale com o contador.';
  if (/duplic|ja exist|ja process/.test(t)) return nm('Essa nota já foi enviada antes. O Hamilton não emite de novo para não duplicar.');
  if (/conexao|timeout|indisponi|502|503|504/.test(t)) return nm('O emissor ou a prefeitura não responderam. Nada foi emitido em duplicidade; o Hamilton confere de novo sozinho.');
  return 'O emissor recusou a nota. Leia a mensagem acima, corrija o cadastro indicado e tente de novo; se não souber o que é, mostre ao contador.';
}

/** Reenvia a nota (PDF e XML) por e-mail pelo emissor. */
export async function enviarPorEmail(inv: Invoice, emails: string[]): Promise<{ ok: boolean; message: string }> {
  if (inv.simulada) return { ok: false, message: 'Simulação não tem nota oficial para enviar.' };
  if (inv.status !== 'autorizada' && inv.status !== 'cancelada') return { ok: false, message: 'Só dá para enviar notas autorizadas.' };
  const lista = emails.map((e) => e.trim()).filter(Boolean);
  if (!lista.length || lista.some((e) => !isValidEmail(e))) return { ok: false, message: 'Confira os e-mails.' };
  try {
    await cApi(`/api/nfse/${encodeURIComponent(inv.ref)}/email`, { method: 'POST', body: JSON.stringify({ emails: lista.slice(0, 10) }) });
    getApp().upsertInvoice({ ...inv, history: [...inv.history, hist(`Enviada por e-mail para ${lista.join(', ')} (pelo emissor).`)] });
    return { ok: true, message: 'Pedido de envio aceito pelo emissor. O e-mail pode levar alguns minutos.' };
  } catch (e) {
    return { ok: false, message: erroClaro(e) };
  }
}

export interface ItemProntidao { ok: boolean; texto: string; ajuda?: string; link?: string }
/** Checklist: o que falta para emitir notas de verdade (nada aqui é inventado: tudo vem dos dados e do servidor). */
export function prontidaoFiscal(): ItemProntidao[] {
  const { company, services, invoices, hamilton, integrations } = getApp();
  const f = integrations.connector.info?.features;
  const conectado = !!connectorConf();
  const homologOk = invoices.some((i) => i.status === 'autorizada' && !i.simulada && i.environment === 'homologacao');
  const servOk = services.length > 0 && services.every((s) => !!servicoPorCodigo(s.nationalCode) && /^\d{1,2}\.\d{2}$/.test(s.lc116Item));
  return [
    { ok: conectado, texto: 'Servidor da empresa conectado', ajuda: 'Conexões › Servidor da empresa', link: '#/integracoes' },
    { ok: !!f?.nfse, texto: 'Token da Focus NFe no servidor (teste em Conexões › Emissor de notas)', link: '#/integracoes' },
    { ok: isValidCNPJ(company.cnpj), texto: 'CNPJ da empresa válido', ajuda: 'Ajustes › Empresa', link: '#/ajustes' },
    { ok: isValidIBGE(company.ibgeCode), texto: 'Código IBGE do município', link: '#/ajustes' },
    { ok: servOk, texto: 'Serviço cadastrado com o código certo', ajuda: 'aba Serviços' },
    { ok: homologOk, texto: 'Pelo menos uma nota de teste autorizada em homologação' },
    { ok: hamilton.environment === 'producao' ? homologOk : true, texto: hamilton.environment === 'producao' ? 'Em PRODUÇÃO (notas com valor fiscal)' : 'Em homologação (testes sem valor fiscal) — troque para produção só depois do teste' },
  ];
}
