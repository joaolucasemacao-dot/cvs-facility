// O anúncio que mais viralizou da busca, por que, e o roteiro para a pessoa gravar o dela com o mesmo princípio. Puro: app, servidor e testes.
// A Meta não mostra vendas nem gasto no Brasil: "viralizar" aqui é lugar na busca, tempo no ar e número de versões, e a tela diz isso.
import { gente, lerAnuncio, tempoNoAr, type AnuncioVisto, type Empresa } from './espiao.ts';

export interface Cena { tempo: string; faz: string; fala: string }
export interface Campeao { a: AnuncioVisto; porque: string[]; roteiro: Cena[]; texto: string }

/** quanto viralizou: o lugar na busca vale mais, depois versões e tempo. Anúncio em teste só ganha se não houver outro. */
const forca = (a: AnuncioVisto) => a.nota + (a.sinal === 'forte' ? 30 : a.sinal === 'bom' ? 12 : 0) + (a.lugar ? Math.max(0, 12 - a.lugar) : 0) + Math.min(10, Math.log10(a.alcance + 1) * 2);
export const maisViral = (l: AnuncioVisto[]): AnuncioVisto | undefined => [...l].sort((a, b) => forca(b) - forca(a))[0];
/** só os fatos medidos, em frases de gente */
export function provas(a: AnuncioVisto): string[] {
  const l: string[] = [];
  if (a.lugar) l.push(a.lugar === 1 ? 'É o mais visto de todos nesta busca.' : a.lugar <= 10 ? `É o ${a.lugar}º mais visto desta busca.` : '');
  if (a.alcance >= 1000) l.push(`Já alcançou ${gente(a.alcance)}${/ mi$/.test(gente(a.alcance)) ? ' de' : ''} pessoas.`);
  if (a.dias >= 21) l.push(`Está no ar há ${tempoNoAr(a.dias)}: ninguém paga tanto tempo por um anúncio que não dá retorno.`);
  if (a.versoes >= 2) l.push(`A empresa já fez ${a.versoes} versões dele: só se repete o que está funcionando.`);
  return l.filter(Boolean);
}
const min = (s: string) => (/^\p{Lu}\p{Ll}/u.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
/** roteiro de 15 a 20 segundos, para gravar com o celular. Só usa o que a empresa informou. */
export function roteiroDe(e: Empresa, tema: string, texto = ''): { roteiro: Cena[]; texto: string } {
  // assunto que não é um produto: cada um tem a sua abertura ("você procura dúvida?" não faz sentido)
  const q0 = e.nome || 'a minha empresa', oQue = min(e.vende || 'o meu trabalho').slice(0, 60), livre = (abre: string, meio: string, prova: string): { roteiro: Cena[]; texto: string } => ({
    roteiro: [{ tempo: '0 a 3 s', faz: 'Apareça você, bem perto da câmera. Sem dizer "oi" antes.', fala: abre }, { tempo: '3 a 10 s', faz: 'Mostre o que você está explicando.', fala: meio }, { tempo: '10 a 16 s', faz: 'Mostre um trabalho seu, com a câmera parada.', fala: prova }, { tempo: '16 a 20 s', faz: 'Aponte para baixo, onde fica o botão.', fala: 'Toque no botão e me chame no WhatsApp.' }],
    texto: `${abre}\n${prova}\nToque no botão e chame no WhatsApp.` });
  const t0 = tema.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (/^(uma )?(duvida|pergunta)/.test(t0)) return livre('Todo cliente me faz esta pergunta.', '[Diga a pergunta e responda em uma frase, do jeito que você fala no dia a dia]', `Aqui na ${q0} a gente explica antes de começar.`);
  if (/^(por ?que|motivos?)\b/.test(t0)) return livre(`Antes de escolher ${oQue === 'o meu trabalho' ? 'com quem fechar' : `onde contratar ${oQue}`}, olhe isto.`, '[Diga uma coisa que só você faz, e mostre ela acontecendo]', `Na ${q0} você acompanha cada passo.`);
  if (/^como\b/.test(t0)) return livre('Olha como funciona, do começo ao fim.', '[Diga os três passos, um por vez, enquanto mostra cada um]', `É assim que a ${q0} trabalha.`);
  if (/^(uma |a )?novidade/.test(t0)) return livre(`Tem novidade na ${q0}.`, '[Diga o que é em uma frase e mostre de perto]', 'Quer saber se serve para você?');
  const v = min(tema || e.vende || 'o que você faz').slice(0, 60), q = e.nome || 'a sua empresa', onde = e.cidade ? ` em ${e.cidade}` : '', pergunta = /\?/.test(texto.slice(0, 160)) || !texto;
  return {
    roteiro: [
      { tempo: '0 a 3 s', faz: 'Mostre o resultado pronto, bem de perto. Sem dizer "oi" antes.', fala: pergunta ? `Você está procurando ${v}${onde}?` : `Olha como fica ${v} quando é bem feito.` },
      { tempo: '3 a 8 s', faz: 'Mostre o trabalho acontecendo, com a câmera parada.', fala: `Aqui na ${q} a gente cuida de tudo e explica cada passo.` },
      { tempo: '8 a 14 s', faz: 'Apareça você, olhando para a câmera, com luz de janela.', fala: 'Você tira as suas dúvidas antes e só depois decide.' },
      { tempo: '14 a 18 s', faz: 'Aponte para baixo, onde fica o botão.', fala: 'Toque no botão e me chame no WhatsApp.' },
    ],
    texto: `Procurando ${v}${onde}?\nA ${q} explica tudo antes, sem compromisso de fechar.\nToque no botão e chame no WhatsApp.`,
  };
}
export function campeaoDe(l: AnuncioVisto[], e: Empresa, tema: string): Campeao | undefined {
  const a = maisViral(l); if (!a) return undefined;
  const t = [a.titulo, a.texto].filter(Boolean).join('\n'), lido = lerAnuncio(t || 'Anúncio', e);
  return { a, porque: [...provas(a), ...lido.porque].slice(0, 5), ...roteiroDe(e, tema, t) };
}
export const roteiroEmTexto = (c: Pick<Campeao, 'roteiro' | 'texto'>) => `ROTEIRO\n${c.roteiro.map((x) => `${x.tempo}\nMostre: ${x.faz}\nFale: ${x.fala}`).join('\n\n')}\n\nTEXTO DO ANÚNCIO\n${c.texto}`;
/** o que entra no banco: textos curtos, no máximo 6 cenas */
export function lerRoteiro(v: unknown): Cena[] {
  const s = (x: unknown, n: number) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
  return (Array.isArray(v) ? v : []).slice(0, 6).map((c) => ({ tempo: s((c as Cena)?.tempo, 20), faz: s((c as Cena)?.faz, 220), fala: s((c as Cena)?.fala, 260) })).filter((c) => c.faz || c.fala);
}
