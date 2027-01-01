// Hamilton → NFS-e de verdade, pelo provedor Focus NFe (padrão nacional, rota /v2/nfsen).
// O certificado digital A1 fica cadastrado no painel da Focus NFe — nunca neste servidor nem no celular.
// Idempotência: a "ref" de cada nota é a referência na Focus. Antes de emitir, consultamos a ref;
// se a nota já existir, devolvemos a mesma (nunca emite duas vezes).
import { limpaDocumento } from '../src/lib/validators.ts';
import type { Deps } from './app.ts';
import { HttpError, readJson, send, type Router } from './http.ts';
import { notificar } from './push.ts';

export interface EmitPayload {
  ref: string;
  ambiente: 'homologacao' | 'producao';
  prestador: { cnpj: string; inscricao_municipal?: string; codigo_municipio: string; regime: string };
  tomador?: { name?: string; document?: string; email?: string; cep?: string; street?: string; number?: string; district?: string; ibgeCode?: string } | null;
  servico?: { nationalCode?: string; lc116Item?: string; cnae?: string; nbs?: string } | null;
  /** classificação da CBS e do IBS do serviço (tabela oficial); ausente = a nota sai sem esse grupo */
  ibscbs?: { situacao?: string; classe?: string; indicador?: string } | null;
  /** ME/EPP: quanto do preço vai em imposto no Simples, em % (Lei da Transparência) */
  tributos_simples?: number;
  valores: { servico: number; deducoes?: number; aliquota_iss?: number; iss?: number; iss_retido?: boolean };
  discriminacao: string;
  competencia: string;
}

export type EmitResult =
  | { status: 'autorizada'; numero: string; codigo_verificacao?: string; chave_acesso?: string; data_emissao?: string; url_portal?: string; url_danfse?: string; tem_xml?: boolean }
  | { status: 'processando'; mensagem: string }
  | { status: 'erro'; mensagem: string }
  | { status: 'cancelada'; mensagem: string };

const digits = (s = '') => s.replace(/\D/g, '');

/** Data e hora de Brasília, um minuto atrás: o servidor roda em outro fuso, e o sistema nacional recusa data à frente da dele (E0008/E0015). */
export function dataDeEmissao(agora = Date.now()) { return `${new Date(agora - 60_000 - 3 * 36e5).toISOString().slice(0, 19)}-03:00`; }

/** Opção do Simples Nacional no padrão nacional: 1 = não optante, 2 = MEI, 3 = ME/EPP. */
const opcaoSimples = (regime: string) => (regime === 'mei' ? 2 : regime === 'simples' ? 3 : 1);

