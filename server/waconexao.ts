// Conexão do WhatsApp oficial feita pelo servidor: a pessoa cola o token e a chave secreta, e o resto é automático
// (confere o token, acha o número, ativa na API, liga o aviso de mensagens e examina a saúde da conta).
// Também guarda a "saúde" do dia a dia: última mensagem, respostas do mês e avisos da Meta sobre a conta.
import { randomInt } from 'node:crypto';
import type { Deps } from './app.ts';
import { cifrar, decifrar, type Chave } from './credenciais.ts';
import { HttpError, readJson, send, type Router } from './http.ts';
import { notificar } from './push.ts';
import { chamarMeta, ERROS_DA_CONTA } from './wameta.ts';

export type EstadoEtapa = 'ok' | 'erro' | 'atencao' | 'fazer';
export interface Etapa { id: string; titulo: string; estado: EstadoEtapa; texto: string }
export interface Numero { id: string; numero: string; nome: string; teste: boolean }
export interface Alerta { tipo: string; titulo: string; texto: string; em: string }
/** O que falta a pessoa informar para continuar */
export type Precisa = 'appId' | 'phoneId' | 'numero' | 'pin' | 'troca';

export const RESPOSTAS_GRATIS = 1000;
const GRUPO_WA = 'whatsapp_business_account';
const CAMPOS = 'messages,account_update,phone_number_quality_update';

interface Permissoes { app_id?: string; application?: string; is_valid?: boolean; expires_at?: number; scopes?: string[]; granular_scopes?: { scope: string; target_ids?: string[] }[] }
interface NumeroMeta { id: string; display_phone_number?: string; verified_name?: string; quality_rating?: string; code_verification_status?: string; status?: string; health_status?: Saude }
interface Saude { can_send_message?: string; entities?: { entity_type: string; id: string; can_send_message?: string; errors?: { error_code?: number; error_description?: string; possible_solution?: string }[]; additional_info?: string[] }[] }

const TOKEN_OK = /^[A-Za-z0-9_-]{40,}$/, SEGREDO_OK = /^[a-f0-9]{32}$/i;
const TOKEN_RUIM: Etapa = { id: 'token', titulo: 'Token', estado: 'erro', texto: 'Isso não parece um token da Meta. Ele é um texto comprido, só com letras e números, que começa com EAA.' };
const SEGREDO_RUIM: Etapa = { id: 'segredo', titulo: 'Chave secreta', estado: 'erro', texto: 'A chave secreta tem 32 letras e números. Toque em Mostrar na Meta e copie de novo.' };

const ehTeste = (n: string) => /^1555/.test(n.replace(/\D/g, ''));
const dataBR = (ms: number) => new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const mesDe = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export type Conexao = ReturnType<typeof registerConexao>;

