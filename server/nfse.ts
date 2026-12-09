// Hamilton → NFS-e de verdade, pelo provedor Focus NFe (padrão nacional, rota /v2/nfsen).
// O certificado digital A1 fica cadastrado no painel da Focus NFe — nunca neste servidor nem no celular.
// Idempotência: a "ref" de cada nota é a referência na Focus. Antes de emitir, consultamos a ref;
// se a nota já existir, devolvemos a mesma (nunca emite duas vezes).
import type { Deps } from './app.ts';
import { HttpError, readJson, send, type Router } from './http.ts';

export interface EmitPayload {
  ref: string;
  ambiente: 'homologacao' | 'producao';
  prestador: { cnpj: string; inscricao_municipal?: string; codigo_municipio: string; regime: string };
  tomador?: { name?: string; document?: string; email?: string; cep?: string; street?: string; number?: string; district?: string; ibgeCode?: string } | null;
  servico?: { nationalCode?: string; lc116Item?: string; cnae?: string } | null;
  valores: { servico: number; deducoes?: number; aliquota_iss?: number; iss?: number; iss_retido?: boolean };
  discriminacao: string;
  competencia: string;
}

export type EmitResult =
  | { status: 'autorizada'; numero: string; codigo_verificacao?: string; chave_acesso?: string; url?: string; xml?: string }
  | { status: 'processando'; mensagem: string }
  | { status: 'erro'; mensagem: string }
  | { status: 'cancelada'; mensagem: string };

const digits = (s = '') => s.replace(/\D/g, '');

