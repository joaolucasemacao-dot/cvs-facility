// Quando a inteligência (Claude) não está ligada, o atendente usa esta leitura por regras: entende o assunto da mensagem,
// procura a resposta na ficha da empresa e olha a agenda. Não substitui a IA, mas nunca inventa nem repete a mesma fala.
// Puro: recebe os dados, devolve o texto e o que mudar na conversa.
import type { CalendarEvent, Company, Conversation, Produto } from '../store/types';
import { pedidoDeFora, soDoServico } from './escopo.ts';
import { aplicarOrdens, ordensDoDono, type ConfigAtendimento } from './atendimento.ts';
import { addDays, fmtDate, fromYMD, parseDatePt, parseTimePt, toYMD } from './dates.ts';
import { respostaCurta } from './limites.ts';
import { freeSlots } from './schedule.ts';

export interface EntradaBasica {
  conv: Conversation; company: Company; events: CalendarEvent[]; cfg: ConfigAtendimento; produtos: Produto[]; treinos: string[];
  nome: { nome: string; genero: 'o' | 'a' }; agora?: Date;
  /** grava na agenda; devolve o erro e as opções quando não dá */
  marcar: (data: string, hora: string) => { ok: true } | { ok: false; reason: string; alternatives: string[] };
}
export interface SaidaBasica { text: string; patch: Partial<Conversation>; foto?: Produto; chamar?: string }

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const hm = (t: string) => t.replace(/^0(\d)/, '$1').replace(':00', 'h').replace(':', 'h');
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(',00', '');
const VAZIAS = new Set('a o as os um uma de do da dos das em no na nos nas por para pra pro com sem que e ou se eu voce voces vc vcs meu minha seu sua isso esse essa este esta tem ter ser sao foi era como qual quais quanto quando onde mais muito bem ai la aqui sobre queria quero gostaria saber fazer faz voces pode poder oi ola bom boa dia tarde noite me te ja nao sim tambem ate ainda preciso custa preco valor quero tudo coisa coisas algum alguma'.split(' '));
const raizes = (s: string) => [...new Set(strip(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !VAZIAS.has(w)).map((w) => w.replace(/(oes|ais|eis|s)$/, '').slice(0, 6)))];

