// Achar clientes no Google Maps, pela API oficial (Places API New, places:searchText). Sem a chave, usa o mapa aberto (OpenStreetMap).
// Regra do Google: nome, telefone e endereço não podem ser guardados. Aqui eles só passam: guardamos só o código do lugar que já foi chamado.
// Nada é enviado sozinho: a primeira mensagem para quem não conhece a empresa sai do WhatsApp da pessoa, uma por vez.
import type { Deps } from './app.ts';
import { entenderCidade, nomeCidade } from './cidades.ts';
import type { Chave } from './credenciais.ts';
import { view } from './docops.ts';
import { HttpError, readJson, send, type Router } from './http.ts';
import { rede } from './prospeccao.ts';
import { readState } from './state.ts';
import { ordenar, zapDe, type BuscaMapa, type Lugar } from '../src/lib/mapa.ts';
import { alvoDe } from '../src/lib/prospeccao.ts';

const POR_DIA = 40;
const CAMPOS = ['id', 'displayName', 'shortFormattedAddress', 'formattedAddress', 'nationalPhoneNumber', 'internationalPhoneNumber', 'websiteUri', 'rating', 'userRatingCount', 'googleMapsUri', 'businessStatus', 'primaryTypeDisplayName'].map((c) => `places.${c}`).join(',') + ',nextPageToken';
interface PlaceG { id: string; displayName?: { text?: string }; shortFormattedAddress?: string; formattedAddress?: string; nationalPhoneNumber?: string; internationalPhoneNumber?: string; websiteUri?: string; rating?: number; userRatingCount?: number; googleMapsUri?: string; businessStatus?: string; primaryTypeDisplayName?: { text?: string } }

