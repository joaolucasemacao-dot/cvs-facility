// A conta do "Meu resultado", usada no início e na tela dela (fica fora da tela para o início não precisar baixar o site inteiro).
import { toYMD } from '../lib/dates';
import { doMes, economizado, mesAnterior, tempoPoupado } from '../lib/resultado';
import { useApp } from '../store/store';

export function useResultado() {
  const conversations = useApp((s) => s.conversations), posts = useApp((s) => s.posts), invoices = useApp((s) => s.invoices), economias = useApp((s) => s.economias), guardado = useApp((s) => s.joeGuardado);
  const mes = toYMD(new Date()).slice(0, 7);
  return { mes, economias, agora: doMes({ conversations, guardado }, mes), antes: doMes({ conversations, guardado }, mesAnterior(mes)), ...economizado(economias), calc: (emails = 0) => tempoPoupado({ conversations, posts, invoices, emails, guardado }, mes) };
}