interface Fato { texto: string; tema: string; chaves: string[] }
function fatos(e: EntradaBasica): Fato[] {
  const out: Fato[] = [];
  const junta = (tema: string, t: string) => { for (const f of t.replace(/^O que o dono explicou:\s*/i, '').split(/\n+|(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => x.length > 6)) if (!out.some((o) => o.texto === f)) out.push({ texto: f, tema, chaves: raizes(f) }); };
  for (const [k, v] of Object.entries(e.cfg.ficha)) if (k !== 'nunca' && k !== 'chamar' && v) junta(k, v);
  for (const p of e.produtos) if (p.ativo !== false && p.nome.trim()) junta('servicos', `${p.nome.trim()}${typeof p.preco === 'number' && p.preco > 0 ? `: ${brl(p.preco)}` : ''}${p.descricao.trim() ? ` (${p.descricao.trim()})` : ''}`);
  // instrução para o atendente ("deve falar assim", "nunca dê desconto") não é informação para o cliente
  const interna = /\b(joe|atendente|voc[eê] deve|deve(m)? (falar|responder|chamar)|nunca|jamais|me cham|pass(a|e|ar) (pra|para) mim|instagram|posts?|sal[aá]rio|aluguel|fornecedor|funcion[aá]ri|contrat(ar|o)|sempre que|toda (resposta|mensagem|vez)|em cada|cumpriment\w*|termin(e|ar) com|cham(e|ar) (o|os) clientes?)\b/i;
  const jaTemPreco = out.some((f) => f.tema === 'servicos' && /r\$/i.test(f.texto));
  const repete = (f: string) => jaTemPreco && /r\$|\breais\b/i.test(f); // o preço já está certinho na ficha: não repete a fala crua
  if (e.company.sobre) for (const f of e.company.sobre.split(/(?<=[.!?])\s+/)) if (!interna.test(f) && !repete(f)) junta('sobre', f);
  for (const t of e.treinos) for (const f of t.replace(/^O que o dono explicou:\s*/i, '').split(/(?<=[.!?])\s+/)) if (!interna.test(f) && !repete(f)) junta('sobre', f);
  return out;
}
function achar(pergunta: string, base: Fato[], minimo = 1): Fato[] {
  const q = raizes(pergunta);
  if (!q.length) return [];
  return base.map((f) => ({ f, n: q.filter((w) => f.chaves.some((c) => c === w || (w.length > 4 && c.startsWith(w.slice(0, 5))))).length })).filter((x) => x.n >= minimo).sort((a, b) => b.n - a.n).map((x) => x.f);
}
const comoFrase = (t: string) => { const x = t.trim().replace(/^[-•]\s*/, ''); return x.charAt(0).toUpperCase() + x.slice(1).replace(/[.;,\s]*$/, '') + (/[!?]$/.test(x) ? '' : '.'); };

const SIM = /\b(sim|pode|confirm\w*|fechado|ok|isso|perfeito|combinado|beleza|bora|claro|quero|pode ser|otimo|show|esse mesmo)\b/;
const NAO = /\b(nao|melhor nao|nenhum|nenhuma|desisto|n da|nao da|nao posso|nao consigo)\b/;
const OUTRO_DIA = /\b(outr[oa]s? (dia|data|dias|datas)|mais (algum|dias)|algum outro|outra opcao|outras opcoes|semana que vem|proxima semana|outro horario|outros horarios|essa semana|esta semana|mais pra frente|mais para frente|fim de semana)\b/;
const AGENDA = /\b(agend\w*|marc(ar|a|o|amos)|horarios?|vaga|vagas|disponib\w*|disponivel|encaixe|visita|reuniao|avaliacao|consulta)\b/;
const PRECO = /\b(preco|precos|valor|valores|quanto (e|custa|fica|sai|ta|esta|cobra\w*)|custa|orcamento|tabela)\b/;
const CARO = /\b(car[oa]|caro demais|salgado|achei mais barato|vou pensar|pensar melhor|ver com (meu|minha))\b/;

export function respostaBasica(e: EntradaBasica): SaidaBasica {
  const agora = e.agora ?? new Date();
  const { conv, cfg, company } = e;
  const patch: Partial<Conversation> = {};
  const minhas = conv.messages.filter((m) => m.from === 'agente').map((m) => strip(m.text));
  const ultimaMinha = conv.messages.map((m) => m.from).lastIndexOf('agente');
  const doCliente = conv.messages.filter((m) => m.from === 'cliente');
  const tudo = (conv.messages.slice(ultimaMinha + 1).filter((m) => m.from === 'cliente').map((m) => m.text).join('. ') || doCliente.at(-1)?.text || '').trim();
  // pedido de fora ("antes, resolve essa conta") não é feito: sobra só a parte que é do atendimento
  const casaTem = e.produtos.map((p) => p.nome).concat(raizes(cfg.ficha.servicos ?? ''));
  const deFora = pedidoDeFora(tudo, casaTem);
  const cru = deFora ? soDoServico(tudo, casaTem) : tudo;
  const t = strip(cru);
  const cli = conv.contactName.split(' ')[0];
  const casa = company.tradeName || company.name || 'nossa empresa';
  const dur = cfg.duracaoMin || 60;
  const emoji = cfg.emojis && cfg.tom !== 'profissional';
  const base = fatos(e);
  /** a primeira opção que ainda não foi dita nesta conversa */
  const dizer = (...op: string[]) => op.find((o) => !minhas.some((m) => m.includes(strip(respostaCurta(o))))) ?? op[op.length - 1];
  const quando = (d: string) => fmtDate(d, { weekday: true });
  const noDia = (d: string) => { const w = fromYMD(d).getDay(); return `${w === 0 || w === 6 ? 'no' : 'na'} ${quando(d)}`; };
  const livres = (d: string) => { let s = freeSlots(company, e.events, d, dur, agora); if (/\b(tarde|depois do almoco|mais tarde)\b/.test(t) && !/boa tarde/.test(t)) s = s.filter((x) => x >= '12:00'); if (/\b(de manha|pela manha|manha|mais cedo|cedo)\b/.test(t.replace(/amanha/g, ''))) s = s.filter((x) => x < '12:00'); if (/\b(noite)\b/.test(t) && !/boa noite/.test(t)) s = s.filter((x) => x >= '18:00'); return s; };
  const jaOferecidos = new Set((conv.offeredSlots ?? []).map((o) => o.slice(0, 10)).concat(conv.diasOferecidos ?? []));

  const oferecer = (de: string, quantos: number, antes: string, evitar: Set<string> = new Set()): string => {
    const dias: { d: string; s: string[] }[] = [];
    for (let k = 0; k < 30 && dias.length < quantos; k++) { const d = toYMD(addDays(fromYMD(de), k)); if (evitar.has(d)) continue; const s = livres(d); if (s.length) dias.push({ d, s }); }
    if (!dias.length) { patch.offeredSlots = undefined; saida.chamar = 'cliente quer um horário que a agenda não tem'; return `${antes}Nesse período a agenda está cheia. Já pedi para a equipe ver um encaixe para você. Tem outro período que também serve?`; }
    const escolha = dias.map(({ d, s }) => ({ d, h: dias.length === 1 ? [...new Set([s[0], s[Math.floor(s.length / 2)], s[s.length - 1]])].slice(0, 3) : [...new Set([s[0], s[Math.floor(s.length / 2)]])] }));
    patch.offeredSlots = escolha.flatMap((x) => x.h.map((h) => `${x.d}T${h}`)); patch.pendingSlot = undefined;
    patch.diasOferecidos = [...new Set([...jaOferecidos, ...escolha.map((x) => x.d)])].slice(-14);
    return `${antes}Tenho ${escolha.map((x) => `${noDia(x.d)}, às ${x.h.map(hm).join(' ou ')}`).join('; ou ')}. ${dizer('Qual fica melhor para você?', 'Algum desses encaixa na sua rotina?', 'Qual você prefere?')}`;
  };
  const confirmar = (d: string, h: string) => { patch.pendingSlot = { date: d, time: h }; patch.offeredSlots = undefined; patch.stage = 'qualificado'; return dizer(`Esse horário está livre. Posso confirmar ${noDia(d)}, às ${hm(h)}?`, `Dá certo ${noDia(d)}, às ${hm(h)}. Confirmo para você?`); };
  const fechar = (d: string, h: string) => {
    const r = e.marcar(d, h);
    if (r.ok) { patch.stage = 'reuniao'; patch.pendingSlot = undefined; patch.offeredSlots = undefined; return `Marcado, ${cli}!${emoji ? ' ✅' : ''} Te esperamos ${noDia(d)}, às ${hm(h)}.${company.address ? ` O endereço é ${company.address}.` : ''}`; }
    const alt = r.alternatives.slice(0, 3); patch.pendingSlot = undefined; patch.offeredSlots = alt.map((a) => a.replace(' ', 'T'));
    return `${r.reason} ${alt.length ? `Posso te oferecer ${alt.map((a) => `${noDia(a.slice(0, 10))}, às ${hm(a.slice(11))}`).join(', ')}. Qual prefere?` : 'Qual outro dia serve para você?'}`;
  };
  const chamarEquipe = (motivo: string) => { patch.needsHuman = true; saida.chamar = motivo; };
  const saida: SaidaBasica = { text: '', patch };
  const ordens = ordensDoDono([...e.treinos, company.sobre ?? '', cfg.ficha.funciona ?? '', cfg.ficha.regras ?? '']);
  const fim = (x: string) => { saida.text = aplicarOrdens(respostaCurta(x.replace(/ {2,}/g, ' ').trim()), ordens, cli, primeira); return saida; };

  const oi = /^\W*(oi+|ola|opa|e ?ai|bom dia|boa tarde|boa noite)\b/.test(t);
  const primeira = !minhas.length;
  const ola = primeira ? `Oi, ${cli}! Aqui é ${e.nome.genero} ${e.nome.nome}, da ${casa}. ` : '';
  const partes: string[] = [];
  if (deFora) {
    const limite = dizer(`Isso eu não faço por aqui: cuido só do atendimento da ${casa}. `, `Aqui é só o atendimento da ${casa}, então nisso eu não consigo ajudar. `);
    const quer = AGENDA.test(t) || PRECO.test(t) || /\b(atendimento|atender|comprar|pedido|orcamento|servico)\b/.test(t);
    if (!quer) return fim(`${ola}${limite}${dizer('Quer saber alguma coisa sobre o nosso serviço?', 'Se quiser marcar ou tirar uma dúvida do serviço, é só falar.')}`);
    const resto = respostaBasica({ ...e, conv: { ...conv, messages: [...conv.messages.slice(0, ultimaMinha + 1), { ...doCliente.at(-1)!, text: cru }] } });
    // a saudação vem uma vez só; o limite entra logo depois dela
    resto.text = ola && resto.text.startsWith(ola.trim()) ? `${ola}${limite}${resto.text.slice(ola.length).trim()}` : `${limite}${resto.text}`;
    return resto;
  }

  // --- pessoas e situações ---
  if (/\b(voce|vc|isso|aqui) (e|eh) (um |uma )?(robo|bot|pessoa|humano|ia|inteligencia)\b|falando com (um |uma )?(robo|bot|maquina|pessoa)/.test(t)) return fim(`${ola}Sou o atendente virtual da ${casa}, e tem gente da equipe por perto se você preferir falar com uma pessoa. O que você quer saber?`);
  if (/\b(atendente|humano|gerente|responsavel|dono|dona|falar com (alguem|uma pessoa|voces))\b/.test(t)) { chamarEquipe('pediu para falar com uma pessoa'); return fim(dizer(`${ola}Claro. Já chamei alguém da equipe para falar com você por aqui. Se quiser, já me adianta o assunto para agilizar.`, 'A equipe já está avisada e te responde por aqui. Enquanto isso, posso adiantar alguma coisa?')); }
  if (/\b(reclam\w*|pessimo|horrivel|absurdo|estragad\w*|quebrad\w*|nao chegou|atrasad\w*|problema com)\b/.test(t)) { chamarEquipe(`reclamação: ${cru.slice(0, 100)}`); return fim(dizer(`${ola}Poxa, ${cli}, sinto muito por isso. Já passei para o responsável resolver com você. Me conta o que aconteceu e, se tiver, o número do pedido ou a data.`, 'Entendo a chateação. Já está com o responsável e ele fala com você por aqui.')); }
  if (/\b(descont\w*|abatimento|mais barato|faz por menos|faz por quanto|negoci\w*)\b/.test(t) && !/achei mais barato/.test(t)) { chamarEquipe('pediu desconto'); return fim(dizer(`${ola}Desconto quem libera é o responsável. Já perguntei para ele e te retorno por aqui.`, 'O responsável já está vendo a condição para você. Assim que ele me passar, te aviso.')); }

  // --- horário já proposto ---
  const data = parseDatePt(t, agora), hora = parseTimePt(t);
  if (conv.pendingSlot && !data && !hora && !OUTRO_DIA.test(t) && !PRECO.test(t)) {
    if (NAO.test(t)) { patch.pendingSlot = undefined; return fim(oferecer(conv.pendingSlot.date, 2, 'Sem problema. ', new Set([conv.pendingSlot.date]))); }
    if (SIM.test(t)) return fim(fechar(conv.pendingSlot.date, conv.pendingSlot.time));
  }
  const of = conv.offeredSlots ?? [];
  if (of.length && !PRECO.test(t)) {
    const ordem = /\b(primeir\w*|1o)\b/.test(t) ? of[0] : /\b(ultim\w*)\b/.test(t) ? of[of.length - 1] : /\b(segund[ao] opcao|2o)\b/.test(t) ? of[1] : undefined;
    const bate = of.filter((o) => (!data || o.startsWith(data)) && (!hora || o.endsWith(hora)));
    const pego = ordem ?? ((hora || data) && bate.length === 1 ? bate[0] : !hora && !data && of.length === 1 && SIM.test(t) ? of[0] : undefined);
    if (pego && !OUTRO_DIA.test(t)) return fim(hora && data ? fechar(pego.slice(0, 10), pego.slice(11)) : confirmar(pego.slice(0, 10), pego.slice(11)));
    if (hora && !data && !OUTRO_DIA.test(t)) { const d = [...new Set(of.map((o) => o.slice(0, 10)))].find((x) => freeSlots(company, e.events, x, dur, agora).includes(hora)); if (d) return fim(confirmar(d, hora)); }
    if (!hora && !data && SIM.test(t) && !NAO.test(t) && !OUTRO_DIA.test(t) && t.length < 25) return fim(dizer(`Qual deles: ${of.map((o) => `${quando(o.slice(0, 10)).split(',')[0]} às ${hm(o.slice(11))}`).join(', ')}?`, 'Me diz o dia e a hora que eu já deixo marcado.'));
  }

  // --- foto de produto ---
  if (/\b(fotos?|imagem|imagens|mostra|ver como e)\b/.test(t)) {
    const achados = e.produtos.filter((p) => p.ativo !== false && raizes(`${p.nome} ${p.apelidos}`).some((w) => raizes(cru).includes(w)));
    const p = achados[0] ?? (e.produtos.filter((x) => x.ativo !== false).length === 1 ? e.produtos.find((x) => x.ativo !== false) : undefined);
    if (p?.fotos.length) { saida.foto = p; patch.interest = conv.interest || p.nome; return fim(`Olha só: ${p.nome}.${cfg.preco !== 'reuniao' && typeof p.preco === 'number' && p.preco > 0 ? ` ${cfg.preco === 'ideia' ? 'A partir de' : 'Sai por'} ${brl(p.preco)}.` : ''} O que achou?`); }
    chamarEquipe(`pediu foto: ${cru.slice(0, 80)}`); return fim(dizer('Essa foto eu não tenho aqui. Já pedi para a equipe te mandar.', 'A equipe já está separando a foto para você.'));
  }

  // --- pergunta que o dono já ensinou a responder ---
  const faq = cfg.faq.map((q) => { const a = raizes(q.pergunta), b = raizes(cru); return { q, n: a.length && b.length ? a.filter((w) => b.includes(w)).length / Math.min(a.length, Math.max(2, b.length)) : 0 }; }).sort((a, b) => b.n - a.n)[0];
  if (faq && faq.n >= 0.6) partes.push(comoFrase(faq.q.resposta));

  // --- preço ---
  if (!partes.length && (PRECO.test(t) || CARO.test(t))) {
    patch.stage = conv.stage === 'novo' ? 'qualificado' : conv.stage;
    const comValor = base.filter((f) => /r\$\s*\d|\d+([.,]\d+)? ?reais/i.test(f.texto));
    const certos = achar(cru, comValor);
    if (CARO.test(t) && !PRECO.test(t)) {
      const motivo = base.find((f) => f.tema === 'diferenciais'), pag = base.find((f) => f.tema === 'pagamento');
      partes.push(dizer(`${motivo ? comoFrase(motivo.texto) : pag ? comoFrase(pag.texto) : 'Entendo, faz sentido olhar com calma.'} O que pesou mais para você, o valor ou o momento?`, 'Sem pressa, viu? Se ficar qualquer dúvida para decidir, me chama por aqui.'));
      return fim(ola + partes[0]);
    }
    if (cfg.preco === 'reuniao') {
      const ag = cfg.objetivo === 'agendar';
      partes.push(dizer(`O valor muda conforme o que você precisa, por isso a gente prefere te passar certinho numa conversa rápida, sem compromisso. Me conta um pouco do seu caso?`, `Eu entendo que você quer uma ideia antes. Para não te passar um valor errado, a equipe fecha isso com você na conversa.${ag ? ' Quer que eu veja um horário?' : ''}`, 'Esse valor quem fecha é a equipe, depois de entender o seu caso. Já deixei avisado para te responderem.'));
    } else if (cfg.preco === 'ideia' && comValor.length) {
      const vals = (certos.length ? certos : comValor).flatMap((f) => [...f.texto.matchAll(/(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{2}))?/gi)].map((m) => Number(`${m[1].replace(/\./g, '')}.${m[2] ?? 0}`))).filter((v) => v >= 5);
      partes.push(dizer(`Fica a partir de ${brl(Math.min(...vals))}. O valor final depende do que você precisa, e a equipe fecha isso com você. O que você está buscando?`, `Para ter uma noção, começa em ${brl(Math.min(...vals))} e muda conforme o caso.`));
    } else if (certos.length) partes.push(certos.slice(0, 2).map((f) => comoFrase(f.texto)).join(' '));
    else if (comValor.length && raizes(cru).length < 2) partes.push(`Os valores são: ${comValor.slice(0, 3).map((f) => f.texto.replace(/[.;]$/, '')).join('; ')}. Qual te interessou?`);
    else { chamarEquipe(`perguntou um preço que não está na ficha: ${cru.slice(0, 80)}`); partes.push(dizer('Esse valor eu não tenho aqui e não quero te passar errado. Já pedi para a equipe confirmar e te respondo por aqui.', 'O valor ainda está com a equipe para confirmar. Quer me contar um pouco mais do que você precisa?')); }
  }

  // --- quer marcar, mudar o dia, saber de um dia ---
  const falaHorario = /que horas|horario de (funcionamento|atendimento)|abre|abrem|fecha\b|fecham|funciona(m)? (no|aos?|de|hoje|amanha)|estao abertos/.test(t);
  if (data || hora || OUTRO_DIA.test(t) || (AGENDA.test(t) && !falaHorario && !/como funciona/.test(t))) {
    const hoje = toYMD(agora);
    if (data && hora) partes.push(freeSlots(company, e.events, data, dur, agora).includes(hora) ? confirmar(data, hora) : oferecer(data, 1, company.workDays.includes(fromYMD(data).getDay()) ? `Às ${hm(hora)} ${noDia(data)} não consigo. ` : `${noDia(data).charAt(0).toUpperCase() + noDia(data).slice(1)} a gente não atende. `));
    else if (data) {
      const aberto = company.workDays.includes(fromYMD(data).getDay());
      partes.push(!aberto ? oferecer(data, 2, `${noDia(data).charAt(0).toUpperCase() + noDia(data).slice(1)} a gente não atende. `) : livres(data).length ? oferecer(data, 1, dizer('Dá sim! ', 'Vamos ver. ', '')) : oferecer(toYMD(addDays(fromYMD(data), 1)), 2, `${noDia(data).charAt(0).toUpperCase() + noDia(data).slice(1)} não tenho mais vaga${/tarde|manha|noite/.test(t.replace(/amanha/g, '')) ? ' nesse período' : ''}. `));
    } else if (/semana que vem|proxima semana/.test(t)) { const seg = toYMD(addDays(agora, ((8 - agora.getDay()) % 7) || 7)); partes.push(oferecer(seg, 2, 'Semana que vem dá sim. ')); }
    else if (OUTRO_DIA.test(t)) partes.push(oferecer(hoje, 2, dizer('Tenho outros dias, sim. ', 'Vamos achar um que sirva. ', ''), jaOferecidos));
    else if (hora) { const d = Array.from({ length: 14 }, (_, k) => toYMD(addDays(agora, k))).find((x) => freeSlots(company, e.events, x, dur, agora).includes(hora)); partes.push(d ? confirmar(d, hora) : oferecer(hoje, 2, `Às ${hm(hora)} não tenho vaga. `)); }
    else { patch.interest = conv.interest || cru.slice(0, 80); patch.stage = conv.stage === 'novo' ? 'qualificado' : conv.stage; partes.push(oferecer(hoje, 2, '', minhas.some((m) => m.includes('tenho')) ? jaOferecidos : new Set())); }
    return fim(ola + partes.join(' '));
  }

  // --- informações da casa ---
  const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const tema = (id: string) => base.filter((f) => f.tema === id).slice(0, 2).map((f) => comoFrase(f.texto)).join(' ');
  if (!partes.length && falaHorario) { const d = [...company.workDays].sort(); const seguidos = d.length > 2 && d.every((x, i) => !i || x === d[i - 1] + 1); partes.push(`A gente atende ${seguidos ? `de ${DIAS[d[0]]} a ${DIAS[d[d.length - 1]]}` : d.map((x) => DIAS[x]).join(', ')}, das ${hm(company.openHour || '08:00')} às ${hm(company.closeHour || '18:00')}.`); }
  if (!partes.length && /\b(endereco|onde (fica|voces|ficam|e)|localizacao|como chego|mapa)\b/.test(t)) partes.push(company.address ? `Ficamos em ${company.address}.` : tema('entrega') || '');
  if (!partes.length && /\b(pix|cartao|parcel\w*|boleto|dinheiro|forma(s)? de pagamento|pagar)\b/.test(t)) partes.push(tema('pagamento'));
  if (!partes.length && /\b(entreg\w*|frete|retirar|domicilio|atende(m)? em)\b/.test(t)) partes.push(tema('entrega'));
  if (!partes.length && /\b(cancel\w*|remarc\w*|troca\w*|garantia|devol\w*)\b/.test(t)) partes.push(tema('regras'));
  if (!partes.length && /\b(como funciona|como e que funciona|como (e|eh) feito|demora|quanto tempo|dura)\b/.test(t)) partes.push(achar(cru, base.filter((f) => f.tema === 'funciona'))[0]?.texto ? comoFrase(achar(cru, base.filter((f) => f.tema === 'funciona'))[0].texto) : tema('funciona'));
  if (!partes.length && /\b(confia\w*|por que voces|diferencial|serio|vale a pena|recomenda)\b/.test(t)) partes.push(tema('diferenciais'));
  if (!partes.length && /\b(o que (voces )?(fazem|vendem|oferecem|tem)|quais (sao )?(os )?(servicos|produtos)|cardapio|catalogo|trabalham com)\b/.test(t)) { const s = base.filter((f) => f.tema === 'servicos').slice(0, 3); partes.push(s.length ? `Aqui a gente tem: ${s.map((f) => (cfg.preco === 'falar' ? f.texto : f.texto.replace(/[:\s–-]*(por |custa )?r\$\s*[\d.,]+|[\d.,]+ reais/gi, '')).replace(/[.;]$/, '').trim()).join('; ')}. Qual te interessa?` : ''); }
  const util = partes.filter(Boolean);
  if (util.length) return fim(ola + util.join(' '));

  // --- conversa ---
  if (/\b(obrigad[oa]|valeu|vlw|agradeco|tchau|ate mais|ate logo|falou)\b/.test(t)) return fim(dizer(`Eu que agradeço, ${cli}! Qualquer coisa é só chamar.`, 'Disponha! Até mais.'));
  if ((oi && t.length < 40) || (primeira && t.length < 12)) return fim(ola ? `${ola}Como posso te ajudar?` : dizer(`Oi, ${cli}! Me conta, em que posso ajudar?`, 'Estou por aqui. Pode falar.'));
  if (/^\W*(ok|ta bom|ta|certo|beleza|entendi|blz|show|legal|otimo)\W*$/.test(t)) return fim(dizer('Combinado! Se surgir mais alguma dúvida, me chama.', 'Certo! Estou por aqui.'));

  // --- qualquer outra pergunta: procura na ficha; se não souber, diz que não sabe ---
  const sei = achar(cru, cfg.preco === 'reuniao' ? base.filter((f) => !/r\$\s*\d|\d+ ?reais/i.test(f.texto)) : base).filter((f) => !minhas.some((m) => m.includes(strip(f.texto).slice(0, 40)))).slice(0, 2);
  if (sei.length) return fim(ola + sei.map((f) => comoFrase(f.texto)).join(' '));
  chamarEquipe(`dúvida que não está na ficha: ${cru.slice(0, 100)}`);
  patch.interest = conv.interest || cru.slice(0, 80);
  return fim(ola + dizer('Essa eu prefiro confirmar com a equipe para não te falar errado. Já perguntei e te respondo por aqui.', 'Também vou confirmar isso com a equipe. Quer me dizer mais alguma coisa sobre o que você precisa?', 'Anotei mais essa pergunta para a equipe responder junto.'));
}
