// Emissor de mentira, mas exigente: recebe o mesmo JSON da Focus NFe e aplica as regras oficiais do Sistema Nacional NFS-e
// (leiaute 1.02 e Anexo I, dezembro de 2026). Serve para provar que a nota do Hamilton passa onde a de verdade passaria.
import type { Call } from './helpers.ts';
import { json } from './helpers.ts';
import { classificacoes, servicoPorCodigo } from '../../src/lib/servicosNota.ts';
import { isValidCNPJ, isValidCPF } from '../../src/lib/validators.ts';

type J = Record<string, unknown>;
export interface Cidade { ativa?: boolean; im?: 'exige' | 'proibe' | 'tanto faz'; aliquota?: number; semReforma?: boolean; exigeReforma?: boolean; cepsRuins?: string[] }
export interface OpcoesEmissor { base: string; token?: string; cidade?: Cidade; demora?: number; porMinuto?: number; cai?: (n: number) => boolean; agora?: () => number; /** regra só descoberta depois de processar (assíncrona), como no emissor de verdade */ naHora?: boolean }

const S = (v: unknown) => (v === undefined || v === null ? '' : String(v));
const dec = (v: unknown, ini: number) => new RegExp(`^(0|0\\.\\d{2}|[1-9]\\d{0,${ini - 1}}(\\.\\d{2})?)$`).test(S(v));

/** campos que a nota precisa ter, pelo esquema (XSD) */
export function esquema(b: J): string[] {
  const e: string[] = [], exige = (k: string, re: RegExp) => { if (!re.test(S(b[k]))) e.push(`${k} inválido ou ausente (${S(b[k]) || 'vazio'})`); };
  exige('data_emissao', /^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d-0[2345]:00$/); exige('data_competencia', /^20\d\d-\d\d-\d\d$/); exige('codigo_municipio_emissora', /^\d{7}$/);
  exige('finalidade_emissao', /^0$/); exige('indicador_destinatario', /^[01]$/); exige('cnpj_prestador', /^\d{14}$/); exige('codigo_opcao_simples_nacional', /^[123]$/); exige('regime_especial_tributacao', /^[0-69]$/);
  exige('codigo_municipio_prestacao', /^\d{7}$/); exige('codigo_tributacao_nacional_iss', /^\d{6}$/); exige('descricao_servico', /^[\s\S]{1,2000}$/); exige('valor_servico', /^\d{1,15}(\.\d{1,2})?$/); exige('tributacao_iss', /^[1-4]$/); exige('tipo_retencao_iss', /^[123]$/);
  if (b.codigo_nbs !== undefined) exige('codigo_nbs', /^\d{9}$/); if (b.inscricao_municipal_prestador !== undefined) exige('inscricao_municipal_prestador', /^.{1,15}$/); if (b.email_tomador !== undefined) exige('email_tomador', /^.{1,80}$/);
  const fim = ['logradouro_tomador', 'numero_tomador', 'bairro_tomador', 'cep_tomador', 'codigo_municipio_tomador'], tem = fim.filter((k) => S(b[k]));
  if (tem.length && tem.length < fim.length) e.push(`endereço do tomador incompleto: falta ${fim.filter((k) => !S(b[k])).join(', ')}`);
  if (tem.length && !/^\d{8}$/.test(S(b.cep_tomador))) e.push('cep_tomador inválido');
  if ((tem.length || S(b.razao_social_tomador)) && !S(b.cpf_tomador) && !S(b.cnpj_tomador)) e.push('tomador sem CPF, CNPJ ou NIF');
  const tot = [S(b.indicador_total_tributacao) !== '', S(b.percentual_total_tributos_simples_nacional) !== '', S(b.percentual_total_tributos_federais) !== '' || S(b.valor_total_tributos_federais) !== ''].filter(Boolean).length;
  if (tot !== 1) e.push('totTrib: informe exatamente uma forma do total de tributos');
  if (b.percentual_aliquota_relativa_municipio !== undefined && !dec(b.percentual_aliquota_relativa_municipio, 1)) e.push('percentual_aliquota_relativa_municipio fora do formato');
  if (b.percentual_total_tributos_simples_nacional !== undefined && !dec(b.percentual_total_tributos_simples_nacional, 2)) e.push('percentual_total_tributos_simples_nacional fora do formato');
  const r = ['ibs_cbs_situacao_tributaria', 'ibs_cbs_classificacao_tributaria', 'codigo_indicador_operacao'].filter((k) => S(b[k])); if (r.length && r.length < 3) e.push('grupo IBSCBS incompleto');
  return e;
}