/** Consertos que o Hamilton sabe fazer sozinho quando a prefeitura recusa. O que deu certo vale para as próximas notas da empresa. */
export type Ajuste = 'sem_im' | 'aliquota' | 'sem_aliquota' | 'sem_ibscbs' | 'sem_nbs' | 'sem_endereco';
const corta = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Monta a nota seguindo as regras oficiais (leiaute 1.02 e Anexo I do Sistema Nacional NFS-e). O número da regra está ao lado. */
export function focusBody(p: EmitPayload, extra: Record<string, unknown>, ajustes: ReadonlySet<string> = new Set()): Record<string, unknown> {
  const t = p.tomador ?? {}, doc = limpaDocumento(t.document), identificado = doc.length === 11 || doc.length === 14;
  const op = opcaoSimples(p.prestador.regime), retido = !!p.valores.iss_retido, aliquota = Math.min(5, Math.max(0, Number(p.valores.aliquota_iss) || 0));
  const emissao = dataDeEmissao(), im = digits(p.prestador.inscricao_municipal);
  // o endereço vai inteiro ou não vai: pela metade o esquema oficial recusa
  const endereco = identificado && !ajustes.has('sem_endereco') && digits(t.cep).length === 8 && digits(t.ibgeCode).length === 7 && corta(t.street, 255) && corta(t.district, 60);
  const nbs = ajustes.has('sem_nbs') ? '' : digits(p.servico?.nbs), ic = p.ibscbs;
  const comReforma = nbs.length === 9 && !ajustes.has('sem_ibscbs') && !!ic && /^\d{3}$/.test(ic.situacao ?? '') && /^\d{6}$/.test(ic.classe ?? '') && /^\d{6}$/.test(ic.indicador ?? '') && p.competencia >= '2026-01-01'; // E0850, E0322
  // alíquota: no Simples só com ISS retido (E0625, E0631); fora do Simples, quem manda é o município (E0617, E0619)
  const mandaAliquota = aliquota > 0 && !ajustes.has('sem_aliquota') && op !== 2 && ((retido && op === 3) || ajustes.has('aliquota'));
  const pct = (v: number) => Math.min(99.99, Math.max(0, v)).toFixed(2);
  const body: Record<string, unknown> = {
    data_emissao: emissao,
    data_competencia: p.competencia > emissao.slice(0, 10) ? emissao.slice(0, 10) : p.competencia, // E0015
    codigo_municipio_emissora: Number(digits(p.prestador.codigo_municipio)),
    finalidade_emissao: 0,
    cnpj_prestador: limpaDocumento(p.prestador.cnpj),
    ...(im && !ajustes.has('sem_im') ? { inscricao_municipal_prestador: im } : {}), // E0116, E0120
    codigo_opcao_simples_nacional: op,
    ...(op === 3 ? { regime_tributario_simples_nacional: 1 } : {}), // E0166 obriga para ME/EPP; E0162 proíbe para os demais
    regime_especial_tributacao: 0, // E0175
    ...(identificado ? { [doc.length === 14 ? 'cnpj_tomador' : 'cpf_tomador']: doc, razao_social_tomador: corta(t.name, 300), ...(t.email ? { email_tomador: corta(t.email, 80) } : {}) } : {}),
    ...(endereco ? { codigo_municipio_tomador: Number(digits(t.ibgeCode)), cep_tomador: digits(t.cep), logradouro_tomador: corta(t.street, 255), numero_tomador: corta(t.number, 60) || 'S/N', bairro_tomador: corta(t.district, 60) } : {}),
    indicador_destinatario: 0,
    consumidor_final: doc.length === 14 ? 0 : 1,
    codigo_municipio_prestacao: Number(digits(p.prestador.codigo_municipio)),
    codigo_tributacao_nacional_iss: digits(p.servico?.nationalCode),
    ...(nbs.length === 9 ? { codigo_nbs: nbs } : {}),
    descricao_servico: p.discriminacao.trim().slice(0, 2000),
    valor_servico: p.valores.servico,
    tributacao_iss: 1,
    tipo_retencao_iss: retido ? 2 : 1,
    ...(mandaAliquota ? { percentual_aliquota_relativa_municipio: pct(aliquota) } : {}),
    // total de tributos, uma forma para cada regime (E0710, E0712, E0713)
    ...(op === 2 ? { indicador_total_tributacao: '0' } : op === 3 ? { percentual_total_tributos_simples_nacional: pct(Number(p.tributos_simples) || 6) }
      : { percentual_total_tributos_federais: '13.45', percentual_total_tributos_estaduais: '0.00', percentual_total_tributos_municipais: pct(aliquota) }),
    ...(comReforma ? { ibs_cbs_situacao_tributaria: ic!.situacao, ibs_cbs_classificacao_tributaria: ic!.classe, codigo_indicador_operacao: ic!.indicador } : {}),
  };
  if (p.valores.deducoes) body.valor_deducoes = p.valores.deducoes;
  // campos que o município ou o contador exigirem (FOCUS_CAMPOS_EXTRAS) têm a palavra final
  return { ...body, ...extra };
}

/** Leu a recusa, sabe consertar? Nunca troca valor, cliente nem serviço: só campo que o município pede ou proíbe. */
export function consertoPara(msg: string, p: EmitPayload, ja: ReadonlySet<string>): Ajuste | null {
  const t = msg.normalize('NFD').replace(/[\u0300-\u036f]/g, ''), tem = (re: RegExp) => re.test(t), pode = (a: Ajuste) => !ja.has(a);
  if (tem(/E0120\b/) && p.prestador.inscricao_municipal && pode('sem_im')) return 'sem_im';
  if (tem(/E06(17|25|31|35)\b/) && pode('sem_aliquota')) return 'sem_aliquota';
  if (tem(/E06(19|40)\b/) && Number(p.valores.aliquota_iss) > 0 && pode('aliquota')) return 'aliquota';
  if (tem(/E0316\b/) && pode('sem_nbs')) return 'sem_nbs';
  if (p.ibscbs && pode('sem_ibscbs') && (tem(/E0850\b/) || tem(/IBSCBS|IBS\/CBS|cClassTrib|cIndOp|ibs_cbs|indicador_operacao|indicador da operacao/i))) return 'sem_ibscbs';
  // para pessoa física o endereço é opcional; para empresa é obrigatório (E0235), então aí a pessoa precisa corrigir
  if (tem(/E02(38|40)\b/) && limpaDocumento(p.tomador?.document).length !== 14 && pode('sem_endereco')) return 'sem_endereco';
  return null;
}

