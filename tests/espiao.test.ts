import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exemploDeBusca, gente, lerAnuncio, doBrasil, ideiaDaArte, limparPedido, momentos, motivo, organizar, pedidoParaArte, pontuar, recomendar, resumirPedido, seuNegocio, semNumeroInventado, tempoNoAr, termosDe, type LinhaMeta } from '../src/lib/espiao.ts';

const AGORA = Date.parse('2026-12-31T12:00:00Z'), ha = (d: number) => new Date(AGORA - d * 864e5).toISOString();
const ad = (id: string, p: Partial<LinhaMeta> = {}): LinhaMeta => ({ id, page_id: `p${id}`, page_name: `Loja ${id}`, ad_creative_bodies: [`Texto do anúncio número ${id}`], ad_delivery_start_time: ha(10), eu_total_reach: 1000, publisher_platforms: ['FACEBOOK'], ...p });

test('termos: a palavra da pessoa primeiro, depois como os anúncios do ramo falam', () => {
  assert.deepEqual(termosDe('Clínica odontológica'), ['Clínica odontológica', 'dentista', 'implante dentário']);
  assert.deepEqual(termosDe('dentista'), ['dentista', 'implante dentário', 'clínica dentária']);
  assert.deepEqual(termosDe('fábrica de velas', ['velas', 'Velas', 'vela perfumada', 'x4']), ['fábrica de velas', 'velas', 'vela perfumada']);
  assert.deepEqual(termosDe('  <b>coisa rara</b> '), ['b coisa rara b']);
});
test('organizar: junta versões, soma alcance, tira lixo e repetidos, no máximo 2 por empresa, melhores primeiro', () => {
  const v = ['1', '2', '3'].map((i, n) => ad(i, { page_id: 'A', page_name: 'Clínica A', ad_creative_bodies: ['Ainda a adiar? Marque já a sua avaliação grátis'], ad_delivery_start_time: ha(90 - n * 20), eu_total_reach: 20000 * (n + 1), publisher_platforms: n ? ['INSTAGRAM'] : ['FACEBOOK', 'AUDIENCE_NETWORK'] }));
  const r = organizar([...v, v[0], ad('9'), ad('10', { ad_creative_bodies: ['{{product.brand}}'], ad_creative_link_titles: ['{{product.name}}'] }), ad('11', { page_name: undefined }), ad('12', { ad_delivery_start_time: undefined }),
    ...['a', 'b', 'c'].map((x) => ad(`s${x}`, { page_id: 'S', page_name: 'Spam', ad_creative_bodies: [`Outro texto bem diferente ${x}`] }))], AGORA);
  assert.equal(r[0].pagina, 'Clínica A'); assert.equal(r[0].versoes, 3); assert.equal(r[0].alcance, 120000); assert.equal(r[0].dias, 90); assert.equal(r[0].id, '3', 'abre o de maior alcance');
  assert.equal(r[0].sinal, 'forte'); assert.deepEqual(r[0].plataformas.sort(), ['facebook', 'instagram']);
  assert.equal(r.filter((x) => x.pagina === 'Spam').length, 2); assert.ok(!r.some((x) => ['10', '11', '12'].includes(x.id)));
  assert.equal(r[0].link, 'https://www.facebook.com/ads/library/?id=3');
  assert.deepEqual(organizar([], AGORA), []);
});
test('sinal: tempo no ar sozinho não basta para "muito certo", e novo é teste', () => {
  assert.equal(pontuar({ dias: 3, porDia: 90000, versoes: 9 }).sinal, 'novo'); assert.equal(pontuar({ dias: 40, porDia: 10, versoes: 1 }).sinal, 'novo');
  assert.equal(pontuar({ dias: 70, porDia: 10, versoes: 1 }).sinal, 'bom'); assert.equal(pontuar({ dias: 40, porDia: 10, versoes: 3 }).sinal, 'forte');
  const p = pontuar({ dias: 900, porDia: 1e7, versoes: 99 }); assert.equal(p.nota, 100);
});
test('números e frases em português', () => {
  assert.equal(gente(950), '950'); assert.equal(gente(8200), '8.200'); assert.equal(gente(120000), '120 mil'); assert.equal(gente(1_500_000), '1,5 mi'); assert.equal(gente(2_000_000), '2 mi');
  assert.equal(tempoNoAr(1), '1 dia'); assert.equal(tempoNoAr(30), '30 dias'); assert.equal(tempoNoAr(90), '3 meses'); assert.equal(tempoNoAr(400), '1 ano'); assert.equal(tempoNoAr(730), '2 anos');
  for (const a of exemploDeBusca('dentista').anuncios) assert.match(motivo(a), /^[A-ZÀ-Ý].*\.$/);
  assert.equal(exemploDeBusca('x').exemplo, true);
});
const br = (id: string, dias: number, p: Record<string, unknown> = {}, snap: Record<string, unknown> = {}) => ({ ad_archive_id: id, page_id: `p${id}`, page_name: `Clínica ${id}`, start_date: Math.round((AGORA - dias * 864e5) / 1000), publisher_platform: ['FACEBOOK', 'INSTAGRAM'], snapshot: { display_format: 'IMAGE', body: { text: `Agende a sua avaliação número ${id}` }, images: [{ resized_image_url: `https://scontent.xx.fbcdn.net/${id}.jpg` }], videos: [], cards: [], ...snap }, ...p });
test('o que a pessoa fala vira busca curta', () => {
  const r = resumirPedido;
  assert.deepEqual(r('clínica, clareamento dental, tal, enfim, etc, ou mais coisas, sei lá'), ['clareamento dental', 'dentista']);
  assert.deepEqual(r('Eu tenho uma clínica odontológica e queria ver anúncios de clareamento e implante'), ['clínica odontológica', 'clareamento dental', 'implante dentário']);
  assert.deepEqual(r('Espião, procure anúncios dos meus concorrentes', 'clínica odontológica'), ['dentista', 'clareamento dental']);
  assert.deepEqual(r('', 'x'), []); assert.deepEqual(r('Clínica odontológica'), ['dentista', 'clareamento dental', 'Clínica odontológica']);
  assert.deepEqual(r('minha pizzaria'), ['pizzaria', 'pizza']); assert.deepEqual(r('Açaí'), ['Açaí']); assert.deepEqual(r('clínica'), ['clínica']); assert.deepEqual(r('bom dia'), []); assert.deepEqual(r(''), []);
  for (const t of ['a'.repeat(900), 'e e e e ou ou', '((((', ', , ,', 'tal etc enfim']) assert.ok(r(t).length <= 3 && r(t).every((x) => x.length <= 60), t.slice(0, 20));
  assert.equal(limparPedido('<b>oi</b>\n\ntudo'), 'b oi /b tudo');
});
test('anúncio do Brasil: lê o formato do serviço e aguenta campo faltando', () => {
  const a = doBrasil(br('1', 40, {}, { display_format: 'VIDEO', images: [], videos: [{ video_preview_image_url: 'https://v.fbcdn.net/c.jpg', video_hd_url: 'https://v.fbcdn.net/v.mp4' }], title: '{{product.name}}' }), 1);
  assert.equal(a.midia, 'video'); assert.equal(a.foto, 'https://v.fbcdn.net/c.jpg'); assert.deepEqual(a.ad_creative_link_titles, []); assert.equal(a.ad_delivery_start_time, new Date(AGORA - 40 * 864e5).toISOString());
  const c = doBrasil(br('2', 3, {}, { display_format: 'CAROUSEL', body: null, images: [], cards: [{ body: 'Primeiro cartão com texto', resized_image_url: 'https://v.fbcdn.net/1.jpg', title: 'Título' }, { body: 'dois' }] }), 2);
  assert.equal(c.midia, 'carrossel'); assert.equal(c.ad_creative_bodies![0], 'Primeiro cartão com texto'); assert.equal(c.foto, 'https://v.fbcdn.net/1.jpg');
  for (const x of [null, 1, 'x', [], {}, { snapshot: null }, { snapshot: { cards: 'x', images: [null], videos: 3 } }]) assert.deepEqual(organizar([doBrasil(x, 1)], AGORA), []);
});
test('no Brasil, cresce quem está entre os mais vistos, há tempo no ar e com versões', () => {
  const l = organizar([br('1', 60), br('2', 2), ...Array.from({ length: 20 }, (_, i) => br(`x${i}`, 1)), br('9', 70, { collation_count: 4 })].map((x, i) => doBrasil(x, i + 1)), AGORA);
  assert.equal(l[0].id, '1'); assert.equal(l[0].sinal, 'forte'); assert.equal(l[0].lugar, 1); assert.equal(l[0].foto, true); assert.equal(l[0].alcance, 0); assert.match(motivo(l[0]), /entre os 5 mais vistos/);
  const nove = l.find((a) => a.id === '9')!; assert.equal(nove.versoes, 4); assert.equal(nove.sinal, 'forte'); assert.equal(l.find((a) => a.id === '2')!.sinal, 'novo'); assert.ok(!JSON.stringify(l).includes('fbcdn'), 'o endereço da foto não sai');
});
test('recomendação só com contas: diz o tipo, de onde veio e não inventa oferta', () => {
  const v = exemploDeBusca('clareamento dental'), r = recomendar(v, { nome: 'Sorria', vende: '', cidade: 'Santos', sabe: '' }, 'clareamento');
  assert.match(r.achado!.frase, /^Um vídeo curto com .*\.$/); assert.equal(r.achado!.exemplo, true); assert.equal(r.achado!.base.length, 3); assert.equal(r.ideias[0].formato, 'video'); assert.match(r.porque[0], /Dos 3 mais fortes, 2 são vídeos/);
  assert.ok(!/R\$|\d%|grátis/.test(JSON.stringify(r.ideias))); assert.equal(ideiaDaArte(r.ideias)!.formato, 'foto'); assert.equal(ideiaDaArte([]), undefined);
  for (const n of [1, 2]) assert.ok(recomendar({ ...v, anuncios: v.anuncios.slice(0, n) }, { nome: '', vende: '', cidade: '', sabe: '' }, 'x').achado!.frase.length > 10);
  assert.equal(seuNegocio('clínica odontológica'), 'a sua clínica'); assert.equal(seuNegocio('salão de beleza'), 'o seu salão'); assert.equal(seuNegocio(''), 'a sua empresa');
});
test('sem inteligência: lê o texto por regras e não inventa preço nem copia o anúncio', () => {
  const r = lerAnuncio('😱 Ainda com dor?\nAvaliação grátis só até sexta! Mais de 2.000 pacientes. Chame no WhatsApp.', { nome: 'Sorria', vende: 'limpeza e clareamento', cidade: 'Santos', sabe: '' });
  assert.equal(r.gancho, 'Ainda com dor?'); assert.match(r.oferta, /grátis/); assert.ok(r.porque.length >= 3); assert.equal(r.ideias.length, 3); assert.equal(r.ia, false);
  const t = JSON.stringify(r.ideias); assert.ok(!/R\$|\d%|grátis/.test(t)); assert.match(t, /Santos/);
  assert.equal(lerAnuncio('Bom dia a todos vocês', { nome: '', vende: '', cidade: '', sabe: '' }).porque.length, 1);
});
test('número que a empresa não disse sai da ideia', () => {
  assert.equal(semNumeroInventado('Limpeza por R$ 150. Chame agora. Só hoje 30% de desconto.', 'Limpeza: R$ 150,00'), 'Limpeza por R$ 150. Chame agora.');
  assert.equal(semNumeroInventado('Em 3 passos simples.', ''), 'Em 3 passos simples.');
});
test('vídeo: olha mais o começo, sem passar do fim', () => {
  for (const d of [0.5, 1, 4, 15, 60, 300]) { const m = momentos(d); assert.ok(m.length >= 1 && m.length <= 8, String(d)); assert.ok(m.every((x, i) => x >= 0 && x < d && (!i || x > m[i - 1])), `${d}: ${m}`); }
  assert.deepEqual(momentos(15).slice(0, 4), [0.1, 1, 2, 3]); assert.equal(momentos(15).length, 8);
});
test('pedido para a arte leva frase, cena e legenda', () => {
  const i = lerAnuncio('Compre já o seu', { nome: 'A', vende: 'bolos', cidade: '', sabe: '' }).ideias[1]; assert.match(pedidoParaArte(i), /^Crie um carrossel/);
});
test('a arte escreve a frase da ideia, não o pedido', async () => {
  const { textoPedido } = await import('../src/jesse/texto.ts'), i = { titulo: 't', formato: 'foto' as const, frase: 'Clareamento dói?', legenda: 'A gente explica. Chame no WhatsApp.', cena: 'Dentista sorrindo.' };
  assert.deepEqual(textoPedido(pedidoParaArte(i)), { frase: 'Clareamento dói?', legenda: 'A gente explica. Chame no WhatsApp.' });
  assert.deepEqual(textoPedido('Post escrito “Feliz Natal”'), { frase: 'Feliz Natal', legenda: '' }); assert.deepEqual(textoPedido('Promoção de pizza'), { frase: '', legenda: '' });
});