/** regras de negócio: o número é o da tabela oficial */
export function regras(b: J, c: Cidade, agora: number): string[] {
  const e: string[] = [], op = Number(b.codigo_opcao_simples_nacional), reg = S(b.regime_tributario_simples_nacional), ret = Number(b.tipo_retencao_iss) !== 1, al = S(b.percentual_aliquota_relativa_municipio), ativa = c.ativa !== false;
  const cpf = S(b.cpf_tomador), cnpj = S(b.cnpj_tomador), x = (n: string, m: string) => e.push(`${n}|${m}`);
  if (Date.parse(S(b.data_emissao)) > agora) x('E0008', 'A data e hora de emissão da DPS deve ser anterior ou igual à data do seu processamento.');
  if (S(b.data_competencia) > S(b.data_emissao).slice(0, 10)) x('E0015', 'A data de competência não pode ser posterior à data de emissão.');
  if (!isValidCNPJ(S(b.cnpj_prestador))) x('E0100', 'CNPJ do prestador inválido.');
  if (c.im === 'exige' && !S(b.inscricao_municipal_prestador)) x('E0116', 'A IM deve ser informada para o emitente prestador.');
  if (c.im === 'proibe' && S(b.inscricao_municipal_prestador)) x('E0120', 'IM do prestador não deve ser informado, pois não existem informações complementares registradas no CNC NFS-e.');
  if (op !== 3 && reg) x('E0162', 'Não é permitido ao não optante e ao MEI preencherem o regime de apuração.'); if (op === 3 && !/^[123]$/.test(reg)) x('E0166', 'É obrigatório o regime de apuração dos tributos do SN.');
  if (op === 3 && reg === '1' && Number(b.regime_especial_tributacao) !== 0) x('E0175', 'Regime especial deve ser Nenhum.');
  if (cnpj && cnpj === S(b.cnpj_prestador)) x('E0202', 'O prestador não pode ser igual ao tomador.'); if (ret && !cpf && !cnpj) x('E0204', 'Tomador não informado com retenção.');
  if (cpf && !isValidCPF(cpf)) x('E0206', 'CPF do tomador informado na DPS é inválido.'); if (cnpj && !isValidCNPJ(cnpj)) x('E0188', 'CNPJ do tomador informado na DPS é inválido.');
  if (cnpj && !S(b.cep_tomador)) x('E0235', 'O endereço nacional do tomador deve ser informado quando o tomador for identificado pelo CNPJ.');
  if (c.cepsRuins?.includes(S(b.cep_tomador))) x('E0240', 'O CEP informado não existe ou não pertence ao município do tomador.');
  if (!servicoPorCodigo(S(b.codigo_tributacao_nacional_iss))) x('E0310', 'O código de tributação nacional informado não existe.');
  const nbs = S(b.codigo_nbs), cls = classificacoes(S(b.codigo_tributacao_nacional_iss)); if (nbs && !cls.some((k) => k.nbs === nbs)) x('E0316', 'Código da lista NBS inexistente.');
  const reforma = S(b.ibs_cbs_classificacao_tributaria); if (reforma) { if (!nbs) x('E0322', 'NBS obrigatória com IBS/CBS.'); if (c.semReforma || S(b.data_competencia) < '2026-01-01') x('E0850', 'Grupo IBSCBS não permitido.'); if (!cls.some((k) => k.classe === reforma && k.indicador === S(b.codigo_indicador_operacao))) x('E0900', 'cClassTrib ou cIndOp não corresponde ao serviço.'); if (S(b.ibs_cbs_situacao_tributaria) !== reforma.slice(0, 3)) x('E0901', 'CST não corresponde ao cClassTrib.'); }
  else if (c.exigeReforma) x('E0902', 'Grupo IBSCBS obrigatório.');
  if (op === 3 && Number(b.valor_deducoes) > 0) x('E0442', 'Dedução não permitida para ME/EPP no Simples.');
  if (al) { if (Number(al) > 5) x('E0595', 'Alíquota acima de 5%.'); if (op === 3 && reg === '1' && !ret) x(ativa ? 'E0625' : 'E0631', 'Não é permitido informar alíquota sem retenção para ME/EPP.'); if (op === 1 && ativa) x('E0617', 'Não é permitido informar alíquota: o município está ativo.'); if (op === 2) x('E0623', 'MEI não informa alíquota.'); }
  else if (op === 1 && !ativa) x('E0619', 'É obrigatório informar a alíquota: o município não está ativo.');
  const ind = S(b.indicador_total_tributacao) !== '', sn = S(b.percentual_total_tributos_simples_nacional) !== '';
  if (op === 2 && sn) x('E0710', 'MEI não informa pTotTribSN.'); if (op === 3 && ind) x('E0712', 'ME/EPP não informa indTotTrib.'); if (op === 1 && (ind || sn)) x('E0713', 'Não optante informa o grupo vTotTrib ou pTotTrib.');
  return e;
}

