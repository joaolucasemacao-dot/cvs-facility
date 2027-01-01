// Anúncio "Clique para o WhatsApp" pela API oficial da Meta. Regras de dinheiro:
//  - o valor total vai como lifetime_budget com data de fim: a Meta não gasta acima disso;
//  - tudo nasce PAUSADO e só é ligado no fim, depois que a pessoa confirmou o total na tela;
//  - se uma etapa falha, a campanha é apagada (nada fica pela metade).
import { randomBytes } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { acharCidade, erroDaVerba, erroMeta, lerCidade, RAIO_PADRAO, tetoCentavos, type CidadeMeta } from '../src/lib/anuncios.ts';
import type { Deps } from './app.ts';
import { cofreDe } from './cofre.ts';
import { HttpError, readJson, send, type Router } from './http.ts';

interface Conta { token: string; conta?: string; contaNome?: string; moeda?: string; pagina?: string; paginaNome?: string }
export interface Linha { id: string; cliente: string; nome: string; campanha: string; total: number; dias: number; cidade: string; fim: string; estado: 'pausado' | 'ativo'; criado_em: string; gasto: number; conversas: number; lido: number }
interface Pedido { cliente?: string; nome?: string; cidade?: string; uf?: string; raio?: number; porDia?: number; dias?: number; confirmo?: number; titulo?: string; texto?: string; mensagem?: string; imagens?: string[]; ligar?: boolean; /** vídeo que o cliente mandou e a revenda aprovou */ video?: string }
/** de onde vem a Página quando a revenda anuncia por um cliente */
type PorCliente = (id: string) => { nome: string; pagina: string; ativo: boolean; /** o arquivo do vídeo aprovado */ video?: (id: string) => string } | null;