export function registerMapa(router: Router, deps: Deps, salvar: (p: [Chave, string][]) => void) {
  const { db, config, fetch, log } = deps;
  db.exec('CREATE TABLE IF NOT EXISTS mapa_chamados (id TEXT PRIMARY KEY, em TEXT NOT NULL); CREATE TABLE IF NOT EXISTS mapa_uso (dia TEXT PRIMARY KEY, n INTEGER NOT NULL)');
  const limpo = (v: unknown, n = 60) => String(v ?? '').replace(/[\p{Cc}<>"{}[\]\\]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const chamado = (id: string) => !!db.prepare('SELECT 1 FROM mapa_chamados WHERE id = ?').get(id);

  async function pedir<T>(chave: string, caminho: string, campos: string, corpo?: unknown): Promise<T> {
    let r: Response;
    try {
      r = await fetch(`https://places.googleapis.com/v1/${caminho}`, { method: corpo ? 'POST' : 'GET', signal: AbortSignal.timeout(20_000),
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': chave, 'X-Goog-FieldMask': campos }, ...(corpo ? { body: JSON.stringify(corpo) } : {}) });
    } catch { throw new HttpError(502, 'O Google Maps não respondeu agora. Tente de novo em instantes.'); }
    const d = await r.json().catch(() => ({})) as T & { error?: { status?: string; message?: string } };
    if (!r.ok) {
      const m = d.error?.message ?? '', dono = !config.cliente;
      log('mapa', `Google Maps: ${r.status} ${d.error?.status ?? ''} ${m.slice(0, 160)}`);
      if (/api key not valid|expired/i.test(m)) throw new HttpError(503, dono ? 'O Google não reconheceu esta chave. Copie de novo.' : 'A ligação com o Google Maps parou. Avise quem te vendeu o sistema.');
      if (r.status === 429) throw new HttpError(429, 'O Google pediu uma pausa. Tente de novo em alguns minutos.');
      if (/billing/i.test(m)) throw new HttpError(503, dono ? 'Falta ativar o faturamento no projeto do Google Cloud.' : 'A busca no Google Maps ainda não foi liberada.');
      if (r.status === 403) throw new HttpError(503, dono ? 'Falta ativar a "Places API (New)" no projeto do Google, ou a chave está travada para outro serviço.' : 'A busca no Google Maps ainda não foi liberada.');
      throw new HttpError(502, 'O Google Maps não aceitou esta busca. Mude as palavras e tente de novo.');
    }
    return d;
  }
  async function noGoogle(chave: string, texto: string, pagina?: string): Promise<{ lugares: Lugar[]; proxima?: string }> {
    const d = await pedir<{ places?: PlaceG[]; nextPageToken?: string }>(chave, 'places:searchText', CAMPOS, { textQuery: texto, languageCode: 'pt-BR', regionCode: 'BR', pageSize: 20, includePureServiceAreaBusinesses: true, ...(pagina ? { pageToken: pagina } : {}) });
    return { proxima: d.nextPageToken, lugares: (d.places ?? []).filter((p) => p.displayName?.text && !/CLOSED/.test(p.businessStatus ?? '')).map((p) => { const tel = p.nationalPhoneNumber || p.internationalPhoneNumber || ''; return {
      id: p.id, nome: p.displayName!.text!.slice(0, 90), endereco: p.shortFormattedAddress || p.formattedAddress || '', telefone: tel, zap: zapDe(tel), site: p.websiteUri ?? '', nota: p.rating ?? 0, avaliacoes: p.userRatingCount ?? 0, mapa: p.googleMapsUri ?? '', tipo: p.primaryTypeDisplayName?.text ?? '' }; }) };
  }
  /** mapa aberto: menos empresas e menos telefones, mas funciona sem chave nenhuma */
  async function noAberto(quem: string, c: { lat: number; lon: number; pop: number }): Promise<Lugar[]> {
    const alvo = alvoDe(quem), termo = quem.replace(/[^\p{L}\d ]/gu, '').trim().split(/\s+/).filter((x) => x.length > 3).slice(0, 3).join('|');
    const filtros = alvo ? alvo.osm : termo ? [`["name"~"${termo}",i]`] : []; if (!filtros.length) return [];
    const m = c.pop > 1_000_000 ? 0.15 : c.pop > 200_000 ? 0.1 : 0.07, caixa = `(${[c.lat - m, c.lon - m, c.lat + m, c.lon + m].map((x) => x.toFixed(4)).join(',')})`;
    const q = `[out:json][timeout:25];(${filtros.map((f) => `nwr${f}["name"][~"^(contact:)?(phone|mobile|whatsapp)$"~"."]${caixa};`).join('')});out tags center 60;`;
    for (const u of rede.mapas) try {
      const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'Mozilla/5.0 (compatible; BuscaDeContatos/1.0)' }, body: new URLSearchParams({ data: q }).toString(), signal: AbortSignal.timeout(28_000) });
      if (!r.ok) continue;
      const j = await r.json() as { elements?: { type: string; id: number; tags?: Record<string, string> }[] };
      return (j.elements ?? []).map((e) => { const t = e.tags ?? {}, tel = (t['contact:whatsapp'] || t.whatsapp || t['contact:mobile'] || t.mobile || t.phone || t['contact:phone'] || '').split(';')[0].trim(); return {
        id: `osm:${e.type}/${e.id}`, nome: (t.name ?? '').slice(0, 90), endereco: [t['addr:street'], t['addr:housenumber'], t['addr:suburb']].filter(Boolean).join(', '), telefone: tel, zap: !!(t.whatsapp || t['contact:whatsapp']) || zapDe(tel), site: /^https?:/.test(t.website ?? '') ? t.website : '', nota: 0, avaliacoes: 0, mapa: `https://www.openstreetmap.org/${e.type}/${e.id}`, tipo: alvo?.nome ?? '' }; });
    } catch (e) { log('mapa', `Mapa aberto: ${(e as Error).message}`); }
    throw new HttpError(502, 'O mapa está cheio agora. Tente de novo em um minuto.');
  }

  router.add('GET', '/api/mapa', ({ res }) => send(res, 200, { ligado: !!config.mapa?.key, chamados: (db.prepare('SELECT COUNT(*) n FROM mapa_chamados').get() as { n: number }).n }));
  router.add('POST', '/api/mapa/buscar', async ({ req, res }) => {
    const b = await readJson<{ quem?: string; cidade?: string; proxima?: string }>(req), quem = limpo(b.quem), onde = limpo(b.cidade);
    if (quem.length < 3 || onde.length < 2) throw new HttpError(400, 'Diga quem você quer achar e em qual cidade.');
    const e = entenderCidade(onde, view(readState(db).data ?? {}).company?.uf ?? ''), c = e.lista[0];
    const dia = new Date().toISOString().slice(0, 10), usou = (db.prepare('SELECT n FROM mapa_uso WHERE dia = ?').get(dia) as { n: number } | undefined)?.n ?? 0;
    if (usou >= POR_DIA) throw new HttpError(429, 'Por hoje já são muitas buscas. Amanhã tem mais.');
    const cidade = c ? nomeCidade(c) : onde, g = !!config.mapa?.key;
    if (!g && !c) throw new HttpError(422, `Não achei a cidade "${onde}". Confira o nome, ex.: Santos, SP.`);
    db.prepare('INSERT INTO mapa_uso (dia, n) VALUES (?, 1) ON CONFLICT(dia) DO UPDATE SET n = n + 1').run(dia);
    const r = g ? await noGoogle(config.mapa!.key, `${quem} em ${cidade}`, b.proxima ? String(b.proxima).slice(0, 3000) : undefined) : { lugares: await noAberto(quem, c!) };
    log('mapa', `Busca no ${g ? 'Google Maps' : 'mapa aberto'}: ${r.lugares.length} lugares.`);
    send(res, 200, { quem, cidade, fonte: g ? 'google' : 'aberto', ...r, lugares: ordenar(r.lugares.map((l) => ({ ...l, chamado: chamado(l.id) }))) } satisfies BuscaMapa);
  });
  // Avaliações: acha a própria empresa e traz as últimas avaliações. O Google entrega no máximo 5, e elas só passam: guardamos só o código do lugar.
  const contarUso = () => { const dia = new Date().toISOString().slice(0, 10), usou = (db.prepare('SELECT n FROM mapa_uso WHERE dia = ?').get(dia) as { n: number } | undefined)?.n ?? 0; if (usou >= POR_DIA) throw new HttpError(429, 'Por hoje já são muitas buscas. Amanhã tem mais.'); db.prepare('INSERT INTO mapa_uso (dia, n) VALUES (?, 1) ON CONFLICT(dia) DO UPDATE SET n = n + 1').run(dia); };
  const chaveG = () => { if (!config.mapa?.key) throw new HttpError(503, 'A busca no Google ainda não foi ligada.'); return config.mapa.key; };
  router.add('GET', '/api/avaliacoes', ({ res }) => send(res, 200, { ligado: !!config.mapa?.key }));
  router.add('POST', '/api/avaliacoes/empresa', async ({ req, res }) => {
    const b = await readJson<{ nome?: string; cidade?: string }>(req), nome = limpo(b.nome, 80), k = chaveG();
    if (nome.length < 2) throw new HttpError(400, 'Escreva o nome da empresa.');
    contarUso(); const r = await noGoogle(k, [nome, limpo(b.cidade)].filter(Boolean).join(', '));
    send(res, 200, { lugares: r.lugares.slice(0, 4).map((l) => ({ id: l.id, nome: l.nome, endereco: l.endereco, nota: l.nota, avaliacoes: l.avaliacoes })) });
  });
  router.add('GET', '/api/avaliacoes/ultimas/:id', async ({ res, params }) => {
    if (!/^[\w-]{10,300}$/.test(params.id)) throw new HttpError(400, 'Lugar inválido.');
    const k = chaveG(); contarUso();
    const d = await pedir<{ rating?: number; userRatingCount?: number; reviews?: { rating?: number; text?: { text?: string }; originalText?: { text?: string }; relativePublishTimeDescription?: string; googleMapsUri?: string; authorAttribution?: { displayName?: string } }[] }>(k, `places/${params.id}?languageCode=pt-BR&regionCode=BR`, 'rating,userRatingCount,reviews');
    send(res, 200, { nota: d.rating ?? 0, total: d.userRatingCount ?? 0, ultimas: (d.reviews ?? []).slice(0, 5).map((x) => ({ nome: (x.authorAttribution?.displayName ?? '').slice(0, 60), nota: Math.round(x.rating ?? 0), texto: (x.originalText?.text || x.text?.text || '').slice(0, 1500), quando: x.relativePublishTimeDescription ?? '', link: /^https:\/\/(www\.|maps\.)?google\.com\//.test(x.googleMapsUri ?? '') ? x.googleMapsUri : '' })) });
  });
  router.add('POST', '/api/mapa/chamado', async ({ req, res }) => {
    const b = await readJson<{ id?: string; desfazer?: boolean }>(req), id = String(b.id ?? '');
    if (!/^[\w:/-]{3,300}$/.test(id)) throw new HttpError(400, 'Lugar inválido.');
    if (b.desfazer) db.prepare('DELETE FROM mapa_chamados WHERE id = ?').run(id); else db.prepare('INSERT OR IGNORE INTO mapa_chamados (id, em) VALUES (?, ?)').run(id, new Date().toISOString());
    send(res, 200, { ok: true });
  });
  if (config.cliente) return;
  router.add('POST', '/api/mapa/ligar', async ({ req, res, user }) => {
    if (user && user.papel !== 'dono') throw new HttpError(403, 'Só quem é dono do painel liga o Google Maps.');
    const k = String((await readJson<{ chave?: string }>(req)).chave ?? '').trim();
    if (!k) { salvar([['GOOGLE_MAPS_KEY', '']]); return send(res, 200, { ligado: false }); }
    if (!/^[\w.-]{30,120}$/.test(k)) throw new HttpError(400, 'Copie de novo: a chave do Google costuma começar com AIza e não tem espaços.');
    const r = await noGoogle(k, 'padaria em São Paulo, SP'); // busca de verdade: só guarda se funcionar
    salvar([['GOOGLE_MAPS_KEY', k]]); log('mapa', 'Google Maps ligado.');
    send(res, 200, { ligado: true, achou: r.lugares.length, ...(config.demo ? { guardar: k } : {}) });
  });
}