export function emissorFalso(o: OpcoesEmissor) {
  const notas = new Map<string, { corpo: J; status: string; numero?: string; erros?: { codigo: string; mensagem: string }[]; consultas: number; cancelada?: boolean }>();
  const estat = { posts: 0, gets: 0, pedidos: 0, barrados: 0, autorizadas: 0, duplicadas: 0 };
  let n = 100, janela = Date.now(), nJanela = 0;
  const ver = (ref: string) => { const x = notas.get(ref)!; return { ref, status: x.status, ...(x.numero ? { numero: x.numero, codigo_verificacao: x.numero.padStart(50, '3'), url: `https://portal.teste/${x.numero}`, url_danfse: `https://portal.teste/${x.numero}.pdf`, caminho_xml_nota_fiscal: `/arquivos/${x.numero}.xml` } : {}), ...(x.erros ? { erros: x.erros } : {}) }; };
  const tratar = (c: Call): Response | undefined => {
    if (!c.url.startsWith(o.base)) return undefined;
    estat.pedidos++; const u = new URL(c.url), m = u.pathname.match(/^\/v2\/nfsen(?:\/([^/]+))?$/); if (!m) return json({ codigo: 'nao_encontrado' }, 404);
    if (o.cai?.(estat.pedidos)) throw new Error('conexão caiu');
    if (o.token && c.headers.authorization !== `Basic ${Buffer.from(`${o.token}:`).toString('base64')}`) return json({ codigo: 'nao_autorizado', mensagem: 'Token inválido' }, 401);
    if (o.porMinuto) { if (Date.now() - janela > 300) { janela = Date.now(); nJanela = 0; } if (++nJanela > o.porMinuto) { estat.barrados++; return new Response('{"codigo":"limite"}', { status: 429, headers: { 'retry-after': '60' } }); } }
    if (c.method === 'GET') {
      estat.gets++; const x = notas.get(decodeURIComponent(m[1] ?? '')); if (!x) return json({ codigo: 'nao_encontrado', mensagem: 'Nota fiscal não encontrada' }, 404);
      if (x.status === 'processando_autorizacao' && ++x.consultas >= (o.demora ?? 1)) decidir(x);
      return json(ver(decodeURIComponent(m[1]!)));
    }
    if (c.method === 'DELETE') { const x = notas.get(decodeURIComponent(m[1] ?? '')); if (!x || x.status !== 'autorizado') return json({ codigo: 'nao_encontrado', mensagem: 'Nota não pode ser cancelada' }, 404); if (S((JSON.parse(c.body) as J).justificativa).length < 15) return json({ codigo: 'erro_validacao', mensagem: 'Justificativa curta' }, 422); x.status = 'cancelado'; return json(ver(decodeURIComponent(m[1]!))); }
    estat.posts++; const ref = u.searchParams.get('ref') ?? '', b = JSON.parse(c.body) as J, ja = notas.get(ref);
    if (!/^[\w-]{1,80}$/.test(ref)) return json({ codigo: 'referencia_invalida', mensagem: 'ref inválida' }, 400);
    if (ja && ja.status !== 'erro_autorizacao' && ja.status !== 'negado') { estat.duplicadas++; return json({ codigo: 'ja_processado', mensagem: 'Nota já processada' }, 422); }
    const e = esquema(b); if (e.length) return json({ codigo: 'erro_validacao', mensagem: 'Erro na validação do Schema XML', erros: e.map((x) => ({ mensagem: x })) }, 422);
    const x = { corpo: b, status: 'processando_autorizacao', consultas: 0 }; notas.set(ref, x); if (o.naHora) decidir(x);
    return json(ver(ref), 202);
  };
  const decidir = (x: { corpo: J; status: string; numero?: string; erros?: { codigo: string; mensagem: string }[] }) => {
    const r = regras(x.corpo, o.cidade ?? {}, (o.agora ?? Date.now)());
    if (r.length) { x.status = 'erro_autorizacao'; x.erros = r.map((k) => ({ codigo: k.split('|')[0], mensagem: k.split('|')[1] })); }
    else { x.status = 'autorizado'; x.numero = String(++n); x.erros = undefined; estat.autorizadas++; }
  };
  return { tratar, notas, estat };
}