/** Junta as mensagens de erro que a Focus/prefeitura devolver, em qualquer formato conhecido. */
export function focusErrors(data: Record<string, unknown>): string {
  const msgs: string[] = [];
  const erros = data.erros;
  if (Array.isArray(erros)) for (const e of erros) {
    if (e && typeof e === 'object') {
      const o = e as Record<string, unknown>;
      msgs.push([o.codigo, o.mensagem, o.correcao].filter(Boolean).join(' — '));
    } else if (typeof e === 'string') msgs.push(e);
  }
  for (const k of ['mensagem_sefaz', 'mensagem']) if (typeof data[k] === 'string' && data[k]) msgs.push(String(data[k]));
  return [...new Set(msgs.filter(Boolean))].join(' | ') || 'O emissor recusou a nota sem dar o motivo.';
}

function toResult(data: Record<string, unknown>): EmitResult {
  const status = String(data.status ?? '');
  // campos conforme a documentação oficial da Focus NFe (NFSe Nacional › Consultar)
  if (status === 'autorizado') {
    return {
      status: 'autorizada',
      numero: String(data.numero ?? ''),
      codigo_verificacao: data.codigo_verificacao ? String(data.codigo_verificacao) : undefined,
      chave_acesso: data.codigo_verificacao ? String(data.codigo_verificacao) : undefined,
      data_emissao: data.data_emissao ? String(data.data_emissao) : undefined,
      url_portal: typeof data.url === 'string' ? data.url : undefined,
      url_danfse: typeof data.url_danfse === 'string' ? data.url_danfse : undefined,
      tem_xml: typeof data.caminho_xml_nota_fiscal === 'string' && !!data.caminho_xml_nota_fiscal,
    };
  }
  if (status === 'processando_autorizacao') return { status: 'processando', mensagem: 'A prefeitura ainda está processando a nota.' };
  if (status === 'erro_cancelamento') return { status: 'erro', mensagem: `O cancelamento não foi aceito: ${focusErrors(data)}` };
  if (status === 'cancelado') return { status: 'cancelada', mensagem: 'Esta nota está cancelada no emissor.' };
  return { status: 'erro', mensagem: focusErrors(data) };
}

