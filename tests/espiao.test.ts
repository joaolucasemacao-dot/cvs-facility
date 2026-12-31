import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exemploDeBusca, gente, lerAnuncio, linkDaBiblioteca, momentos, motivo, organizar, pedidoParaArte, pontuar, semNumeroInventado, tempoNoAr, termosDe, type LinhaMeta } from '../src/lib/espiao.ts';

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
test('biblioteca do Brasil: já no ramo, só ativos e há mais de um mês', () => {
  const u = new URL(linkDaBiblioteca('Pizzaria & bar', 30, AGORA)); assert.equal(u.host, 'www.facebook.com');
  assert.equal(u.searchParams.get('country'), 'BR'); assert.equal(u.searchParams.get('q'), 'Pizzaria & bar'); assert.equal(u.searchParams.get('active_status'), 'active'); assert.equal(u.searchParams.get('start_date[max]'), '2026-12-01');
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
