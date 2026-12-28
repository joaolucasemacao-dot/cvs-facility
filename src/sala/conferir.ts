// Os doze testes de uma conversa, decididos pelo que foi medido nela. O que não foi medido aparece como não medido.
import type { Relatorio, Resumo } from './relatorio';

export type Veredito = 'passou' | 'atencao' | 'falhou' | 'sem_medida';
export interface Item { nome: string; veredito: Veredito; valor: string; regra: string }

const ms = (r: Resumo) => `${Math.round(r.meio).toLocaleString('pt-BR')} ms no meio, ${r.pior.toLocaleString('pt-BR')} ms no pior de cada dez (${r.n} ${r.n === 1 ? 'vez' : 'vezes'})`;
const s = (v: number) => `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} s`;
const n = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

export function conferir(r: Relatorio, sim: { contexto?: boolean; portugues?: boolean }): Item[] {
  const corte = r.corteVoz ?? r.corteBotao, volta = r.voltaForcada ?? r.volta?.meio ?? null, deuPessoa = (v?: boolean): Veredito => (v === undefined ? 'sem_medida' : v ? 'passou' : 'falhou');
  return [
    { nome: 'Conexão de áudio', regra: 'O som dela chega e o meu microfone funciona, com até 2% de perda.', veredito: r.primeiraFala === null || !r.microfone ? 'falhou' : !r.perda ? 'atencao' : r.perda.pior <= 2 && (r.tapado?.pior ?? 0) <= 3 ? 'passou' : 'atencao',
      valor: r.primeiraFala === null ? 'Nenhum som dela chegou' : `${r.microfone ? '' : 'Microfone não abriu. '}${r.perda ? `Perda ${n(r.perda.meio)}%, som remendado ${n(r.tapado?.meio ?? 0)}%` : 'Som chegou; o navegador não informa a perda'}` },
    { nome: 'Conexão de vídeo', regra: 'Pelo menos 20 quadros por segundo, sem travar mais de 1 segundo ao todo.', veredito: r.abriu === null ? 'falhou' : !r.quadros ? 'sem_medida' : r.quadros.meio >= 20 && r.travou <= 1 ? 'passou' : r.quadros.meio >= 12 ? 'atencao' : 'falhou', valor: r.abriu === null ? 'A imagem não apareceu' : r.quadros ? `${r.largura}×${r.altura}, ${r.quadros.meio} quadros por segundo, ${n(r.travou)} s travado` : 'Conversa curta demais' },
    { nome: 'Sincronia do som com a imagem', regra: 'A imagem até 45 ms depois ou 125 ms antes do som: fora disso as pessoas notam (ITU-R BT.1359).', veredito: !r.sincronia ? 'sem_medida' : r.sincronia.meio >= -125 && r.sincronia.meio <= 45 ? 'passou' : Math.abs(r.sincronia.meio) <= 200 ? 'atencao' : 'falhou', valor: r.sincronia ? `Imagem ${Math.round(Math.abs(r.sincronia.meio))} ms ${r.sincronia.meio >= 0 ? 'depois' : 'antes'} do som, pela espera de cada um neste aparelho` : 'Conversa curta demais, ou o navegador não informa' },
    { nome: 'Interrupção', regra: 'Ela se cala em até 700 ms depois que eu entro por cima.', veredito: !corte ? 'sem_medida' : corte.meio <= 700 ? 'passou' : corte.meio <= 1200 ? 'atencao' : 'falhou', valor: corte ? `${r.corteVoz ? 'Pela voz' : 'Pelo botão'}: ${ms(corte)}` : 'Fale por cima dela para medir' },
    { nome: 'Escuta enquanto fala', regra: 'Ela me ouve e reage mesmo no meio da própria fala.', veredito: r.corteVoz ? 'passou' : 'sem_medida', valor: r.juntos ? `${n(r.juntos)} s com os dois falando${r.corteVoz ? '; ela percebeu e parou' : ''}` : 'Ninguém falou por cima' },
    { nome: 'Tempo de resposta', regra: 'Do fim da minha voz ao primeiro som dela: bom até 1,2 s, aceitável até 2,5 s.', veredito: !r.resposta ? 'sem_medida' : r.resposta.meio <= 1200 ? 'passou' : r.resposta.meio <= 2500 ? 'atencao' : 'falhou', valor: r.resposta ? ms(r.resposta) : 'Nenhuma resposta depois de uma fala minha' },
    { nome: 'Reconexão', regra: 'A conversa volta sozinha em até 8 segundos.', veredito: volta === null ? (r.quedas ? 'falhou' : 'sem_medida') : volta <= 8000 ? 'passou' : 'atencao', valor: volta === null ? (r.quedas ? 'Caiu e não voltou' : 'A conexão não caiu. Use “Derrubar a conexão” em Ajustes') : `Voltou em ${s(volta)}` },
    { nome: 'Conversa longa', regra: 'Dez minutos sem erro.', veredito: r.segundos >= 600 && !r.erro ? 'passou' : 'sem_medida', valor: `${Math.floor(r.segundos / 60)} min ${r.segundos % 60} s, ${r.minhas + r.dela} falas` },
    { nome: 'Memória do contexto', regra: 'Você responde: ela usou algo que você contou antes?', veredito: deuPessoa(sim.contexto), valor: sim.contexto === undefined ? 'Falta a sua resposta' : sim.contexto ? 'Lembrou' : 'Não lembrou' },
    { nome: 'Celular', regra: 'O teste foi feito num celular ou tablet.', veredito: r.celular && r.abriu !== null ? 'passou' : 'sem_medida', valor: r.celular ? 'Feito em tela de toque' : 'Feito num computador' },
    { nome: 'Português do Brasil', regra: 'Você responde: ela entendeu e falou bem?', veredito: r.motor === 'nuance' ? 'falhou' : deuPessoa(sim.portugues), valor: r.motor === 'nuance' ? 'A Nuance ainda não oferece português' : sim.portugues === undefined ? 'Falta a sua resposta' : sim.portugues ? 'Sim' : 'Não' },
    { nome: 'Erros e encerramento', regra: 'Nenhum erro, e a chamada fecha quando eu mando.', veredito: r.erro ? 'falhou' : 'passou', valor: r.erro ?? 'Encerrou sem erro' },
  ];
}