export function registerNfse(router: Router, { config, fetch, log, db }: Deps) {
  // histórico fiscal (auditoria): o que foi pedido ao emissor e o que ele respondeu — sem dados sensíveis
  db.exec(`CREATE TABLE IF NOT EXISTS nfse_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, acao TEXT NOT NULL, ref TEXT NOT NULL, ambiente TEXT NOT NULL, resultado TEXT NOT NULL, detalhe TEXT)`);
  const cols = (db.prepare('PRAGMA table_info(nfse_log)').all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes('usuario')) db.exec('ALTER TABLE nfse_log ADD COLUMN usuario TEXT');
  const auditar = (acao: string, ref: string, resultado: string, detalhe = '', usuario = '') =>
    db.prepare('INSERT INTO nfse_log (at, acao, ref, ambiente, resultado, detalhe, usuario) VALUES (?, ?, ?, ?, ?, ?, ?)').run(new Date().toISOString(), acao, ref.slice(0, 80), config.focus.env, resultado.slice(0, 40), detalhe.slice(0, 500), usuario.slice(0, 60));
  const auth = () => `Basic ${Buffer.from(`${config.focus.token}:`).toString('base64')}`;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const pollMs = Number(process.env.NFSE_POLL_MS ?? 2000);
  const pollTimes = Number(process.env.NFSE_POLL_TIMES ?? 20);
  db.exec(`CREATE TABLE IF NOT EXISTS nfse_ajustes (regra TEXT PRIMARY KEY, at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS nfse_fila (ref TEXT PRIMARY KEY, lote TEXT NOT NULL, corpo TEXT NOT NULL, estado TEXT NOT NULL, tentativas INTEGER NOT NULL DEFAULT 0, proxima INTEGER NOT NULL DEFAULT 0, ajustes TEXT NOT NULL DEFAULT '', resultado TEXT, usuario TEXT, criada INTEGER NOT NULL)`);
  const aprendidos = () => new Set((db.prepare('SELECT regra FROM nfse_ajustes').all() as { regra: string }[]).map((x) => x.regra));
  const aprender = (a: Iterable<string>) => { for (const x of a) db.prepare('INSERT OR IGNORE INTO nfse_ajustes (regra, at) VALUES (?, ?)').run(x, new Date().toISOString()); };
  // a Focus aceita 100 pedidos por minuto; ficamos abaixo para nunca ser barrado
  const porMinuto = Number(process.env.NFSE_POR_MINUTO ?? 85), pedidos: number[] = [];
  let livreEm = 0;
  async function vez() {
    for (;;) {
      const t = Date.now(); while (pedidos.length && pedidos[0] <= t - 60_000) pedidos.shift();
      const falta = Math.max(livreEm - t, pedidos.length >= porMinuto ? pedidos[0] + 60_000 - t : 0);
      if (falta <= 0) { pedidos.push(t); return; }
      await sleep(Math.min(falta, 5000));
    }
  }

  async function focus(method: string, path: string, body?: unknown, tentativa = 0): Promise<{ status: number; data: Record<string, unknown> }> {
    let r: Response;
    await vez();
    try {
      r = await fetch(`${config.focus.base}${path}`, {
        signal: AbortSignal.timeout(45_000),
        method,
        headers: { Authorization: auth(), 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw new HttpError(502, `Sem conexão com a Focus NFe (${(e as Error).message}). Nada foi alterado; pode tentar de novo.`);
    }
    if (r.status === 429) {
      livreEm = Date.now() + Math.min(120, Math.max(1, Number(r.headers.get('retry-after')) || 30)) * (process.env.NODE_ENV === 'test' ? 5 : 1000);
      if (tentativa < 4) return focus(method, path, body, tentativa + 1);
      throw new HttpError(502, 'O emissor pediu para esperar um pouco. Nada foi alterado; o Hamilton tenta de novo.');
    }
    const text = await r.text();
    let data: Record<string, unknown> = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { mensagem: text.slice(0, 300) }; }
    return { status: r.status, data };
  }

  const ready = () => {
    if (!config.focus.token) throw new HttpError(503, 'Emissor não configurado no servidor (FOCUS_TOKEN).');
  };
  const checkEnv = (ambiente: string) => {
    if (ambiente !== config.focus.env) {
      throw new HttpError(409, ambiente === 'producao'
        ? 'O app está em PRODUÇÃO, mas o servidor está em homologação. Ajuste FOCUS_AMBIENTE=producao no servidor quando estiver pronto.'
        : 'O app está em homologação, mas o servidor está em PRODUÇÃO. Troque o app para Produção ou o servidor para homologação.');
    }
  };

  async function consult(ref: string): Promise<EmitResult | null> {
    const r = await focus('GET', `/v2/nfsen/${encodeURIComponent(ref)}`);
    if (r.status === 404) return null;
    if (r.status >= 400 && !r.data.status) return { status: 'erro', mensagem: focusErrors(r.data) };
    return toResult(r.data);
  }

  async function waitAuthorized(ref: string): Promise<EmitResult> {
    for (let i = 0; i < pollTimes; i++) {
      await sleep(pollMs);
      const r = await consult(ref);
      if (r && r.status !== 'processando') return r;
    }
    return { status: 'processando', mensagem: 'A prefeitura está demorando. O Hamilton vai conferir de novo em instantes — não emita outra vez.' };
  }

  const conferir = (p: EmitPayload) => {
    if (!p || typeof p !== 'object' || !p.ref || !/^[\w:.#-]{3,80}$/.test(p.ref)) throw new HttpError(400, 'Referência (ref) da nota inválida.');
    if (!p.valores || !(p.valores.servico > 0) || !Number.isFinite(p.valores.servico)) throw new HttpError(400, 'Valor do serviço inválido.');
    if (limpaDocumento(p.prestador?.cnpj).length !== 14) throw new HttpError(400, 'Falta o CNPJ da empresa em Ajustes.');
    if (digits(p.prestador?.codigo_municipio).length !== 7) throw new HttpError(400, 'Falta o código IBGE da cidade da empresa em Ajustes.');
    if (digits(p.servico?.nationalCode).length !== 6) throw new HttpError(400, 'Falta o código do serviço (6 números).');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.competencia ?? '') || typeof p.discriminacao !== 'string' || !p.discriminacao.trim()) throw new HttpError(400, 'Falta a data ou a descrição do serviço.');
    checkEnv(p.ambiente);
  };
  const refDe = (ref: string) => ref.replace(/[:#]/g, '-');

  /** um envio: devolve o resultado na hora ou "processando" */
  async function enviar(p: EmitPayload, ajustes: ReadonlySet<string>): Promise<EmitResult> {
    const ref = refDe(p.ref), r = await focus('POST', `/v2/nfsen?ref=${encodeURIComponent(ref)}`, focusBody(p, config.focus.extra, ajustes));
    log('nfse', `Emitir ${ref} → HTTP ${r.status} ${String(r.data.status ?? r.data.codigo ?? '')}`);
    if (r.status === 401 || r.status === 403) return { status: 'erro', mensagem: `O emissor recusou a chave ou a empresa (HTTP ${r.status}). Confira em Conexões › Emissor de notas: ${focusErrors(r.data)}` };
    if (r.status >= 500) throw new HttpError(502, 'O emissor está fora do ar. Nada foi alterado; o Hamilton tenta de novo.');
    if (r.status >= 400 && !r.data.status) {
      // "já existe/já processada": consulta e devolve a original
      if (/ja_?process|already|existe|duplic/i.test(`${String(r.data.codigo ?? '')}${String(r.data.mensagem ?? '')}`)) { const de = await consult(ref); if (de) return de; }
      return { status: 'erro', mensagem: focusErrors(r.data) };
    }
    return toResult(r.data);
  }
  /** a nota já existe no emissor? (idempotência: nunca emite duas vezes) */
  async function jaExiste(ref: string): Promise<EmitResult | null> {
    const e = await consult(ref);
    if (e?.status === 'cancelada') return { status: 'erro', mensagem: 'Já existe uma nota cancelada com esta referência. Crie uma nova venda.' };
    return e && e.status !== 'erro' ? e : null;
  }

  router.add('POST', '/api/nfse/emitir', async ({ req, res, user }) => {
    const quem = user?.nome ?? '';
    ready();
    const p = await readJson<EmitPayload>(req);
    conferir(p);
    const ref = refDe(p.ref);
    // está na fila do lote? quem emite é a fila
    const nafila = db.prepare("SELECT estado FROM nfse_fila WHERE ref = ? AND estado IN ('aguardando', 'enviada')").get(ref);
    if (nafila) return send(res, 200, { status: 'processando', mensagem: 'Esta nota já está na fila do Hamilton.' });
    let final = await jaExiste(ref);
    const ja = !!final, ajustes = aprendidos(), novos: string[] = [];
    if (final?.status === 'processando') final = await waitAuthorized(ref);
    for (let i = 0; !final && i < 4; i++) {
      const um = await enviar(p, ajustes), r = um.status === 'processando' ? await waitAuthorized(ref) : um;
      const c = r.status === 'erro' ? consertoPara(r.mensagem, p, ajustes) : null;
      if (c) { ajustes.add(c); novos.push(c); log('nfse', `${ref}: consertei sozinho (${c}) e enviei de novo`); continue; }
      final = r;
    }
    final ??= { status: 'erro', mensagem: 'O emissor recusou a nota.' };
    if (final.status === 'autorizada') aprender(novos);
    if (!ja) auditar('emitir', ref, final.status, final.status === 'autorizada' ? `nº ${final.numero}${novos.length ? ` (consertos: ${novos.join(', ')})` : ''}` : 'mensagem' in final ? final.mensagem : '', quem);
    send(res, 200, final.status === 'autorizada' && novos.length ? { ...final, consertos: novos } : final);
  });

  // ---------------- todas de uma vez: a fila fica no servidor e continua com o app fechado ----------------
  interface NaFila { ref: string; lote: string; corpo: string; estado: string; tentativas: number; proxima: number; ajustes: string; resultado: string | null; usuario: string; criada: number }
  const passo = Number(process.env.NFSE_POLL_MS ?? 2000);
  const mudar = (n: NaFila, x: Partial<NaFila>) => { Object.assign(n, x); db.prepare('UPDATE nfse_fila SET estado = ?, tentativas = ?, proxima = ?, ajustes = ?, resultado = ? WHERE ref = ?').run(n.estado, n.tentativas, n.proxima, n.ajustes, n.resultado, n.ref); };
  function terminou(n: NaFila, r: EmitResult) {
    const ajustes = n.ajustes ? n.ajustes.split(',') : [];
    mudar(n, { estado: r.status === 'autorizada' ? 'pronta' : 'erro', resultado: JSON.stringify(r.status === 'autorizada' && ajustes.length ? { ...r, consertos: ajustes } : r) });
    if (r.status === 'autorizada') aprender(ajustes);
    auditar('emitir', n.ref, r.status, r.status === 'autorizada' ? `nº ${r.numero}${ajustes.length ? ` (consertos: ${ajustes.join(', ')})` : ''}` : 'mensagem' in r ? r.mensagem : '', n.usuario);
  }
  async function cuidar(n: NaFila) {
    const p = JSON.parse(n.corpo) as EmitPayload;
    try {
      let r: EmitResult | null;
      if (n.estado === 'enviada') r = await consult(n.ref) ?? { status: 'processando', mensagem: '' };
      else { r = await jaExiste(n.ref); r ??= await enviar(p, new Set([...aprendidos(), ...n.ajustes.split(',').filter(Boolean)])); }
      if (r.status === 'processando') {
        const velha = Date.now() - n.criada > 24 * 36e5;
        if (velha) return terminou(n, { status: 'erro', mensagem: 'A prefeitura não respondeu em 24 horas. Confira a nota no portal antes de emitir de novo.' });
        return mudar(n, { estado: 'enviada', tentativas: n.tentativas + 1, proxima: Date.now() + Math.min(60_000, passo * 2 ** Math.min(n.tentativas, 5)) });
      }
      const ja = new Set([...aprendidos(), ...n.ajustes.split(',').filter(Boolean)]), c = r.status === 'erro' && ja.size < 6 ? consertoPara(r.mensagem, p, ja) : null;
      if (c) { log('nfse', `${n.ref}: consertei sozinho (${c}) e enviei de novo`); return mudar(n, { estado: 'aguardando', ajustes: [...n.ajustes.split(',').filter(Boolean), c].join(','), proxima: 0 }); }
      terminou(n, r.status === 'cancelada' ? { status: 'erro', mensagem: 'Esta nota foi cancelada no emissor.' } : r);
    } catch (e) {
      // sem internet ou emissor fora do ar: espera e tenta de novo (antes de enviar sempre consulta, então não duplica)
      if (Date.now() - n.criada > 24 * 36e5) return terminou(n, { status: 'erro', mensagem: 'O emissor ficou fora do ar por 24 horas. Tente de novo.' });
      mudar(n, { tentativas: n.tentativas + 1, proxima: Date.now() + Math.min(15 * 60_000, passo * 2 ** Math.min(n.tentativas + 1, 9)) });
      log('nfse', `${n.ref}: ${(e as Error).message}`);
    }
  }
  let rodando = false, parar = false;
  async function rodar() {
    if (rodando || !config.focus.token) return;
    rodando = true; const lotes = new Set<string>();
    try {
      for (;;) {
        if (parar) return;
        const vez = db.prepare("SELECT * FROM nfse_fila WHERE estado IN ('aguardando', 'enviada') AND proxima <= ? ORDER BY estado, criada, ref LIMIT 4").all(Date.now()) as unknown as NaFila[];
        if (vez.length) { vez.forEach((n) => lotes.add(n.lote)); await Promise.all(vez.map(cuidar)); continue; }
        const prox = db.prepare("SELECT MIN(proxima) AS p FROM nfse_fila WHERE estado IN ('aguardando', 'enviada')").get() as { p: number | null };
        if (prox.p === null) break;
        const falta = prox.p - Date.now(); if (falta > 90_000) return; // o relógio do servidor retoma
        await sleep(Math.max(5, falta));
      }
      for (const l of lotes) {
        const q = resumo(l); if (q.total < 2) continue;
        void notificar({ config, fetch, log, db }, q.erros ? `${q.prontas} notas prontas, ${q.erros} ${q.erros === 1 ? 'precisa' : 'precisam'} de você` : `${q.prontas} notas prontas`, q.erros ? 'O Hamilton mostra o que falta em cada uma.' : 'Todas foram autorizadas.', '#/agente/hamilton').catch(() => 0);
      }
    } catch (e) { log('erro', `Fila de notas: ${(e as Error).message}`); } finally { rodando = false; }
  }
  const resumo = (lote: string) => {
    const l = db.prepare('SELECT ref, estado, resultado FROM nfse_fila WHERE lote = ? ORDER BY ref').all(lote) as { ref: string; estado: string; resultado: string | null }[];
    const conta = (e: string) => l.filter((x) => x.estado === e).length, prontas = conta('pronta'), erros = conta('erro'), faltam = l.length - prontas - erros;
    return { lote, total: l.length, prontas, erros, faltam, segundos: faltam ? Math.ceil(Math.max(6, faltam * 180 / porMinuto)) : 0, itens: l.map((x) => ({ ref: x.ref, estado: x.estado, resultado: x.resultado ? JSON.parse(x.resultado) as EmitResult : null })) };
  };

  router.add('POST', '/api/nfse/lote', async ({ req, res, user }) => {
    ready();
    const b = await readJson<{ notas?: EmitPayload[] }>(req), notas = Array.isArray(b.notas) ? b.notas : [];
    if (!notas.length || notas.length > 300) throw new HttpError(400, 'Mande de 1 a 300 notas por vez.');
    const recusadas: { ref: string; mensagem: string }[] = [], boas = new Map<string, EmitPayload>();
    for (const p of notas) { try { conferir(p); boas.set(refDe(p.ref), p); } catch (e) { if (e instanceof HttpError && e.status === 409) throw e; recusadas.push({ ref: String(p?.ref ?? ''), mensagem: (e as Error).message }); } }
    const lote = `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    for (const [ref, p] of boas) {
      const tem = db.prepare('SELECT estado FROM nfse_fila WHERE ref = ?').get(ref) as { estado: string } | undefined;
      if (tem && tem.estado !== 'erro') { db.prepare('UPDATE nfse_fila SET lote = ? WHERE ref = ?').run(lote, ref); continue; } // já na fila ou pronta: não repete
      db.prepare(`INSERT INTO nfse_fila (ref, lote, corpo, estado, usuario, criada) VALUES (?, ?, ?, 'aguardando', ?, ?)
        ON CONFLICT(ref) DO UPDATE SET lote = excluded.lote, corpo = excluded.corpo, estado = 'aguardando', tentativas = 0, proxima = 0, ajustes = '', resultado = NULL, usuario = excluded.usuario, criada = excluded.criada`).run(ref, lote, JSON.stringify(p), user?.nome ?? '', Date.now());
    }
    db.prepare("DELETE FROM nfse_fila WHERE estado IN ('pronta', 'erro') AND criada < ?").run(Date.now() - 120 * 864e5);
    void rodar();
    send(res, 200, { ...resumo(lote), recusadas });
  });
  router.add('GET', '/api/nfse/lote', ({ req, res }) => {
    const id = new URL(req.url ?? '/', 'http://x').searchParams.get('id') ?? (db.prepare('SELECT lote FROM nfse_fila ORDER BY criada DESC LIMIT 1').get() as { lote: string } | undefined)?.lote;
    void rodar();
    send(res, 200, id ? resumo(id) : { lote: '', total: 0, prontas: 0, erros: 0, faltam: 0, segundos: 0, itens: [] });
  });

  router.add('POST', '/api/nfse/cancelar', async ({ req, res, user }) => {
    const quem = user?.nome ?? '';
    ready();
    const p = await readJson<{ ref?: string; ambiente?: string; justificativa?: string }>(req);
    if (!p.ref) throw new HttpError(400, 'Informe a referência da nota.');
    const just = (p.justificativa ?? '').trim();
    if (just.length < 15) throw new HttpError(400, 'A justificativa precisa ter pelo menos 15 caracteres.');
    checkEnv(p.ambiente ?? '');
    const ref = refDe(p.ref);
    const r = await focus('DELETE', `/v2/nfsen/${encodeURIComponent(ref)}`, { justificativa: just });
    log('nfse', `Cancelar ${ref} → HTTP ${r.status} ${String(r.data.status ?? '')}`);
    if (String(r.data.status) === 'cancelado') { auditar('cancelar', ref, 'cancelada', '', quem); return send(res, 200, { status: 'cancelada' }); }
    auditar('cancelar', ref, 'erro', focusErrors(r.data), quem);
    send(res, 200, { status: 'erro', mensagem: focusErrors(r.data) });
  });

  // XML da nota: a Focus devolve só o caminho (caminho_xml_nota_fiscal), que exige o token — o servidor busca e repassa
  router.add('GET', '/api/nfse/:ref/xml', async ({ res, params }) => {
    ready();
    const ref = refDe(params.ref);
    const c = await focus('GET', `/v2/nfsen/${encodeURIComponent(ref)}`);
    const caminho = typeof c.data.caminho_xml_nota_fiscal === 'string' ? c.data.caminho_xml_nota_fiscal : '';
    if (c.status === 404 || !caminho) throw new HttpError(404, 'O emissor ainda não tem o XML desta nota.');
    if (!caminho.startsWith('/') || caminho.includes('..')) throw new HttpError(502, 'Caminho do XML inesperado no retorno do emissor.');
    let r: Response;
    try { r = await fetch(`${config.focus.base}${caminho}`, { headers: { Authorization: auth() } }); }
    catch (e) { throw new HttpError(502, `Sem conexão com a Focus NFe (${(e as Error).message}).`); }
    if (!r.ok) throw new HttpError(502, `O emissor não entregou o XML (HTTP ${r.status}).`);
    const xml = Buffer.from(await r.arrayBuffer());
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Content-Disposition': `attachment; filename="nfse-${ref}.xml"` });
    res.end(xml);
  });

  // Testa o token de verdade: consulta uma referência que não existe. 404 = o emissor reconheceu o token.
  router.add('GET', '/api/nfse/testar', async ({ res }) => {
    if (!config.focus.token) return send(res, 200, { ok: false, mensagem: 'Falta o token da Focus NFe no servidor.' });
    const r = await focus('GET', `/v2/nfsen/cvs-teste-de-conexao-${Date.now()}`);
    if (r.status === 404) return send(res, 200, { ok: true, ambiente: config.focus.env, mensagem: `Token aceito pela Focus NFe (ambiente: ${config.focus.env === 'producao' ? 'PRODUÇÃO' : 'homologação'}).` });
    if (r.status === 401 || r.status === 403) return send(res, 200, { ok: false, mensagem: `A Focus NFe recusou o token (HTTP ${r.status}). Confira se é o token do ambiente ${config.focus.env === 'producao' ? 'de produção' : 'de homologação'}.` });
    send(res, 200, { ok: false, mensagem: `Resposta inesperada da Focus NFe (HTTP ${r.status}): ${focusErrors(r.data)}` });
  });

  // reenviar a nota por e-mail (Focus: POST /v2/nfsen/{referencia}/email, até 10 e-mails)
  router.add('POST', '/api/nfse/:ref/email', async ({ req, res, params, user }) => {
    ready();
    const b = await readJson<{ emails?: unknown }>(req);
    const emails = (Array.isArray(b.emails) ? b.emails : []).map((e) => String(e).trim()).filter(Boolean);
    if (!emails.length || emails.length > 10) throw new HttpError(400, 'Informe de 1 a 10 e-mails.');
    if (emails.some((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) throw new HttpError(400, 'Há um e-mail inválido.');
    const ref = refDe(params.ref);
    const r = await focus('POST', `/v2/nfsen/${encodeURIComponent(ref)}/email`, { emails });
    if (r.status === 404) throw new HttpError(404, 'O emissor não tem nota com esta referência.');
    if (r.status >= 400) throw new HttpError(502, `O emissor não aceitou o envio: ${focusErrors(r.data)}`);
    auditar('email', ref, 'enviado', `${emails.length} destinatário(s)`, user?.nome ?? '');
    send(res, 200, { ok: true, emails });
  });

  router.add('GET', '/api/nfse/historico', ({ res }) => {
    send(res, 200, { linhas: db.prepare('SELECT at, acao, ref, ambiente, resultado, detalhe, usuario FROM nfse_log ORDER BY id DESC LIMIT 300').all() });
  });
  // por último: a rota genérica não pode engolir /testar e /historico
  router.add('GET', '/api/nfse/:ref', async ({ res, params }) => {
    ready();
    const r = await consult(refDe(params.ref));
    send(res, 200, r ?? { status: 'nao_encontrada', mensagem: 'O emissor não tem nota com esta referência — nada foi emitido.' });
  });
  return { tique: () => { void rodar(); }, parar: () => { parar = true; } };
}
