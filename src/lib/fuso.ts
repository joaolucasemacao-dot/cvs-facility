// O Brasil tem mais de um horário. O servidor é um só: a hora da empresa vem do estado dela.
const FUSOS: Record<string, string> = { AC: 'America/Rio_Branco', AM: 'America/Manaus', RO: 'America/Porto_Velho', RR: 'America/Boa_Vista', MT: 'America/Cuiaba', MS: 'America/Campo_Grande' };
/** fuso da empresa, ou vazio quando vale o do servidor (horário de Brasília) */
export const fusoDaUf = (uf: unknown): string => FUSOS[String(uf ?? '').trim().toUpperCase()] ?? '';

/** O relógio da parede da empresa: uma data em que getHours(), getDate() e afins já dão a hora DE LÁ.
 *  Serve só para ler e comparar com a agenda; nunca para guardar "quando aconteceu". */
export function relogioDaEmpresa(empresa: { uf?: unknown } | undefined, agora = new Date()): Date {
  const fuso = fusoDaUf(empresa?.uf); if (!fuso) return agora;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: fuso, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(agora).map((x) => [x.type, Number(x.value)]));
  return new Date(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, agora.getMilliseconds());
}
/** o contrário: uma hora da agenda da empresa ("2027-01-10T15:00" já lida no relógio do servidor) vira o instante de verdade */
export function instanteDaAgenda(empresa: { uf?: unknown } | undefined, naParede: Date): Date {
  return new Date(naParede.getTime() + (naParede.getTime() - relogioDaEmpresa(empresa, naParede).getTime()));
}
