// Caça-gastos: lê o extrato (já separado em linhas) e aponta o que dá para cortar ou negociar.
// Só afirma o que está no extrato: tarifa, assinatura que se repete, cobrança em dobro e conta que subiu.
import { round2 } from './util.ts';

export interface LinhaGasto { date: string; description: string; amount: number }
export type TipoAchado = 'tarifa' | 'assinatura' | 'dobro' | 'subiu';
export interface Achado { id: string; tipo: TipoAchado; titulo: string; porque: string; fazer: string; valor: number; mensal: boolean; vezes: number; /** pedido pronto para mandar a quem cobra */ mensagem?: string; /** já tinha sido cortado e cobrou de novo */ voltou?: boolean }

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** o mesmo lugar, mesmo com número de documento, parcela ou data no meio */
export const quemCobrou = (d: string) => strip(d).replace(/\b(pix|ted|doc|pagto|pagamento|pgto|compra|debito|credito|cartao|automatico|enviado|enviada|transf\w*|para|de|conta|elo|visa|master\w*|no|estabelecimento|online|ltda|me|sa|s\/a|br|com)\b/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter((w) => w.length > 1).slice(0, 3).join(' ');
const bonito = (s: string) => s.replace(/\b([a-z])/g, (m) => m.toUpperCase());

const TARIFA = /\b(tarifa|tar\.?|anuidade|cesta|pacote de servicos|manutencao (de )?conta|taxa|juros|encargos?|multa|iof|cheque especial|adiantamento a depositante|seguro (prestamista|cartao|protecao))\b/;
const JUROS = /\b(juros|encargos?|multa|iof|cheque especial|adiantamento)\b/;
const ASSINATURA = /\b(netflix|spotify|amazon ?prime|prime video|disney|hbo|max|globoplay|youtube|apple|icloud|google (one|storage|workspace)|microsoft|office|adobe|canva|dropbox|zoom|chatgpt|openai|deezer|paramount|telecine|premiere|academia|smart ?fit|gympass|wellhub|totalpass|uol|terra|hostgator|locaweb|wix|shopify|nuvemshop|mailchimp|rd station|assinatura|mensalidade|clube)\b/;
/** gente, imposto e o essencial não são "assinatura esquecida" */
const ESSENCIAL = /\b(salario|folha|aluguel|condominio|das|simples nacional|inss|fgts|darf|gps|imposto|iptu|saque|aplicacao|investimento|emprestimo|financiamento|prestacao|pro ?labore|fornecedor)\b/;

const mesDe = (d: string) => d.slice(0, 7);
const dias = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;

/** gastos ditos em voz alta ("pago 60 de Netflix"): só entra o que dá para cortar ou negociar */
export const achadosDaFala = (l: { descricao: string; valor: number }[], tudo = false): Achado[] => l.filter((x) => tudo || !ESSENCIAL.test(strip(x.descricao))).map((x) => ({ id: `fala:${x.descricao.toLowerCase()}`, tipo: 'assinatura', titulo: x.descricao, porque: 'Você paga isto todo mês.', fazer: 'Ainda usa? Peça desconto dizendo que vai cancelar, ou troque por um plano menor.', valor: x.valor, mensal: true, vezes: 1 }));

export function cacarGastos(linhas: LinhaGasto[], ignorar: string[] = [], cortados: { chave?: string; at: string }[] = []): Achado[] {
  const saidas = linhas.filter((l) => l.amount > 0 && l.date).sort((a, b) => a.date.localeCompare(b.date));
  const meses = [...new Set(saidas.map((l) => mesDe(l.date)))].length || 1;
  const achados: Achado[] = [];
  const usado = new Set<LinhaGasto>();
  const por = (f: (l: LinhaGasto) => string) => { const m = new Map<string, LinhaGasto[]>(); for (const l of saidas) { const k = f(l); if (k) m.set(k, [...(m.get(k) ?? []), l]); } return m; };

  // 1) cobrado em dobro: mesmo lugar, mesmo valor, até 1 dia de diferença (e não é compra miúda do dia a dia)
  for (const [k, l] of por((x) => `${quemCobrou(x.description)}|${x.amount.toFixed(2)}`)) {
    if (k.startsWith('|') || TARIFA.test(strip(l[0].description))) continue;
    for (let i = 1; i < l.length; i++) {
      if (l[i].amount < 20 || dias(l[i].date, l[i - 1].date) > 1 || usado.has(l[i - 1])) continue;
      // o normal é repetir assim sempre (ex.: compra diária)? então não é erro
      if (l.length > 4) continue;
      usado.add(l[i]);
      achados.push({ id: `dobro:${k}:${l[i].date}`, tipo: 'dobro', titulo: bonito(k.split('|')[0]), porque: `Cobrou duas vezes o mesmo valor em ${l[i].date.split('-').reverse().slice(0, 2).join('/')}.`, fazer: 'Confira o comprovante. Se foi engano, peça o dinheiro de volta.', valor: l[i].amount, mensal: false, vezes: 2 });
    }
  }
  // 2) tarifas e juros do banco, somados por nome
  const tarifas = new Map<string, LinhaGasto[]>();
  for (const l of saidas) { const d = strip(l.description); const m = d.match(TARIFA); if (m) { const k = JUROS.test(d) ? 'juros' : 'tarifa'; tarifas.set(k, [...(tarifas.get(k) ?? []), l]); usado.add(l); } }
  for (const [k, l] of tarifas) {
    const total = l.reduce((a, x) => a + x.amount, 0);
    achados.push(k === 'juros'
      ? { id: 'tarifa:juros', tipo: 'tarifa', titulo: 'Juros e multas', porque: `${l.length} ${l.length === 1 ? 'cobrança' : 'cobranças'} de juros, multa ou IOF.`, fazer: 'Pague as contas antes do vencimento e fuja do cheque especial. Se já entrou, peça para o banco parcelar mais barato.', valor: round2(total / meses), mensal: true, vezes: l.length }
      : { id: 'tarifa:banco', tipo: 'tarifa', titulo: 'Tarifas do banco', porque: `${l.length} ${l.length === 1 ? 'tarifa' : 'tarifas'} no extrato.`, fazer: 'Peça para o banco tirar a tarifa ou troque por uma conta digital sem taxa.', valor: round2(total / meses), mensal: true, vezes: l.length });
  }
  // 3) assinaturas conhecidas, ou qualquer cobrança igual que volta em meses diferentes
  for (const [k, l0] of por((x) => (usado.has(x) ? '' : quemCobrou(x.description)))) {
    const l = l0.filter((x) => !usado.has(x)), d = strip(l[0].description);
    const nMeses = new Set(l.map((x) => mesDe(x.date))).size, ult = l[l.length - 1], pri = l[0];
    const parecido = l.every((x) => Math.abs(x.amount - pri.amount) <= pri.amount * 0.02);
    const conhecida = ASSINATURA.test(d);
    if (ESSENCIAL.test(d)) continue;
    // 4) subiu: mesma conta, um valor por mês, o último bem maior que o primeiro
    if (nMeses >= 2 && l.length === nMeses && ult.amount >= pri.amount * 1.1 && ult.amount - pri.amount >= 5) {
      achados.push({ id: `subiu:${k}`, tipo: 'subiu', titulo: bonito(k), porque: `Subiu de R$ ${pri.amount.toFixed(2).replace('.', ',')} para R$ ${ult.amount.toFixed(2).replace('.', ',')}.`, fazer: 'Ligue e pergunte o motivo. Diga que vai trocar: quase sempre aparece um desconto.', valor: round2(ult.amount - pri.amount), mensal: true, vezes: l.length });
      continue;
    }
    if (conhecida || (nMeses >= 2 && l.length === nMeses && parecido && ult.amount <= 500)) {
      achados.push({ id: `assinatura:${k}`, tipo: 'assinatura', titulo: bonito(k), porque: nMeses > 1 ? `Cobra todo mês, há ${nMeses} meses neste extrato.` : 'Parece uma assinatura mensal.', fazer: 'Ainda usa? Se não, cancele. Se sim, veja se tem um plano menor.', valor: ult.amount, mensal: true, vezes: l.length });
    }
  }
  // o que foi cortado e cobrou de novo vem primeiro
  for (const a of achados) {
    const c = a.mensal && cortados.find((x) => x.chave === a.id), depois = c && saidas.filter((l) => l.date > diaSeguinte(c.at) && chaveDaLinha(l) === a.id).pop();
    if (depois) Object.assign(a, { voltou: true, porque: `Você cortou, mas cobrou de novo em ${depois.date.split('-').reverse().slice(0, 2).join('/')}.`, fazer: 'Mande o pedido de novo e peça o dinheiro de volta. Guarde a resposta.' });
  }
  return achados.filter((a) => a.valor >= 1 && (a.voltou || !ignorar.includes(a.id))).sort((a, b) => Number(!!b.voltou) - Number(!!a.voltou) || b.valor - a.valor);
}
const diaSeguinte = (iso: string) => { const d = new Date(iso); d.setDate(d.getDate() + 5); return d.toISOString().slice(0, 10); }; // 5 dias de folga: a última cobrança ainda pode cair
const chaveDaLinha = (l: LinhaGasto) => { const d = strip(l.description); return TARIFA.test(d) ? (JUROS.test(d) ? 'tarifa:juros' : 'tarifa:banco') : `assinatura:${quemCobrou(l.description)}`; };
/** o pedido pronto para o banco ou a empresa que cobra; a pessoa só copia e manda */
export function pedidoDeCorte(a: Pick<Achado, 'tipo' | 'titulo' | 'valor' | 'voltou' | 'mensagem'>, empresa = ''): string {
  if (a.mensagem?.trim()) return a.mensagem.trim();
  const v = `R$ ${a.valor.toFixed(2).replace('.', ',')}`, eu = empresa ? ` Sou da ${empresa}.` : '';
  if (a.voltou) return `Olá!${eu} Eu cancelei ${a.titulo}, mas a cobrança de ${v} veio de novo. Peço o cancelamento e o valor de volta. Pode me mandar o protocolo?`;
  if (a.tipo === 'dobro') return `Olá!${eu} Vocês cobraram ${v} duas vezes no mesmo dia. Podem conferir e devolver uma delas? Tenho o comprovante. Preciso do protocolo, por favor.`;
  if (a.tipo === 'subiu') return `Olá!${eu} A minha conta subiu ${v} e eu não pedi mudança. Qual foi o motivo? Quero voltar ao valor de antes ou conhecer um plano menor. Se não der, vou trocar de empresa.`;
  if (a.tipo === 'tarifa') return `Olá!${eu} Quero tirar as tarifas da minha conta, que hoje dão cerca de ${v} por mês. Que pacote sem tarifa vocês têm? Se não houver, vou levar a conta para outro banco.`;
  return `Olá!${eu} Quero cancelar ${a.titulo}, que hoje me custa ${v} por mês. Pode confirmar o cancelamento e me mandar o protocolo?`;
}
/** resumo por quem cobra, para a inteligência olhar sem ver o extrato inteiro */
export function porCobrador(l: LinhaGasto[]): { quem: string; exemplo: string; vezes: number; meses: number; media: number; ultimo: number }[] {
  const m = new Map<string, LinhaGasto[]>();
  for (const x of l) { const k = quemCobrou(x.description); if (k && x.amount > 0) m.set(k, [...(m.get(k) ?? []), x]); }
  return [...m].map(([quem, v]) => { const o = [...v].sort((a, b) => a.date.localeCompare(b.date)), meses = new Set(o.map((x) => mesDe(x.date))).size; return { quem, exemplo: o[0].description.slice(0, 60), vezes: o.length, meses, media: round2(o.reduce((s, x) => s + x.amount, 0) / meses), ultimo: o[o.length - 1].amount }; }).sort((a, b) => b.media - a.media).slice(0, 90);
}
/** junta o que a inteligência percebeu: só vale para quem está no extrato e nunca acima do que foi cobrado */
export function juntarAchados(regra: Achado[], ia: { quem: string; tipo: string; titulo: string; porque: string; fazer: string; mensagem: string; economia_por_mes: number }[], cob: ReturnType<typeof porCobrador>, ignorar: string[] = []): Achado[] {
  const r = regra.map((a) => ({ ...a }));
  for (const x of ia.slice(0, 20)) {
    const c = cob.find((y) => y.quem === x.quem), v = round2(Number(x.economia_por_mes)); if (!c || !(v >= 1) || !x.titulo?.trim()) continue;
    const ja = r.find((a) => a.id.endsWith(`:${c.quem}`) || a.id.startsWith(`dobro:${c.quem}|`)), t = (s: string, n: number) => s.replace(/\s*[—–]\s*/g, ', ').trim().slice(0, n);
    if (ja) { ja.titulo = t(x.titulo, 50); if (!ja.voltou && x.fazer?.trim()) ja.fazer = t(x.fazer, 200); if (!ja.voltou && x.mensagem?.trim()) ja.mensagem = t(x.mensagem, 500); continue; }
    const id = `assinatura:${c.quem}`; if (ignorar.includes(id) || TARIFA.test(strip(c.exemplo))) continue;
    r.push({ id, tipo: 'assinatura', titulo: t(x.titulo, 50), porque: t(x.porque || 'Dá para pagar menos.', 160), fazer: t(x.fazer || 'Peça desconto ou troque.', 200), mensagem: t(x.mensagem ?? '', 500) || undefined, valor: Math.min(v, c.media), mensal: true, vezes: c.vezes });
  }
  return r.sort((a, b) => Number(!!b.voltou) - Number(!!a.voltou) || b.valor - a.valor);
}
export const totalPorMes = (a: Pick<Achado, 'valor' | 'mensal'>[]) => round2(a.filter((x) => x.mensal).reduce((s, x) => s + x.valor, 0));
