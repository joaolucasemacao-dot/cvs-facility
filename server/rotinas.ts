// O que o Joe faz sozinho, de minuto em minuto: lembrar horários, avisar vaga que abriu, cobrar com educação e voltar em quem pediu.
// Regras de segurança: horário comercial, uma mensagem por assunto, limite por dia, nada para quem pediu para parar,
// e fora das 24 horas só com modelo aprovado. Quando não dá para mandar, a mensagem fica pronta para o dono mandar com um toque.
import { relogioDaEmpresa } from '../src/lib/fuso.ts';
import type { AvisoJoe, CalendarEvent, Conversation, EsperaAgenda } from '../src/store/types';
import { fmtDate, toYMD } from '../src/lib/dates.ts';
import { campo, camposDaCobranca, camposDoHorario, disseSim, etapaDaCobranca, lerRotina, precisaLembrar, preencher, quandoTexto, vagaPara, type ModeloId } from '../src/lib/rotinaJoe.ts';
import { normPhone, samePhone } from '../src/lib/telefone.ts';
import { HttpError } from './http.ts';
import { nowISO, uid } from '../src/lib/util.ts';
import type { Deps } from './app.ts';
import { canaisJoe, type Atendimento, type Envio } from './atendimento.ts';
import { addActivity, findConversation, upsertConversation, view } from './docops.ts';
import { notificar } from './push.ts';
import { mutateState, readState, type Doc } from './state.ts';
import type { Modelos } from './wamodelos.ts';

const H = 3600_000, POR_DIA = 60;
interface Pedido { id: string; ref: string; tipo: AvisoJoe['tipo']; nome: string; phone: string; conv?: Conversation; modelo: ModeloId; campos: string[]; /** mandado pelo dono agora: vale o texto dele quando a conversa está aberta */ texto?: string; pergunta?: Conversation['pergunta'] }