/** Data e hora local com fuso (a Focus exige o fuso na data de emissão). */
function nowWithOffset(d = new Date()) {
  const p = (n: number) => String(Math.abs(n)).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${off >= 0 ? '+' : '-'}${p(Math.trunc(off / 60))}:${p(off % 60)}`;
}

/** Opção do Simples Nacional no padrão nacional: 1 = não optante, 2 = MEI, 3 = ME/EPP. */
const opcaoSimples = (regime: string) => (regime === 'mei' ? 2 : regime === 'simples' ? 3 : 1);

export function focusBody(p: EmitPayload, extra: Record<string, unknown>): Record<string, unknown> {
  const t = p.tomador ?? {};
  const doc = digits(t.document);
  const body: Record<string, unknown> = {
    data_emissao: nowWithOffset(),
    data_competencia: p.competencia,
    codigo_municipio_emissora: Number(digits(p.prestador.codigo_municipio)),
    cnpj_prestador: digits(p.prestador.cnpj),
    ...(p.prestador.inscricao_municipal ? { inscricao_municipal_prestador: digits(p.prestador.inscricao_municipal) } : {}),
    codigo_opcao_simples_nacional: opcaoSimples(p.prestador.regime),
    regime_especial_tributacao: 0,
    ...(doc.length === 14 ? { cnpj_tomador: doc } : doc.length === 11 ? { cpf_tomador: doc } : {}),
    ...(t.name ? { razao_social_tomador: t.name } : {}),
    ...(t.email ? { email_tomador: t.email } : {}),
    ...(t.ibgeCode ? { codigo_municipio_tomador: Number(digits(t.ibgeCode)) } : {}),
    ...(t.cep ? { cep_tomador: digits(t.cep) } : {}),
    ...(t.street ? { logradouro_tomador: t.street } : {}),
    ...(t.number ? { numero_tomador: t.number } : {}),
    ...(t.district ? { bairro_tomador: t.district } : {}),
    codigo_municipio_prestacao: Number(digits(p.prestador.codigo_municipio)),
    codigo_tributacao_nacional_iss: digits(p.servico?.nationalCode),
    descricao_servico: p.discriminacao,
    valor_servico: p.valores.servico,
    tributacao_iss: 1,
    tipo_retencao_iss: p.valores.iss_retido ? 2 : 1,
  };
  if (p.valores.deducoes) body.valor_deducoes = p.valores.deducoes;
  // campos que o município ou o contador exigirem (FOCUS_CAMPOS_EXTRAS) têm a palavra final
  return { ...body, ...extra };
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
  if (status === 'autorizado') {
    return {
      status: 'autorizada',
      numero: String(data.numero ?? data.numero_nfse ?? ''),
      codigo_verificacao: data.codigo_verificacao ? String(data.codigo_verificacao) : undefined,
      chave_acesso: (data.chave_nfse ?? data.chave_acesso ?? data.codigo_verificacao) as string | undefined,
      url: (data.url ?? data.url_danfse) as string | undefined,
      xml: (data.caminho_xml_nota_fiscal ?? data.caminho_xml) as string | undefined,
    };
  }
  if (status === 'processando_autorizacao') return { status: 'processando', mensagem: 'A prefeitura ainda está processando a nota.' };
  if (status === 'cancelado') return { status: 'cancelada', mensagem: 'Esta nota está cancelada no emissor.' };
  return { status: 'erro', mensagem: focusErrors(data) };
}

export function registerNfse(router: Router, { config, fetch, log }: Deps) {
  const auth = () => `Basic ${Buffer.from(`${config.focus.token}:`).toString('base64')}`;
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const pollMs = Number(process.env.NFSE_POLL_MS ?? 2000);
  const pollTimes = Number(process.env.NFSE_POLL_TIMES ?? 20);

  async function focus(method: string, path: string, body?: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
    let r: Response;
    try {
      r = await fetch(`${config.focus.base}${path}`, {
        method,
        headers: { Authorization: auth(), 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw new HttpError(502, `Sem conexão com a Focus NFe (${(e as Error).message}). Nada foi alterado; pode tentar de novo.`);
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

  router.add('POST', '/api/nfse/emitir', async ({ req, res }) => {
    ready();
    const p = await readJson<EmitPayload>(req);
    if (!p.ref || !/^[\w:.-]{3,80}$/.test(p.ref)) throw new HttpError(400, 'Referência (ref) da nota inválida.');
    if (!p.valores || !(p.valores.servico > 0)) throw new HttpError(400, 'Valor do serviço inválido.');
    checkEnv(p.ambiente);
    const ref = p.ref.replace(/:/g, '-');

    // 1) já existe? (idempotência)
    const existing = await consult(ref);
    if (existing && existing.status === 'autorizada') return send(res, 200, existing);
    if (existing && existing.status === 'processando') return send(res, 200, await waitAuthorized(ref));
    if (existing && existing.status === 'cancelada') return send(res, 200, { status: 'erro', mensagem: 'Já existe uma nota cancelada com esta referência. Crie uma nova venda.' });

    // 2) emite
    const r = await focus('POST', `/v2/nfsen?ref=${encodeURIComponent(ref)}`, focusBody(p, config.focus.extra));
    log('nfse', `Emitir ${ref} → HTTP ${r.status} ${String(r.data.status ?? r.data.codigo ?? '')}`);
    if (r.status >= 400 && !r.data.status) {
      // "já existe/já processada": consulta e devolve a original
      if (/ja_?process|already|existe|duplic/i.test(String(r.data.codigo ?? '') + String(r.data.mensagem ?? ''))) {
        const again = await consult(ref);
        if (again) return send(res, 200, again.status === 'processando' ? await waitAuthorized(ref) : again);
      }
      return send(res, 200, { status: 'erro', mensagem: focusErrors(r.data) });
    }
    const first = toResult(r.data);
    send(res, 200, first.status === 'processando' ? await waitAuthorized(ref) : first);
  });

  router.add('GET', '/api/nfse/:ref', async ({ res, params }) => {
    ready();
    const r = await consult(params.ref.replace(/:/g, '-'));
    send(res, 200, r ?? { status: 'nao_encontrada', mensagem: 'O emissor não tem nota com esta referência — nada foi emitido.' });
  });

  router.add('POST', '/api/nfse/cancelar', async ({ req, res }) => {
    ready();
    const p = await readJson<{ ref?: string; ambiente?: string; justificativa?: string }>(req);
    if (!p.ref) throw new HttpError(400, 'Informe a referência da nota.');
    const just = (p.justificativa ?? '').trim();
    if (just.length < 15) throw new HttpError(400, 'A justificativa precisa ter pelo menos 15 caracteres.');
    checkEnv(p.ambiente ?? '');
    const ref = p.ref.replace(/:/g, '-');
    const r = await focus('DELETE', `/v2/nfsen/${encodeURIComponent(ref)}`, { justificativa: just });
    log('nfse', `Cancelar ${ref} → HTTP ${r.status} ${String(r.data.status ?? '')}`);
    if (String(r.data.status) === 'cancelado') return send(res, 200, { status: 'cancelada' });
    send(res, 200, { status: 'erro', mensagem: focusErrors(r.data) });
  });
}
