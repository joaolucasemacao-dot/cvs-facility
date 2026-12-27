// Entrada em reuniões de outras plataformas.
//
// Nenhuma das três grandes oferece hoje um jeito oficial e simples de um programa entrar falando e aparecendo:
//  - Google Meet: a Media API está sendo desligada e não aceita novos cadastros;
//  - Zoom: o SDK só entra se uma pessoa que autorizou o aplicativo estiver presente na chamada;
//  - Teams: exige um robô de mídia em servidor Windows no Azure, ou o Azure Communication Services.
// Por isso a entrada automática passa por uma "ponte" contratada ou hospedada pelo dono do sistema, que leva a página
// do clone (sala.html) para dentro da chamada como câmera e microfone. Sem ponte, o caminho é a Sala CVS ou o modo
// assistido, em que uma pessoa da reunião compartilha a aba do clone. O sistema nunca diz que entrou sem ter entrado.
import { HttpError } from '../http.ts';

export type Plataforma = 'cvs' | 'meet' | 'zoom' | 'teams' | 'outra';
export const NOMES: Record<Plataforma, string> = { cvs: 'Sala CVS', meet: 'Google Meet', zoom: 'Zoom', teams: 'Microsoft Teams', outra: 'outra plataforma' };

export function lerLink(texto: string, plataforma?: string): { plataforma: Plataforma; link: string } {
  const t = texto.trim();
  if (!t) return { plataforma: (['meet', 'zoom', 'teams'] as const).find((p) => p === plataforma) ?? 'cvs', link: '' };
  let u: URL;
  try { u = new URL(t); } catch { throw new HttpError(400, 'O link da reunião não é válido.'); }
  if (u.protocol !== 'https:') throw new HttpError(400, 'O link da reunião precisa começar com https://.');
  const h = u.hostname.toLowerCase(), de = (d: string) => h === d || h.endsWith(`.${d}`);
  if (h === 'meet.google.com' && /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(u.pathname)) return { plataforma: 'meet', link: u.href };
  if ((de('zoom.us') || de('zoom.com')) && /^\/(j|my|w|wc\/join)\/[\w.-]+/.test(u.pathname)) return { plataforma: 'zoom', link: u.href };
  if ((h === 'teams.microsoft.com' || h === 'teams.live.com' || de('teams.microsoft.us')) && /^\/(l\/meetup-join|meet)\//.test(u.pathname)) return { plataforma: 'teams', link: u.href };
  return { plataforma: 'outra', link: u.href };
}

export interface Provedor { tipo: 'attendee' | 'recall'; url: string; chave: string; plataformas: Plataforma[] }

/** ponte: entra sozinho · assistida: alguém da reunião abre a aba do clone · sala: na própria Sala CVS · nenhuma: não dá */
export type Forma = 'sala' | 'ponte' | 'assistida' | 'nenhuma';

export class Pontes {
  provedor: Provedor | null;
  buscar: typeof fetch;
  constructor(provedor: Provedor | null, buscar: typeof fetch = fetch) { this.provedor = provedor; this.buscar = buscar; }

  forma(p: Plataforma): Forma {
    if (p === 'cvs') return 'sala';
    if (this.provedor?.plataformas.includes(p)) return 'ponte';
    return p === 'outra' ? 'nenhuma' : 'assistida';
  }

  limite(p: Plataforma): string {
    if (p === 'outra') return 'Não reconheci esse link como Google Meet, Zoom ou Teams. Use a Sala CVS: eu crio o link e você manda para os participantes.';
    return `A entrada automática no ${NOMES[p]} depende de um serviço de ponte, que ainda não foi ligado. Dá para usar a Sala CVS, ou alguém que já esteja na reunião abre a aba do clone e compartilha.`;
  }

  resumo() {
    return (['cvs', 'meet', 'zoom', 'teams'] as const).map((p) => ({ plataforma: p, nome: NOMES[p], forma: this.forma(p), limite: this.forma(p) === 'assistida' ? this.limite(p) : null }));
  }

  private async pedir(caminho: string, metodo: string, corpo?: unknown): Promise<Record<string, unknown>> {
    const p = this.provedor!;
    const r = await this.buscar(p.url.replace(/\/$/, '') + caminho, {
      method: metodo, signal: AbortSignal.timeout(20_000), headers: { Authorization: `Token ${p.chave}`, 'Content-Type': 'application/json' }, ...(corpo ? { body: JSON.stringify(corpo) } : {}),
    });
    const texto = await r.text();
    if (!r.ok) throw new Error(`a ponte respondeu ${r.status}`);
    return texto ? JSON.parse(texto) as Record<string, unknown> : {};
  }

  /** Pede à ponte que entre na chamada levando a página do clone. Devolve a identificação dela. */
  async entrar(d: { plataforma: Plataforma; link: string; nome: string; pagina: string }): Promise<string> {
    if (!this.provedor) throw new Error('nenhuma ponte ligada');
    const r = this.provedor.tipo === 'attendee'
      ? await this.pedir('/api/v1/bots', 'POST', { meeting_url: d.link, bot_name: d.nome, voice_agent_settings: { url: d.pagina } })
      : await this.pedir('/api/v1/bot/', 'POST', { meeting_url: d.link, bot_name: d.nome, output_media: { camera: { kind: 'webpage', config: { url: d.pagina } } }, variant: { zoom: 'web_4_core', google_meet: 'web_4_core', microsoft_teams: 'web_4_core' } });
    if (!r.id) throw new Error('a ponte não confirmou a entrada');
    return String(r.id);
  }

  async sair(ponte: string): Promise<void> {
    if (!this.provedor || !/^[\w-]{4,80}$/.test(ponte)) return;
    await this.pedir(this.provedor.tipo === 'attendee' ? `/api/v1/bots/${ponte}/leave` : `/api/v1/bot/${ponte}/leave_call/`, 'POST', {});
  }
}