export function registerAnuncios(router: Router, deps: Deps, porCliente?: PorCliente) {
  const { db, config, fetch, log } = deps;
  db.exec("CREATE TABLE IF NOT EXISTS anuncios (id TEXT PRIMARY KEY, cliente TEXT NOT NULL DEFAULT '', nome TEXT NOT NULL, campanha TEXT NOT NULL, total INTEGER NOT NULL, dias INTEGER NOT NULL, cidade TEXT NOT NULL, fim TEXT NOT NULL, estado TEXT NOT NULL, criado_em TEXT NOT NULL, gasto REAL NOT NULL DEFAULT 0, conversas INTEGER NOT NULL DEFAULT 0, lido INTEGER NOT NULL DEFAULT 0)");
  const cofre = cofreDe<Conta>(deps, 'anuncios');
  // anúncios: a Meta aposenta as versões em cerca de um ano, então usam a deles, separada do WhatsApp (ADS_GRAPH_VERSION)
  const base = config.graphBase.replace(/^(https:\/\/graph\.facebook\.com)\/v[\d.]+$/, `$1/${/^v\d+\.\d+$/.test(process.env.ADS_GRAPH_VERSION ?? '') ? process.env.ADS_GRAPH_VERSION : 'v27.0'}`);

  async function meta<T = Record<string, unknown>>(metodo: 'GET' | 'POST' | 'DELETE', caminho: string, token: string, corpo?: Record<string, unknown>): Promise<T> {
    let r: Response;
    try {
      r = await fetch(`${base}${caminho}${caminho.includes('?') ? '&' : '?'}locale=pt_BR`, { method: metodo, headers: { Authorization: `Bearer ${token}`, ...(corpo ? { 'Content-Type': 'application/json' } : {}) }, ...(corpo ? { body: JSON.stringify(corpo) } : {}), signal: AbortSignal.timeout(40_000) });
    } catch { throw new HttpError(502, 'A Meta não respondeu agora. Tente de novo em instantes.'); }
    const d = await r.json().catch(() => ({})) as { error?: Parameters<typeof erroMeta>[0] };
    if (!r.ok || d.error) {
      log('anuncios', `A Meta recusou ${metodo} ${caminho.split('?')[0]}: ${d.error?.code ?? r.status}${d.error?.error_subcode ? `/${d.error.error_subcode}` : ''} ${(d.error?.message ?? '').slice(0, 200)}`);
      throw new HttpError(502, erroMeta(d.error));
    }
    return d as T;
  }
  /** manda o vídeo para a conta de anúncios e espera a Meta preparar (o arquivo vai direto do disco, sem encher a memória) */
  async function subirVideo(conta: string, token: string, arquivo: string, nome: string): Promise<string> {
    const f = new FormData(); f.set('name', nome); f.set('source', await openAsBlob(arquivo, { type: 'video/mp4' }), 'video.mp4');
    let id = '';
    try {
      const r = await fetch(`${base.replace('https://graph.facebook.com', 'https://graph-video.facebook.com')}/${conta}/advideos`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: f, signal: AbortSignal.timeout(300_000) }), d = await r.json().catch(() => ({})) as { id?: string; error?: Parameters<typeof erroMeta>[0] };
      if (!r.ok || d.error || !/^\d+$/.test(String(d.id ?? ''))) { log('anuncios', `A Meta recusou o vídeo: ${d.error?.code ?? r.status}`); throw new HttpError(502, erroMeta(d.error)); }
      id = String(d.id);
    } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(502, 'A Meta não recebeu o vídeo agora. Tente de novo em instantes.'); }
    for (let i = 0; i < 60; i++) {
      const st = (await meta<{ status?: { video_status?: string } }>('GET', `/${id}?fields=status`, token)).status?.video_status;
      if (st === 'ready') return id; if (st === 'error') throw new HttpError(400, 'A Meta não conseguiu abrir este vídeo. Mande em MP4.');
      await new Promise((ok) => setTimeout(ok, process.env.NODE_ENV === 'test' ? 5 : 5000));
    }
    throw new HttpError(504, 'A Meta ainda está preparando o vídeo. Tente de novo em alguns minutos.');
  }
  const pronta = (): Conta & { conta: string } => { const c = cofre.ler(); if (!c?.token || !c.conta) throw new HttpError(503, 'Ligue a conta de anúncios primeiro.'); return c as Conta & { conta: string }; };
  const ver = (l: Linha) => ({ id: l.id, cliente: l.cliente, nome: l.nome, total: l.total / 100, dias: l.dias, cidade: l.cidade, fim: l.fim, estado: l.fim < new Date().toISOString() ? 'acabou' : l.estado, gasto: l.gasto, conversas: l.conversas });
  const linhas = () => db.prepare('SELECT * FROM anuncios ORDER BY criado_em DESC LIMIT 200').all() as unknown as Linha[];

  const situacao = () => { const c = cofre.ler(); return { ligado: !!(c?.token && c.conta), conta: c?.contaNome ?? '', moeda: c?.moeda ?? '', pagina: c?.paginaNome ?? '', lista: linhas().map(ver) }; };
  router.add('GET', '/api/anuncios', async ({ res }) => {
    const c = cofre.ler();
    // atualiza gasto e conversas do que está valendo, no máximo a cada 10 minutos
    if (c?.token) for (const l of linhas().filter((x) => Date.now() - x.lido > 600_000 && Date.parse(x.fim) > Date.now() - 3 * 864e5).slice(0, 8)) {
      try {
        const r = await meta<{ data?: { spend?: string; actions?: { action_type: string; value: string }[] }[] }>('GET', `/${l.campanha}/insights?fields=spend,actions&date_preset=maximum`, c.token);
        const d = r.data?.[0], conv = d?.actions?.find((a) => a.action_type === 'onsite_conversion.messaging_conversation_started_7d');
        db.prepare('UPDATE anuncios SET gasto = ?, conversas = ?, lido = ? WHERE id = ?').run(Number(d?.spend ?? 0), Number(conv?.value ?? 0), Date.now(), l.id);
      } catch { db.prepare('UPDATE anuncios SET lido = ? WHERE id = ?').run(Date.now(), l.id); }
    }
    send(res, 200, situacao());
  });

  /** servidor novo ou zerado: traz de volta os anúncios feitos por aqui, para continuar dando para pausar */
  async function recuperar(conta: string, token: string) {
    try {
      const l = (await meta<{ data?: { id: string; name?: string; status?: string; created_time?: string; adsets?: { data?: { lifetime_budget?: string; end_time?: string }[] } }[] }>('GET', `/${conta}/campaigns?fields=id,name,status,created_time,adsets{lifetime_budget,end_time}&limit=100`, token)).data ?? [];
      const tem = new Set(linhas().map((x) => x.campanha));
      for (const c of l) {
        const m = c.name?.match(/^CVS · (.+) · \d{4}-\d\d-\d\d$/), a = c.adsets?.data?.[0];
        if (!m || !a?.end_time || tem.has(c.id) || !/^\d+$/.test(c.id)) continue;
        const criado = c.created_time ? new Date(c.created_time).toISOString() : new Date().toISOString(), fim = new Date(a.end_time).toISOString();
        db.prepare("INSERT INTO anuncios (id, cliente, nome, campanha, total, dias, cidade, fim, estado, criado_em) VALUES (?, '', ?, ?, ?, ?, '', ?, ?, ?)").run(`an_${randomBytes(6).toString('hex')}`, m[1], c.id, Number(a.lifetime_budget ?? 0), Math.max(1, Math.round((Date.parse(fim) - Date.parse(criado)) / 864e5)), fim, c.status === 'ACTIVE' ? 'ativo' : 'pausado', criado);
      }
    } catch { /* só um extra: a conta fica ligada mesmo assim */ }
  }
  // passo 1: cola a chave → devolve as contas e páginas para escolher (ninguém precisa procurar número)
  router.add('POST', '/api/anuncios/ligar', async ({ req, res }) => {
    const b = await readJson<{ token?: string; conta?: string; pagina?: string }>(req);
    if (b.token === '') { cofre.guardar(null); return send(res, 200, { ...situacao(), contas: [], paginas: [] }); }
    const token = b.token?.trim() || cofre.ler()?.token || '';
    if (!/^[\w|.-]{30,1000}$/.test(token)) throw new HttpError(400, 'Copie de novo: a chave da Meta é comprida e não tem espaços.');
    const contas = (await meta<{ data?: { id: string; name?: string; account_status?: number; currency?: string }[] }>('GET', '/me/adaccounts?fields=id,name,account_status,currency&limit=100', token)).data ?? [];
    const paginas = (await meta<{ data?: { id: string; name?: string }[] }>('GET', '/me/accounts?fields=id,name&limit=100', token)).data ?? [];
    if (!contas.length) throw new HttpError(400, 'Esta chave não tem nenhuma conta de anúncios. No Gerenciador de Negócios, dê acesso à conta para o usuário da chave.');
    const conta = contas.find((c) => c.id === b.conta) ?? (contas.length === 1 ? contas[0] : undefined), pagina = paginas.find((p) => p.id === b.pagina) ?? (paginas.length === 1 ? paginas[0] : undefined);
    if (conta && conta.account_status !== undefined && conta.account_status !== 1) throw new HttpError(400, 'Esta conta de anúncios está parada na Meta. Abra o Gerenciador de Anúncios e resolva o aviso.');
    if (conta?.currency && conta.currency !== 'BRL') throw new HttpError(400, `Esta conta cobra em ${conta.currency}. Use uma conta em reais.`);
    cofre.guardar({ token, conta: conta?.id, contaNome: conta?.name, moeda: conta?.currency, pagina: pagina?.id, paginaNome: pagina?.name });
    if (conta) await recuperar(conta.id, token);
    send(res, 200, { ...situacao(), contas: contas.map((c) => ({ id: c.id, nome: c.name ?? c.id })), paginas: paginas.map((p) => ({ id: p.id, nome: p.name ?? p.id })) });
  });
  router.add('GET', '/api/anuncios/paginas', async ({ res }) => send(res, 200, { paginas: ((await meta<{ data?: { id: string; name?: string }[] }>('GET', '/me/accounts?fields=id,name&limit=100', pronta().token)).data ?? []).map((p) => ({ id: p.id, nome: p.name ?? p.id })) }));

  async function criar(b: Pedido): Promise<Linha> {
    const c = pronta();
    const dono = b.cliente ? porCliente?.(b.cliente) : null;
    if (b.cliente && !dono) throw new HttpError(404, 'Cliente não encontrado.');
    if (dono && !dono.ativo) throw new HttpError(400, 'Este cliente está suspenso.');
    const pagina = dono ? dono.pagina : c.pagina;
    if (!pagina) throw new HttpError(400, dono ? 'Escolha a Página do Facebook deste cliente.' : 'Escolha a sua Página do Facebook.');
    const verba = { porDia: Number(b.porDia), dias: Number(b.dias) }, erro = erroDaVerba(verba);
    if (erro) throw new HttpError(400, erro);
    const total = tetoCentavos(verba);
    // a tela mostra o total e manda de volta: se não bater, ninguém viu o valor certo
    if (Number(b.confirmo) !== total) throw new HttpError(400, 'Confirme o valor total antes de anunciar.');
    const texto = String(b.texto ?? '').trim().slice(0, 900), titulo = String(b.titulo ?? '').trim().slice(0, 60), nome = String(dono?.nome ?? b.nome ?? 'Anúncio').trim().slice(0, 60) || 'Anúncio';
    if (!texto || !titulo) throw new HttpError(400, 'Faltou o texto do anúncio.');
    const imgs = (Array.isArray(b.imagens) ? b.imagens : []).slice(0, 5).map((x) => Buffer.from(String(x).replace(/^data:image\/\w+;base64,/, ''), 'base64'));
    if (!imgs.length || imgs.some((i) => i.length < 1000 || i[0] !== 0xff || i[1] !== 0xd8)) throw new HttpError(400, 'Faltou a imagem do anúncio.');
    const { cidade, uf } = lerCidade(String(b.cidade ?? ''), String(b.uf ?? ''));
    if (!cidade) throw new HttpError(400, 'Diga em qual cidade anunciar.');
    const achadas = (await meta<{ data?: CidadeMeta[] }>('GET', `/search?type=adgeolocation&location_types=${encodeURIComponent('["city"]')}&country_code=BR&limit=50&q=${encodeURIComponent(cidade)}`, c.token)).data ?? [];
    const lugar = acharCidade(achadas, cidade, uf);
    if (!lugar) throw new HttpError(400, uf ? `A Meta não achou ${cidade}, ${uf}. Tente a cidade grande mais perto.` : `Escreva a cidade com o estado. Ex.: ${cidade}, SP.`);
    const arquivo = b.video ? dono?.video?.(String(b.video)) : undefined; if (b.video && !arquivo) throw new HttpError(404, 'Não achei este vídeo.');
    const raio = Math.min(80, Math.max(17, Math.round(Number(b.raio) || RAIO_PADRAO)));
    const hashes: string[] = [];
    for (const i of imgs) {
      const r = await meta<{ images?: Record<string, { hash?: string }> }>('POST', `/${c.conta}/adimages`, c.token, { bytes: i.toString('base64') });
      const h = Object.values(r.images ?? {})[0]?.hash;
      if (!h) throw new HttpError(502, 'A Meta não recebeu a imagem. Tente de novo.');
      hashes.push(h);
    }
    const rotulo = `CVS · ${nome} · ${new Date().toISOString().slice(0, 10)}`, fim = new Date(Date.now() + verba.dias * 864e5).toISOString();
    const video = arquivo ? await subirVideo(c.conta, c.token, arquivo, rotulo) : '';
    const campanha = String((await meta<{ id?: string }>('POST', `/${c.conta}/campaigns`, c.token, { name: rotulo, objective: 'OUTCOME_ENGAGEMENT', special_ad_categories: [], is_adset_budget_sharing_enabled: false, status: 'PAUSED' })).id ?? '');
    if (!/^\d+$/.test(campanha)) throw new HttpError(502, 'A Meta não criou a campanha.');
    try {
      const conjunto = (await meta<{ id: string }>('POST', `/${c.conta}/adsets`, c.token, {
        campaign_id: campanha, name: rotulo, billing_event: 'IMPRESSIONS', optimization_goal: 'CONVERSATIONS', bid_strategy: 'LOWEST_COST_WITHOUT_CAP', destination_type: 'WHATSAPP',
        promoted_object: { page_id: pagina }, lifetime_budget: total, end_time: fim,
        targeting: { geo_locations: { cities: [{ key: lugar.key, radius: raio, distance_unit: 'kilometer' }] }, targeting_automation: { advantage_audience: 0 } }, status: 'ACTIVE',
      })).id;
      const link = 'https://api.whatsapp.com/send', cta = { type: 'WHATSAPP_MESSAGE', value: { app_destination: 'WHATSAPP' } };
      const ola = String(b.mensagem || 'Oi! Vi o anúncio e quero saber mais.').slice(0, 200);
      const bemVindo = { type: 'VISUAL_EDITOR', version: 2, landing_screen_type: 'welcome_message', media_type: 'text', text_format: { customer_action_type: 'autofill_message', message: { autofill_message: { content: ola }, text: `Olá! Como podemos ajudar?` } } };
      const peca = (await meta<{ id: string }>('POST', `/${c.conta}/adcreatives`, c.token, {
        name: rotulo,
        object_story_spec: video ? { page_id: pagina, video_data: { video_id: video, image_hash: hashes[0], title: titulo, message: texto, call_to_action: { type: 'WHATSAPP_MESSAGE', value: { app_destination: 'WHATSAPP', link } }, page_welcome_message: bemVindo } } : { page_id: pagina, link_data: {
          message: texto, link, call_to_action: cta,
          page_welcome_message: bemVindo,
          ...(hashes.length > 1 ? { child_attachments: hashes.map((h) => ({ link, image_hash: h, name: titulo, call_to_action: cta })), multi_share_optimized: false, multi_share_end_card: false } : { name: titulo, image_hash: hashes[0] }),
        } },
      })).id;
      await meta('POST', `/${c.conta}/ads`, c.token, { name: rotulo, adset_id: conjunto, creative: { creative_id: peca }, status: 'ACTIVE' });
    } catch (e) {
      try { await meta('DELETE', `/${campanha}`, c.token); } catch { log('anuncios', `Não consegui apagar a campanha ${campanha}; ela ficou PAUSADA e não gasta.`); }
      throw e;
    }
    const id = `an_${randomBytes(6).toString('hex')}`;
    db.prepare("INSERT INTO anuncios (id, cliente, nome, campanha, total, dias, cidade, fim, estado, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pausado', ?)").run(id, b.cliente ?? '', nome, campanha, total, verba.dias, `${cidade}${uf ? `, ${uf}` : ''}`, fim, new Date().toISOString());
    log('anuncios', `Anúncio criado (pausado) para ${nome}: até R$ ${(total / 100).toFixed(2)} em ${verba.dias} dias, ${cidade}.`);
    return linhas().find((l) => l.id === id)!;
  }
  async function mudar(id: string, estado: 'ativo' | 'pausado') {
    const l = linhas().find((x) => x.id === id);
    if (!l) throw new HttpError(404, 'Anúncio não encontrado.');
    await meta('POST', `/${l.campanha}`, pronta().token, { status: estado === 'ativo' ? 'ACTIVE' : 'PAUSED' });
    db.prepare('UPDATE anuncios SET estado = ? WHERE id = ?').run(estado, id);
    log('anuncios', `Anúncio de ${l.nome}: ${estado}.`);
    return linhas().find((x) => x.id === id)!;
  }

  router.add('POST', '/api/anuncios', async ({ req, res }) => {
    const b = await readJson<Pedido>(req, 12 * 1024 * 1024);
    let l = await criar(b);
    if (b.ligar) l = await mudar(l.id, 'ativo');
    send(res, 200, ver(l));
  });
  router.add('POST', '/api/anuncios/pausar-todos', async ({ res }) => {
    const falhou: string[] = [];
    for (const l of linhas().filter((x) => x.estado === 'ativo' && x.fim > new Date().toISOString())) try { await mudar(l.id, 'pausado'); } catch { falhou.push(l.nome); }
    send(res, 200, { ...situacao(), falhou });
  });
  router.add('POST', '/api/anuncios/:id/ligar', async ({ res, params }) => send(res, 200, ver(await mudar(params.id, 'ativo'))));
  router.add('POST', '/api/anuncios/:id/pausar', async ({ res, params }) => send(res, 200, ver(await mudar(params.id, 'pausado'))));
}
