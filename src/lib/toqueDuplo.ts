/** Quem toca duas vezes seguidas num botão principal faz a ação uma vez só: não cria nota, cobrança ou vaga em dobro,
 *  nem aperta sem querer o que apareceu embaixo quando a folha fechou. */
export const JANELA_MS = 400;
interface Toque { t: number; x: number; y: number }
export const ehRepetido = (antes: Toque | null, agora: Toque) => !!antes && agora.t - antes.t < JANELA_MS && Math.abs(agora.x - antes.x) < 14 && Math.abs(agora.y - antes.y) < 14;
export function protegerToqueDuplo(alvo: Document = document) {
  let ultimo: Toque | null = null;
  alvo.addEventListener('click', (e) => {
    if (!e.isTrusted || (!e.clientX && !e.clientY)) return; // teclado e cliques do próprio app passam
    const agora = { t: e.timeStamp, x: e.clientX, y: e.clientY };
    if (ehRepetido(ultimo, agora)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    ultimo = (e.target as Element | null)?.closest?.('.btn.primary,.btn.agent,.btn.white,.btn.danger') ? agora : null;
  }, true);
}
