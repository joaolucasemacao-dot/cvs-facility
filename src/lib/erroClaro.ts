// Nenhuma frase técnica em inglês chega à pessoa: o que o navegador diz vira uma orientação curta.
const REDE = /failed to fetch|networkerror|load failed|network request failed|err_(internet|network|connection)|dynamically imported|importing a module script|the internet connection/i;
const DEMOROU = /aborted|timed? ?out|timeout/i;
const CHEIO = /quota|no space|storage.*full/i;
const PERMISSAO = /permission denied|notallowed|not allowed by the user agent/i;
const TECNICO = /cannot (read|set|access|destructure|convert)|is not (a function|defined|iterable|an object|a constructor|valid json)|undefined|unexpected (token|end|identifier)|json\.parse|\b(type|syntax|range|reference)error\b|null is not|invalid (time|date|array|string|argument)|maximum call stack|failed to execute|the (operation|object|request) /i;
export function erroClaro(t: unknown): string {
  const m = String(t instanceof Error ? t.message : t ?? '').trim();
  if (!m || m === '[object Object]') return 'Não deu certo agora. Tente de novo.';
  if (REDE.test(m)) return 'A internet falhou no meio. Confira a conexão e tente de novo.';
  if (PERMISSAO.test(m)) return 'O celular não deu permissão. Libere nos ajustes do navegador e tente de novo.';
  if (CHEIO.test(m)) return 'O celular está sem espaço. Libere um pouco e tente de novo.';
  if (DEMOROU.test(m) && !/[áãçéêíóõú]/i.test(m)) return 'Demorou demais e eu parei. Tente de novo.';
  if (TECNICO.test(m)) { console.warn('erro técnico:', m); return 'Algo deu errado aqui. Tente de novo; se repetir, feche e abra o app.'; }
  return m;
}