export function registerConexao(router: Router, deps: Deps, salvarChaves: (pares: [Chave, string][]) => void) {
  const { config, db, fetch, log } = deps;
  db.exec('CREATE TABLE IF NOT EXISTS wa_conexao (chave TEXT PRIMARY KEY, valor TEXT NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS wa_enviadas (wamid TEXT PRIMARY KEY, conv TEXT, mes TEXT NOT NULL, status TEXT NOT NULL, cobrada INTEGER NOT NULL DEFAULT 0)');
  const segredo = config.cofre ?? config.token;
  const ler = (k: string) => (db.prepare('SELECT valor FROM wa_conexao WHERE chave = ?').get(k) as { valor: string } | undefined)?.valor ?? '';
  const por = (k: string, v: string) => {
    if (v) db.prepare('INSERT INTO wa_conexao (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor').run(k, v);
    else db.prepare('DELETE FROM wa_conexao WHERE chave = ?').run(k);
  };
  const g = config.graphBase;
  const minhaUrl = () => (config.publicUrl ? `${config.publicUrl}/webhooks/whatsapp` : '');

  // ---------- avisos da conta ----------
  function alertar(tipo: string, titulo: string, texto: string) {
    const antigo = alerta();
    const repetido = antigo?.tipo === tipo && Date.now() - Date.parse(antigo.em) < 6 * 3600_000;
    if (repetido) return;
    por('alerta', JSON.stringify({ tipo, titulo, texto, em: new Date().toISOString() } satisfies Alerta));
    log('whatsapp', `Aviso da conta (${tipo}): ${texto}`);
    void notificar(deps, `⚠️ ${titulo}`, texto, '#/integracoes');
  }
  function alerta(): Alerta | null { try { return JSON.parse(ler('alerta')) as Alerta; } catch { return null; } }
  const TITULOS: Record<string, string> = {
    token: 'O WhatsApp precisa ser reconectado', permissao: 'O WhatsApp precisa ser reconectado', registro: 'O número precisa ser ativado de novo',
    pagamento: 'Falta um cartão na conta da Meta', restricao: 'A Meta restringiu a conta do WhatsApp', bloqueios: 'O WhatsApp limitou os seus envios',
  };
  /** Um envio falhou: se o problema é da conta (e não daquela mensagem), avisa o dono. */
  function erroDeEnvio(code: number | undefined, mensagem: string) {
    const tipo = code === undefined ? undefined : ERROS_DA_CONTA[code];
    if (tipo) alertar(tipo, TITULOS[tipo] ?? 'Atenção no WhatsApp', mensagem);
  }
  /** Conta com restrição ou qualidade baixa: o Joe só responde quem chamou, sem puxar conversa. */
  const cautela = () => ['restricao', 'bloqueios'].includes(alerta()?.tipo ?? '') || ['YELLOW', 'RED'].includes(ler('qualidade'));

  // ---------- contagem do mês ----------
  const registrarEnvio = (wamid: string, conv = '') => { if (wamid) db.prepare('INSERT OR IGNORE INTO wa_enviadas (wamid, conv, mes, status) VALUES (?, ?, ?, ?)').run(wamid, conv, mesDe(), 'enviada'); };
  /** Aviso de entrega da Meta. Devolve a conversa quando a mensagem falhou (para mostrar o motivo nela). */
  function statusDeEnvio(s: { id?: string; status?: string; pricing?: { billable?: boolean }; errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[] }): { conv: string; code?: number } | null {
    if (!s.id) return null;
    const row = db.prepare('SELECT conv, status FROM wa_enviadas WHERE wamid = ?').get(s.id) as { conv: string; status: string } | undefined;
    if (!row) return null;
    if (s.status === 'delivered' || s.status === 'read') {
      db.prepare('UPDATE wa_enviadas SET status = ?, cobrada = MAX(cobrada, ?) WHERE wamid = ?').run('entregue', s.pricing?.billable ? 1 : 0, s.id);
      if (['pagamento', 'token', 'permissao', 'registro'].includes(alerta()?.tipo ?? '')) por('alerta', ''); // voltou a entregar: o problema passou
      return null;
    }
    if (s.status !== 'failed' || row.status === 'falhou') return null;
    db.prepare("UPDATE wa_enviadas SET status = 'falhou' WHERE wamid = ?").run(s.id);
    return { conv: row.conv, code: s.errors?.[0]?.code };
  }
  function doMes() {
    const r = db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(cobrada), 0) AS c FROM wa_enviadas WHERE mes = ? AND status = 'entregue'").get(mesDe()) as { n: number; c: number };
    return { entregues: Number(r.n), cobradas: Number(r.c), gratis: RESPOSTAS_GRATIS };
  }

  /** Avisos da Meta sobre a própria conta (campos account_update e phone_number_quality_update do webhook). */
  function avisoDaMeta(field: string, v: Record<string, unknown>) {
    const evento = String(v.event ?? '');
    if (field === 'phone_number_quality_update') { log('whatsapp', `A Meta mudou o limite do número: ${evento}.`); return; }
    if (evento === 'ACCOUNT_VIOLATION') return alertar('restricao', 'A Meta apontou uma regra quebrada', `Motivo informado: ${String((v.violation_info as { violation_type?: string })?.violation_type ?? 'não informado')}. Veja como resolver em business.facebook.com/business-support-home.`);
    if (evento === 'ACCOUNT_RESTRICTION') return alertar('restricao', TITULOS.restricao, 'A Meta limitou os envios por um tempo. Veja o motivo e peça revisão em business.facebook.com/business-support-home.');
    if (evento === 'DISABLED_UPDATE') {
      if ((v.ban_info as { waba_ban_state?: string })?.waba_ban_state === 'REINSTATE') { por('alerta', ''); void notificar(deps, '✅ WhatsApp liberado', 'A Meta liberou a sua conta de novo.', '#/integracoes'); return; }
      return alertar('restricao', TITULOS.restricao, 'A Meta avisou que esta conta foi ou será desativada. Peça revisão agora em business.facebook.com/business-support-home.');
    }
    if (evento === 'ACCOUNT_OFFBOARDED') return alertar('registro', TITULOS.registro, 'O número foi ativado em outro aparelho. Toque em Conectar de novo para o Joe voltar a atender.');
    if (evento === 'ACCOUNT_RECONNECTED' && alerta()?.tipo === 'registro') por('alerta', '');
  }

  // ---------- leitura da conta ----------
  const permissoes = (token: string, quem: string) => chamarMeta<{ data?: Permissoes }>(fetch, `${g}/debug_token?input_token=${encodeURIComponent(token)}`, quem);
  const numero = async (token: string, id: string) => {
    const r = await chamarMeta<NumeroMeta>(fetch, `${g}/${id}?fields=id,display_phone_number,verified_name,quality_rating,code_verification_status,status`, token);
    if (r.ok) por('qualidade', r.data.quality_rating ?? '');
    return r;
  };

  function etapaSaude(h: Saude | undefined): Etapa {
    const base = { id: 'saude', titulo: 'Saúde da conta' };
    if (!h?.can_send_message) return { ...base, estado: 'ok', texto: 'A Meta não apontou nenhum problema.' };
    if (h.can_send_message === 'AVAILABLE') return { ...base, estado: 'ok', texto: 'A Meta liberou a conta para enviar mensagens.' };
    const NOMES: Record<string, string> = { PHONE_NUMBER: 'número', WABA: 'conta do WhatsApp', BUSINESS: 'empresa', APP: 'app' };
    const ruins = (h.entities ?? []).filter((e) => e.can_send_message && e.can_send_message !== 'AVAILABLE');
    const motivos = ruins.map((e) => {
      const er = e.errors?.[0];
      const detalhe = er ? [er.error_description, er.possible_solution].filter(Boolean).join(' ') : (e.additional_info ?? []).join(' ');
      return `${NOMES[e.entity_type] ?? e.entity_type}${detalhe ? ` — a Meta diz: "${detalhe}"` : ''}`;
    });
    return h.can_send_message === 'BLOCKED'
      ? { ...base, estado: 'erro', texto: `A Meta ainda não deixa enviar. Onde resolver: ${motivos.join('; ') || 'veja o Gerenciador do WhatsApp'}.` }
      : { ...base, estado: 'atencao', texto: `Funciona, mas com um limite: ${motivos.join('; ') || 'veja o Gerenciador do WhatsApp'}.` };
  }

  function etapaTeste(): Etapa {
    const em = ler('recebida');
    return em
      ? { id: 'teste', titulo: 'Primeira mensagem', estado: 'ok', texto: `Chegando normalmente. A última foi em ${dataBR(Date.parse(em))}.` }
      : { id: 'teste', titulo: 'Primeira mensagem', estado: 'fazer', texto: 'De outro celular, mande um "oi" para o número. Quando chegar aqui, está tudo certo.' };
  }

  function etapaToken(p: Permissoes, bloquearCurto: boolean): Etapa {
    const base = { id: 'token', titulo: 'Token' };
    if (!p.is_valid) return { ...base, estado: 'erro', texto: 'Este token não vale mais ou foi copiado pela metade. Gere outro e cole inteiro.' };
    const tem = new Set([...(p.scopes ?? []), ...(p.granular_scopes ?? []).map((x) => x.scope)]);
    const faltam = ['whatsapp_business_messaging', 'whatsapp_business_management'].filter((x) => !tem.has(x));
    if (faltam.length) return { ...base, estado: 'erro', texto: `Faltou marcar ${faltam.length === 1 ? 'a permissão' : 'as permissões'} ${faltam.join(' e ')} na hora de gerar o token. Gere outro marcando ${faltam.length === 1 ? 'ela' : 'as duas'}.` };
    const fim = (p.expires_at ?? 0) * 1000;
    por('expira', fim ? String(fim) : '');
    if (fim && fim - Date.now() < 48 * 3600_000) return { ...base, estado: bloquearCurto ? 'erro' : 'atencao', texto: 'Este é o token temporário: ele para de funcionar em poucas horas. Gere o permanente em Usuários do sistema, com validade "Nunca".' };
    if (fim) return { ...base, estado: 'atencao', texto: `Funciona, mas vence em ${dataBR(fim)}. Para não parar, gere um com validade "Nunca". O app avisa você antes.` };
    return { ...base, estado: 'ok', texto: 'Válido, permanente e com as permissões certas.' };
  }

  // ---------- aviso de mensagens (webhook) ----------
  async function ligarAviso(token: string, appSecret: string, appId: string, waba: string, trocar: boolean): Promise<{ etapa: Etapa; troca?: boolean }> {
    const base = { id: 'aviso', titulo: 'Aviso de mensagens' };
    const url = minhaUrl();
    if (!/^https:\/\//.test(url)) return { etapa: { ...base, estado: 'erro', texto: 'O servidor ainda não tem um endereço público (https). Fale com quem te vendeu o sistema.' } };
    const doApp = `${appId}|${appSecret}`;
    const verify = config.whatsapp.verifyToken;
    const [subs, contas] = await Promise.all([
      chamarMeta<{ data?: { object: string; callback_url?: string; active?: boolean; fields?: { name: string }[] }[] }>(fetch, `${g}/${appId}/subscriptions`, doApp),
      chamarMeta<{ data?: { override_callback_uri?: string; whatsapp_business_api_data?: { id?: string } }[] }>(fetch, `${g}/${waba}/subscribed_apps`, token),
    ]);
    const atual = subs.ok ? subs.data.data?.find((x) => x.object === GRUPO_WA) : undefined;
    const minha = contas.ok ? contas.data.data?.find((x) => x.whatsapp_business_api_data?.id === appId) : undefined;
    const servidor = new URL(url).origin;
    // para onde as mensagens deste número vão hoje: se for outro sistema, só troca com a permissão da pessoa
    const destino = minha ? (minha.override_callback_uri || atual?.callback_url || '') : '';
    let outro = '';
    try { if (destino && new URL(destino).origin !== servidor) outro = new URL(destino).host; } catch { /* endereço estranho: trata como livre */ }
    if (outro && !trocar) return { troca: true, etapa: { ...base, estado: 'atencao', texto: `Hoje as mensagens deste número vão para outro sistema (${outro}). Se continuar, elas passam a vir para o Joe e o outro sistema para de receber.` } };

    // 1) o app da Meta precisa ter um endereço e assinar o campo "messages"
    const campos = new Set((atual?.fields ?? []).map((f) => f.name));
    const doOutro = !!atual?.callback_url && !atual.callback_url.startsWith(servidor);
    if (!atual?.active || !campos.has('messages') || atual.callback_url === url) {
      if (doOutro && atual?.active && !trocar) return { troca: true, etapa: { ...base, estado: 'atencao', texto: `Este app da Meta já é usado por outro sistema (${new URL(atual!.callback_url!).host}). O mais seguro é criar um app novo só para o Joe.` } };
      const r = await chamarMeta(fetch, `${g}/${appId}/subscriptions`, doApp, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ object: GRUPO_WA, callback_url: url, verify_token: verify, fields: [...new Set([...CAMPOS.split(','), ...campos])].join(',') }).toString(),
      });
      if (!r.ok) return { etapa: { ...base, estado: 'erro', texto: `A Meta não aceitou o endereço do servidor: ${r.mensagem}` } };
    }
    // 2) a conta do WhatsApp manda as mensagens deste app para o endereço deste espaço
    const r2 = await chamarMeta(fetch, `${g}/${waba}/subscribed_apps`, token, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ override_callback_uri: url, verify_token: verify }),
    });
    if (!r2.ok) return { etapa: { ...base, estado: 'erro', texto: `Não consegui ligar o aviso de mensagens: ${r2.mensagem}` } };
    return { etapa: { ...base, estado: 'ok', texto: 'Ligado. Toda mensagem que chegar vem direto para o Joe.' } };
  }

  // ---------- rascunho: o que já foi colado fica guardado (cifrado) mesmo se o celular fechar o app no meio ----------
  const rascunho = (k: 'token' | 'segredo') => { const v = ler(`rascunho_${k}`); return v ? decifrar(segredo, v) ?? '' : ''; };
  async function guardarRascunho(b: { token?: string; appSecret?: string }): Promise<{ etapa: Etapa }> {
    const token = String(b.token ?? '').replace(/\s+/g, ''), chaveApp = String(b.appSecret ?? '').replace(/\s+/g, '');
    if (chaveApp) {
      if (!SEGREDO_OK.test(chaveApp)) return { etapa: SEGREDO_RUIM };
      por('rascunho_segredo', cifrar(segredo, chaveApp));
      return { etapa: { id: 'segredo', titulo: 'Chave secreta', estado: 'ok', texto: 'Guardada.' } };
    }
    if (!TOKEN_OK.test(token)) return { etapa: TOKEN_RUIM };
    const r = await permissoes(token, token);
    let etapa: Etapa = { id: 'token', titulo: 'Token', estado: 'ok', texto: 'Guardado. Vou conferir junto com a chave secreta.' };
    if (r.ok && r.data.data) etapa = etapaToken(r.data.data, true);
    else if (!r.ok && r.erro.code === 190) etapa = etapaToken({ is_valid: false }, true);
    if (etapa.estado !== 'erro') por('rascunho_token', cifrar(segredo, token));
    return { etapa };
  }

  // ---------- conectar ----------
  async function conectar(b: { token?: string; appSecret?: string; appId?: string; phoneId?: string; pin?: string; trocar?: boolean }) {
    const limpo = (v: unknown) => String(v ?? '').replace(/\s+/g, '');
    const token = limpo(b.token) || rascunho('token') || config.whatsapp.token;
    const appSecret = limpo(b.appSecret) || rascunho('segredo') || config.whatsapp.appSecret;
    const etapas: Etapa[] = [];
    const fim = (extra: { precisa?: Precisa; numeros?: Numero[]; [k: string]: unknown } = {}) => ({ ok: !extra.precisa && !etapas.some((e) => e.estado === 'erro'), etapas, ...extra });
    if (!token) throw new HttpError(400, 'Cole o token do WhatsApp.');
    if (!appSecret) throw new HttpError(400, 'Cole a chave secreta do app.');
    if (!TOKEN_OK.test(token)) { etapas.push(TOKEN_RUIM); return fim(); }
    if (!SEGREDO_OK.test(appSecret)) { etapas.push(SEGREDO_RUIM); return fim(); }

    // 1) token
    let appId = limpo(b.appId);
    let p: Permissoes | undefined;
    if (!appId) {
      const r = await permissoes(token, token);
      if (r.ok) p = r.data.data;
      else if (r.status === 0) { etapas.push({ id: 'token', titulo: 'Token', estado: 'erro', texto: r.mensagem }); return fim(); }
      else if (r.erro.code === 190) { etapas.push(etapaToken({ is_valid: false }, true)); return fim(); }
      appId = p?.app_id ?? '';
      if (!appId) return fim({ precisa: 'appId' });
    }
    if (!/^\d{5,25}$/.test(appId)) { etapas.push({ id: 'segredo', titulo: 'ID do app', estado: 'erro', texto: 'O ID do app tem só números. Ele fica no alto da página do app na Meta.' }); return fim({ precisa: 'appId' }); }

    // 2) chave secreta: só abre se for do mesmo app do token
    const c = await permissoes(token, `${appId}|${appSecret}`);
    if (!c.ok) {
      if (p) etapas.push(etapaToken(p, true));
      etapas.push({ id: 'segredo', titulo: 'Chave secreta', estado: 'erro', texto: c.status === 0 ? c.mensagem : `A chave secreta não é do mesmo app do token${p?.application ? ` ("${p.application}")` : ''}. Abra esse app na Meta › Configurações › Básico e copie de novo.` });
      return fim();
    }
    p = c.data.data ?? p ?? {};
    if (p.app_id && p.app_id !== appId) { etapas.push({ id: 'token', titulo: 'Token', estado: 'erro', texto: `O token é de outro app${p.application ? ` ("${p.application}")` : ''}. O token e a chave secreta precisam ser do mesmo app.` }); return fim(); }
    etapas.push(etapaToken(p, true));
    if (etapas[0].estado === 'erro') return fim();
    etapas.push({ id: 'segredo', titulo: 'Chave secreta', estado: 'ok', texto: 'Confere com o app do token.' });

    // 3) número
    const pedido = limpo(b.phoneId);
    if (pedido && !/^\d{5,25}$/.test(pedido)) { etapas.push({ id: 'numero', titulo: 'Número', estado: 'erro', texto: 'O ID do número tem só números (não é o telefone).' }); return fim({ precisa: 'phoneId' }); }
    const contas = [...new Set((p.granular_scopes ?? []).filter((x) => x.scope.startsWith('whatsapp_business')).flatMap((x) => x.target_ids ?? []))];
    const achados: (Numero & { waba: string })[] = [];
    for (const waba of contas.slice(0, 10)) {
      const r = await chamarMeta<{ data?: NumeroMeta[] }>(fetch, `${g}/${waba}/phone_numbers`, token);
      if (r.ok) for (const n of r.data.data ?? []) achados.push({ id: n.id, numero: n.display_phone_number ?? n.id, nome: n.verified_name ?? '', teste: ehTeste(n.display_phone_number ?? ''), waba });
    }
    const reais = achados.filter((n) => !n.teste);
    const anterior = achados.find((n) => n.id === config.whatsapp.phoneId);
    let phoneId = pedido || (anterior ? anterior.id : reais.length === 1 ? reais[0].id : achados.length === 1 ? achados[0].id : '');
    if (!phoneId && achados.length > 1) return fim({ precisa: 'numero', numeros: achados.map(({ waba: _w, ...n }) => n) });
    if (!phoneId && contas.length) { etapas.push({ id: 'numero', titulo: 'Número', estado: 'erro', texto: 'Esta conta da Meta ainda não tem nenhum número de WhatsApp. Adicione o número lá e tente de novo.' }); return fim(); }
    if (!phoneId) return fim({ precisa: 'phoneId' });
    const n = await numero(token, phoneId);
    if (!n.ok) { etapas.push({ id: 'numero', titulo: 'Número', estado: 'erro', texto: n.status === 0 ? n.mensagem : 'O token não enxerga este número. Na Meta, dê acesso total da conta do WhatsApp ao usuário do sistema e gere o token de novo.' }); return fim({ precisa: 'phoneId' }); }
    phoneId = n.data.id || phoneId;
    const tel = n.data.display_phone_number ?? '';
    const teste = ehTeste(tel);
    let waba = achados.find((x) => x.id === phoneId)?.waba ?? '';
    if (!waba) {
      const h = await chamarMeta<NumeroMeta>(fetch, `${g}/${phoneId}?fields=health_status`, token);
      waba = (h.ok ? h.data.health_status?.entities?.find((e) => e.entity_type === 'WABA')?.id : '') ?? '';
    }
    if (!waba) { etapas.push({ id: 'numero', titulo: 'Número', estado: 'erro', texto: 'Não achei a conta do WhatsApp dona deste número. Na Meta, dê acesso total dessa conta ao usuário do sistema e gere o token de novo.' }); return fim(); }

    // 4) ativação na API: só pode ser feita por aqui (a Meta não tem botão para isso)
    let pinNovo = '';
    if (n.data.status === 'BANNED') { etapas.push({ id: 'numero', titulo: 'Número', estado: 'erro', texto: `A Meta baniu o número ${tel}. Peça revisão em business.facebook.com/business-support-home ou use outro número.` }); return fim(); }
    if (n.data.status === 'PENDING' || n.data.status === 'DISCONNECTED') {
      if (n.data.code_verification_status === 'NOT_VERIFIED' && !teste) { etapas.push({ id: 'numero', titulo: 'Número', estado: 'erro', texto: `Falta confirmar o número ${tel} com o código de SMS. Na Meta: Gerenciador do WhatsApp › Telefones › Verificar.` }); return fim(); }
      const guardado = ler('pin') ? decifrar(segredo, ler('pin')) : null;
      const pin = limpo(b.pin) || guardado || String(randomInt(100_000, 1_000_000));
      if (!/^\d{6}$/.test(pin)) { etapas.push({ id: 'numero', titulo: 'Número', estado: 'erro', texto: 'O PIN tem 6 números.' }); return fim({ precisa: 'pin' }); }
      const r = await chamarMeta(fetch, `${g}/${phoneId}/register`, token, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', pin }) });
      if (!r.ok) {
        const pedePin = r.erro.code === 133005;
        etapas.push({ id: 'numero', titulo: 'Número', estado: pedePin ? 'atencao' : 'erro', texto: pedePin ? 'Este número já tem um PIN de 6 números (confirmação em duas etapas). Digite o PIN que você criou no WhatsApp.' : r.mensagem });
        return fim(pedePin ? { precisa: 'pin' } : {});
      }
      if (!limpo(b.pin) && !guardado) pinNovo = pin;
      por('pin', cifrar(segredo, pin));
      log('whatsapp', 'Número ativado na API do WhatsApp.');
    }
    etapas.push(teste
      ? { id: 'numero', titulo: 'Número', estado: 'atencao', texto: `${tel} é o número de teste da Meta: serve para experimentar, mas não para os seus clientes.` }
      : { id: 'numero', titulo: 'Número', estado: 'ok', texto: `${tel}${n.data.verified_name ? ` · ${n.data.verified_name}` : ''} ativado.` });

    // 5) guarda as chaves (criptografadas) e liga o aviso de mensagens
    if (config.whatsapp.phoneId !== phoneId) por('recebida', '');
    salvarChaves([['WHATSAPP_TOKEN', token], ['WHATSAPP_APP_SECRET', appSecret], ['WHATSAPP_PHONE_NUMBER_ID', phoneId]]);
    por('rascunho_token', ''); por('rascunho_segredo', '');
    por('app', appId); por('waba', waba); por('numero', tel); por('nome', n.data.verified_name ?? '');
    const av = await ligarAviso(token, appSecret, appId, waba, !!b.trocar);
    etapas.push(av.etapa);
    const dados = { numero: tel, nome: n.data.verified_name ?? '', ...(pinNovo ? { pin: pinNovo } : {}) };
    if (av.troca) return fim({ precisa: 'troca', ...dados });
    if (av.etapa.estado === 'erro') return fim(dados);

    // 6) exame de saúde e o que só a pessoa pode fazer
    const h = await chamarMeta<NumeroMeta>(fetch, `${g}/${phoneId}?fields=health_status`, token);
    if (h.ok) etapas.push(etapaSaude(h.data.health_status));
    etapas.push(etapaTeste());
    if (['token', 'permissao', 'registro', 'segredo'].includes(alerta()?.tipo ?? '')) por('alerta', '');
    log('whatsapp', 'WhatsApp conectado pelo app.');
    return fim(dados);
  }

  /** Exame completo da conexão (só leitura: não muda nada na conta). */
  async function diagnostico() {
    const { token, phoneId, appSecret } = config.whatsapp;
    if (!token || !phoneId) return { ligado: false, etapas: [] as Etapa[] };
    const etapas: Etapa[] = [];
    const appId = ler('app'), waba = ler('waba');
    const [p, n, h, s] = await Promise.all([
      permissoes(token, appId && appSecret ? `${appId}|${appSecret}` : token),
      numero(token, phoneId),
      chamarMeta<NumeroMeta>(fetch, `${g}/${phoneId}?fields=health_status`, token),
      waba ? chamarMeta<{ data?: { override_callback_uri?: string; whatsapp_business_api_data?: { id?: string } }[] }>(fetch, `${g}/${waba}/subscribed_apps`, token) : null,
    ]);
    if (p.ok && p.data.data) etapas.push(etapaToken(p.data.data, false));
    else if (!p.ok && p.erro.code === 190) etapas.push(etapaToken({ is_valid: false }, false));
    if (n.ok) {
      const tel = n.data.display_phone_number ?? '';
      const cor = n.data.quality_rating;
      const ativo = !n.data.status || n.data.status === 'CONNECTED';
      etapas.push({ id: 'numero', titulo: 'Número', estado: ativo ? 'ok' : 'erro', texto: ativo ? `${tel}${n.data.verified_name ? ` · ${n.data.verified_name}` : ''} ativo.` : `${tel} não está ativo na Meta (${n.data.status}). Toque em Conectar de novo.` });
      etapas.push({ id: 'qualidade', titulo: 'Reputação do número', estado: cor === 'RED' ? 'erro' : cor === 'YELLOW' ? 'atencao' : 'ok', texto: cor === 'RED' ? 'Baixa: muita gente bloqueou ou denunciou. O Joe parou de puxar conversa e só responde quem chama.' : cor === 'YELLOW' ? 'Média: algumas pessoas bloquearam. O Joe parou de puxar conversa e só responde quem chama.' : cor === 'GREEN' ? 'Alta: os clientes estão gostando.' : 'Ainda sem nota (número novo).' });
    } else etapas.push({ id: 'numero', titulo: 'Número', estado: 'erro', texto: n.mensagem });
    if (h.ok) etapas.push(etapaSaude(h.data.health_status));
    if (s) {
      const minha = s.ok ? s.data.data?.find((x) => x.whatsapp_business_api_data?.id === appId) : undefined;
      const certo = !!minha && (!minha.override_callback_uri || minha.override_callback_uri === minhaUrl());
      if (s.ok) etapas.push({ id: 'aviso', titulo: 'Aviso de mensagens', estado: certo ? 'ok' : 'erro', texto: certo ? 'Ligado: as mensagens chegam para o Joe.' : 'Desligado: as mensagens não estão chegando aqui. Toque em Conectar de novo.' });
    }
    etapas.push(etapaTeste());
    return { ligado: true, etapas };
  }

  /** Resumo rápido, sem chamar a Meta (a tela consulta de poucos em poucos segundos enquanto espera o "oi"). */
  const situacao = () => ({
    ligado: !!(config.whatsapp.token && config.whatsapp.phoneId), completo: !!(config.whatsapp.token && config.whatsapp.phoneId && config.whatsapp.appSecret),
    numero: ler('numero'), nome: ler('nome'), recebidaEm: ler('recebida') || null, respondidaEm: ler('respondida') || null, mes: doMes(), alerta: alerta(),
    rascunho: { token: !!ler('rascunho_token'), segredo: !!ler('rascunho_segredo') },
  });

  router.add('POST', '/api/whatsapp/conectar', async ({ req, res }) => send(res, 200, await conectar(await readJson(req, 32 * 1024))));
  router.add('POST', '/api/whatsapp/rascunho', async ({ req, res }) => send(res, 200, await guardarRascunho(await readJson(req, 32 * 1024))));
  router.add('GET', '/api/whatsapp/diagnostico', async ({ res }) => send(res, 200, { ...await diagnostico(), situacao: situacao() }));
  router.add('GET', '/api/whatsapp/situacao', ({ res }) => send(res, 200, situacao()));
  router.add('POST', '/api/whatsapp/alerta/ok', ({ res }) => { por('alerta', ''); send(res, 200, { ok: true }); });

  return {
    /** Chegou aviso assinado com outra chave: a chave secreta guardada está errada (ou não é do mesmo app). */
    chaveErrada: () => alertar('segredo', 'A chave secreta não confere', 'As mensagens estão chegando, mas a chave secreta guardada é de outro app da Meta. Conecte de novo com a chave certa.'),
    alertar, erroDeEnvio, cautela, registrarEnvio, statusDeEnvio, avisoDaMeta, situacao,
    /** a conta do WhatsApp (WABA), onde ficam os modelos */
    conta: () => ler('waba'),
    recebeu: () => por('recebida', new Date().toISOString()),
    respondeu: () => por('respondida', new Date().toISOString()),
    /** Uma vez por dia: avisa se o token está para vencer. */
    vigiar(agora = Date.now()) {
      const fim = Number(ler('expira') || 0);
      if (fim && config.whatsapp.token && fim - agora < 7 * 86_400_000 && alerta()?.tipo !== 'token') alertar('token', 'O token do WhatsApp vai vencer', `Ele para de funcionar em ${dataBR(fim)}. Gere um novo com validade "Nunca" e conecte de novo.`);
      db.prepare('DELETE FROM wa_enviadas WHERE mes < ?').run(mesDe(new Date(agora - 100 * 86_400_000)));
    },
  };
}