export function criarRotinas(deps: Deps, atendimento: Atendimento, modelos: Modelos, enviarModelo: (c: Pick<Conversation, 'phone' | 'waUser'> & { id?: string }, id: ModeloId, campos: string[]) => Promise<Envio>) {
  const { db, log, config } = deps;
  const avisos = (d: Doc) => (d.avisosJoe ?? []) as AvisoJoe[];
  const porAviso = (a: AvisoJoe) => mutateState(db, (d) => { d.avisosJoe = [a, ...avisos(d).filter((x) => x.id !== a.id)].slice(0, 200); });
  const achar = (l: Conversation[], phone: string, id?: string) => l.find((c) => c.id === id && c.channel !== 'simulacao') ?? (phone ? l.find((c) => c.channel === 'whatsapp' && samePhone(c.phone, phone)) : undefined);

  /** manda, ou deixa pronto para um toque. Cada assunto tem um id: nunca sai duas vezes. */
  async function mandar(p: Pedido, agora: Date): Promise<AvisoJoe['estado'] | null> {
    const d0 = readState(db).data ?? {};
    if (avisos(d0).some((a) => a.id === p.id)) return null;
    const texto = p.texto ?? preencher(p.modelo, p.campos), base: AvisoJoe = { id: p.id, ref: p.ref, tipo: p.tipo, nome: p.nome, phone: p.phone || p.conv?.phone || '', texto, em: nowISO(agora), estado: 'enviando' };
    if (p.conv?.parouEm) { porAviso({ ...base, estado: 'falhou', motivo: 'Pediu para não receber mensagens.' }); return 'falhou'; }
    const canal = atendimento.canal(p.conv?.channel ?? 'whatsapp'), fala = [...(p.conv?.messages ?? [])].reverse().find((m) => m.from === 'cliente');
    const aberta = !!fala && agora.getTime() - Date.parse(fala.at) < 23 * H, hoje = toYMD(agora);
    const usados = avisos(d0).filter((a) => a.estado === 'enviado' && toYMD(new Date(a.em)) === hoje).length;
    const motivo = !canal?.pronto() ? 'O WhatsApp ainda não está conectado.' : canal.cautela?.() ? 'A Meta pediu cuidado com este número: melhor mandar você.' : usados >= POR_DIA ? 'Limite do dia: o resto fica com você.'
      : aberta ? '' : p.conv?.channel === 'instagram' ? 'Passaram 24 horas desde a última mensagem.' : !modelos.aprovado(p.modelo) ? 'Passaram 24 horas e falta a Meta aprovar os avisos.' : '';
    if (motivo) { if (!base.phone) return null; porAviso({ ...base, estado: 'toque', motivo }); return 'toque'; }
    if (p.texto && !aberta) base.texto = preencher(p.modelo, p.campos); // fora das 24 horas sai o modelo aprovado
    porAviso(base); // marcado antes de sair: se o servidor cair no meio, não manda de novo
    const alvo = p.conv ?? { phone: p.phone };
    const r = aberta ? await canal!.enviarTexto(p.conv!, texto) : await enviarModelo(alvo, p.modelo, p.campos);
    if (!r.ok) { porAviso({ ...base, estado: base.phone ? 'toque' : 'falhou', motivo: r.message }); log('rotina', `${p.tipo} para ${p.nome}: ${r.message}`); return 'toque'; }
    mutateState(db, (d) => {
      const v = view(d), c: Conversation = achar(v.conversations, p.phone, p.conv?.id) ?? { id: uid('cv_'), contactName: p.nome, phone: p.phone, messages: [], stage: 'qualificado', summary: '', interest: '', autopilot: true, unread: 0, updatedAt: nowISO(agora), needsHuman: false, channel: 'whatsapp' };
      upsertConversation(d, { ...c, messages: [...c.messages, { id: uid('m_'), from: 'agente', text: base.texto, at: nowISO(agora) }], updatedAt: nowISO(agora), ...(p.pergunta ? { pergunta: p.pergunta } : {}) });
      d.avisosJoe = [{ ...base, estado: 'enviado' as const }, ...avisos(d).filter((x) => x.id !== p.id)].slice(0, 200);
    });
    return 'enviado';
  }

  let rodando = false;
  async function tique(agora = new Date()): Promise<{ enviados: number; toques: number }> {
    const n = { enviados: 0, toques: 0 };
    if (rodando || config.cliente?.ativo?.() === false || (config.agentes && !config.agentes.includes('joe'))) return n;
    const la = relogioDaEmpresa(view(readState(db).data ?? {}).company, agora), h = la.getHours(); // a hora de onde a empresa fica
    if (h < 8 || h >= 20) return n;
    rodando = true;
    const conta = (e: AvisoJoe['estado'] | null) => { if (e === 'enviado') n.enviados++; if (e === 'toque') n.toques++; };
    try {
      await modelos.vigiar(agora.getTime());
      const d = readState(db).data; if (!d) return n;
      // ficou no meio do caminho (o servidor caiu enviando): não se sabe se saiu, então quem decide é o dono
      const presos = avisos(d).filter((a) => a.estado === 'enviando' && agora.getTime() - Date.parse(a.em) > 5 * 60_000);
      for (const a of presos) porAviso({ ...a, estado: 'toque', motivo: 'Não sei se esta saiu. Confira a conversa antes de mandar.' });
      const v = view(d), r = lerRotina(d.rotinaJoe), empresa = v.company.tradeName || v.company.name || '', hoje = toYMD(la);

      if (r.lembrar) for (const e of v.events) {
        if (!precisaLembrar(e, la)) continue;
        const conv = achar(v.conversations, e.phone ?? '', e.conversationId); if (!conv && !e.phone) continue;
        const nome = e.contactName || conv?.contactName || 'cliente';
        conta(await mandar({ id: `horario:${e.id}:${e.start}`, ref: e.id, tipo: 'horario', nome, phone: e.phone || conv?.phone || '', conv, modelo: 'joe_lembrete_horario', campos: camposDoHorario(nome, empresa, e.start), pergunta: { tipo: 'presenca', ref: e.start } }, agora));
        mutateState(db, (x) => { x.events = ((x.events ?? []) as CalendarEvent[]).map((y) => (y.id === e.id ? { ...y, lembradoEm: nowISO(agora) } : y)); });
      }

      // abriu vaga: um por vez, para não oferecer o mesmo horário a duas pessoas
      const espera = ((d.esperaAgenda ?? []) as EsperaAgenda[]).filter((x) => !x.data || x.data >= hoje);
      const oferecidas = espera.some((x) => x.avisadoEm && agora.getTime() - Date.parse(x.avisadoEm) < 3 * H);
      if (r.lembrar && !oferecidas) for (const x of [...espera].sort((a, b) => a.criadoEm.localeCompare(b.criadoEm))) {
        if (x.avisadoEm) continue;
        const vaga = vagaPara(x, v.company, v.events, la); if (!vaga) continue;
        const conv = achar(v.conversations, x.phone, x.convId);
        conta(await mandar({ id: `vaga:${x.id}`, ref: x.id, tipo: 'vaga', nome: x.nome, phone: x.phone, conv, modelo: 'joe_vaga_abriu', campos: camposDoHorario(x.nome, empresa, vaga), pergunta: { tipo: 'vaga', ref: vaga } }, agora));
        mutateState(db, (y) => { y.esperaAgenda = ((y.esperaAgenda ?? []) as EsperaAgenda[]).map((z) => (z.id === x.id ? { ...z, avisadoEm: nowISO(agora) } : z)); });
        break;
      }

      // cobrança: de segunda a sábado, das 9h às 18h, uma por pessoa por dia
      if (r.cobrar && la.getDay() !== 0 && h >= 9 && h < 18) {
        const falei: string[] = [];
        for (const c of [...cobrancas(d)].sort((a, b) => a.due.localeCompare(b.due))) {
          const e = etapaDaCobranca(c, hoje, r); if (e === null || !c.phone || falei.some((p) => samePhone(p, c.phone))) continue;
          falei.push(c.phone);
          const venceu = c.due < hoje;
          const st = await mandar({ id: `cobranca:${c.id}:${e}`, ref: c.id, tipo: 'cobranca', nome: c.customer, phone: c.phone, conv: achar(v.conversations, c.phone), modelo: venceu ? 'joe_pagamento_aberto' : 'joe_vencimento', campos: camposDaCobranca(c, empresa) }, agora);
          conta(st);
          mutateState(db, (x) => {
            x.charges = cobrancas(x).map((y) => (y.id === c.id ? { ...y, etapas: [...(y.etapas ?? []), e], lembretes: [...(y.lembretes ?? []), nowISO(agora)], ...(venceu && y.status === 'aberta' ? { status: 'atrasada' as const } : {}), ...(e === 15 ? { pausada: true } : {}) } : y));
            if (e === 15) addActivity(x, 'joe', `Já avisei ${c.customer} 15 dias depois do vencimento. Parei de cobrar: agora é melhor você falar.`, '#/agente/joe');
          });
        }
      }

      // volta em quem pediu ("me chama dia 10") e a última tentativa de quem sumiu (3 dias depois)
      if (h >= 9) for (const c of v.conversations) {
        if (c.channel === 'simulacao' || !c.autopilot) continue;
        const nome = c.contactName, assunto = campo(c.retorno?.motivo || c.interest, 'o seu atendimento');
        if (c.retorno && c.retorno.data <= hoje) {
          conta(await mandar({ id: `retorno:${c.id}:${c.retorno.data}`, ref: c.id, tipo: 'retorno', nome, phone: c.phone, conv: c, modelo: 'joe_retorno', campos: [campo(nome.replace(/^\+?\d.*/, '').split(' ')[0], 'tudo bem'), campo(empresa, 'nossa empresa'), assunto] }, agora));
          mutateState(db, (x) => { const y = findConversation(x, c.id); if (!y) return false; upsertConversation(x, { ...y, retorno: undefined }); });
          continue;
        }
        if (r.vezes < 3 || !canaisJoe(deps).retomar || c.retorno || c.needsHuman || !c.interest || (c.stage !== 'novo' && c.stage !== 'qualificado')) continue;
        const msgs = c.messages.filter((m) => m.from !== 'sistema'), cli = [...msgs].reverse().find((m) => m.from === 'cliente');
        const t = cli ? agora.getTime() - Date.parse(cli.at) : 0;
        if (cli && avisos(readState(db).data ?? {}).some((a) => a.tipo === 'retorno' && a.ref === c.id && a.em > cli.at)) continue; // já voltou a falar depois da última resposta
        if (!cli || msgs.at(-1)?.from === 'cliente' || t < 72 * H || t > 240 * H) continue;
        conta(await mandar({ id: `sumiu:${c.id}:${cli.at}`, ref: c.id, tipo: 'retorno', nome, phone: c.phone, conv: c, modelo: 'joe_retorno', campos: [campo(nome.replace(/^\+?\d.*/, '').split(' ')[0], 'tudo bem'), campo(empresa, 'nossa empresa'), assunto] }, agora));
      }
      if (n.toques) void notificar(deps, n.toques === 1 ? 'O Joe deixou uma mensagem pronta' : `O Joe deixou ${n.toques} mensagens prontas`, 'Toque para mandar pelo seu WhatsApp.', '#/agente/joe');
    } catch (e) { log('rotina', `Rotina do Joe: ${(e as Error).message}`); } finally { rodando = false; }
    return n;
  }

  /** o cliente respondeu ao lembrete com um "sim": vale mesmo sem a inteligência ligada */
  function aoReceber(convId: string, texto: string) {
    const c = findConversation(readState(db).data ?? {}, convId);
    if (c?.pergunta?.tipo !== 'presenca' || !disseSim(texto)) return;
    const ref = c.pergunta.ref; let achou = false;
    mutateState(db, (d) => {
      const l = (d.events ?? []) as CalendarEvent[], e = l.find((x) => x.start === ref && x.status === 'confirmado' && (x.conversationId === convId || (!!x.phone && samePhone(x.phone, c.phone))));
      if (!e) return false;
      achou = true; d.events = l.map((x) => (x.id === e.id ? { ...x, presenca: 'confirmada' as const } : x));
      const y = findConversation(d, convId); if (y) upsertConversation(d, { ...y, pergunta: undefined });
      addActivity(d, 'joe', `${c.contactName} confirmou presença: ${quandoTexto(ref)}.`, '#/agente/joe');
    });
    if (achou && !config.anthropic.key && c.autopilot) void (async () => {
      const t = `Confirmado! Esperamos você ${fmtDate(ref.slice(0, 10), { weekday: true })}, às ${ref.slice(11, 16)}.`, r = await atendimento.canal(c.channel)?.enviarTexto(c, t);
      if (r?.ok) mutateState(db, (d) => { const y = findConversation(d, convId); if (!y) return false; upsertConversation(d, { ...y, messages: [...y.messages, { id: uid('m_'), from: 'agente', text: t, at: nowISO() }] }); });
    })();
  }
  /** o dono escolheu a pessoa e tocou em mandar: sai na hora. Uma vez por dia para a mesma pessoa e assunto. */
  async function mandarAgora(b: { tipo?: unknown; nome?: unknown; phone?: unknown; convId?: unknown; ref?: unknown; texto?: unknown; assunto?: unknown; valor?: unknown; vence?: unknown; link?: unknown }, agora = new Date()): Promise<{ estado: AvisoJoe['estado'] | 'repetido'; texto: string; motivo?: string; id: string }> {
    const S = (v: unknown, n: number) => String(v ?? '').replace(/\p{Cc}+/gu, (x) => (x.includes('\n') ? '\n' : ' ')).trim().slice(0, n);
    const tipo = (['retorno', 'cobranca', 'avaliacao'] as const).find((t) => t === b.tipo), phone = normPhone(S(b.phone, 20)), nome = S(b.nome, 60) || 'Cliente', texto = S(b.texto, 900);
    const d = readState(db).data ?? {}, v = view(d), conv = achar(v.conversations, phone, S(b.convId, 60)), empresa = v.company.tradeName || v.company.name || '', hoje = toYMD(agora);
    if (!tipo || texto.length < 5) throw new HttpError(400, 'Faltou a mensagem.');
    if (!conv && !/^\d{12,13}$/.test(phone)) throw new HttpError(400, 'Confira o número: DDD e mais 8 ou 9 números.');
    const ref = S(b.ref, 60) || conv?.id || phone, id = `agora:${tipo}:${ref}:${hoje}`, ja = avisos(d).find((a) => a.id === id);
    if (ja && ja.estado !== 'toque') return { estado: 'repetido', texto: ja.texto, motivo: 'Já mandei hoje.', id };
    if (ja) mutateState(db, (x) => { x.avisosJoe = avisos(x).filter((a) => a.id !== id); }); // estava esperando um toque: tenta mandar de novo
    const primeiro = campo(nome.replace(/^\+?\d.*/, '').split(' ')[0], 'tudo bem'), emp = campo(empresa, 'nossa empresa'), vence = /^\d{4}-\d{2}-\d{2}$/.test(S(b.vence, 10)) ? S(b.vence, 10) : hoje;
    const [modelo, campos]: [ModeloId, string[]] = tipo === 'retorno' ? ['joe_retorno', [primeiro, emp, campo(S(b.assunto, 60), 'o seu atendimento')]]
      : tipo === 'avaliacao' ? ['joe_avaliacao', [primeiro, emp, S(b.link, 200)]]
      : [vence < hoje ? 'joe_pagamento_aberto' : 'joe_vencimento', camposDaCobranca({ customer: nome, amount: Number(b.valor) || 0, description: S(b.assunto, 60), due: vence } as import('../src/store/types').Charge, empresa)];
    const estado = await mandar({ id, ref, tipo, nome, phone: phone || conv?.phone || '', conv, modelo, campos, texto }, agora), feito = avisos(readState(db).data ?? {}).find((a) => a.id === id);
    return { estado: estado ?? 'falhou', texto: feito?.texto ?? texto, ...(feito?.motivo ? { motivo: feito.motivo } : {}), id };
  }
  return { tique, aoReceber, mandarAgora };
}
const cobrancas = (d: Doc) => (d.charges ?? []) as import('../src/store/types').Charge[];
