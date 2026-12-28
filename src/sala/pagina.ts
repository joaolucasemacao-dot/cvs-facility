// Página da sala: convidado (só o link), ponte (dentro de Meet, Zoom ou Teams) e modo assistido. Sem React, para abrir
// rápido em celular antigo. O programa de vídeo só é baixado depois que a pessoa toca em entrar.
import './pagina.css';
import type { Entrada, Estado, Sala } from './sala';

const raiz = document.getElementById('sala')!;
const el = <K extends keyof HTMLElementTagNameMap>(t: K, classe = '', texto = ''): HTMLElementTagNameMap[K] => { const e = document.createElement(t); if (classe) e.className = classe; if (texto) e.textContent = texto; return e; };
const botao = (texto: string, classe: string, ao: () => void) => { const b = el('button', `b ${classe}`, texto); b.type = 'button'; b.onclick = ao; return b; };
const hora = (t: number) => new Date(t).toLocaleString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit' });

interface Convite { personagem?: boolean; minutos?: number; titulo: string; inicio: number; fim: number; estado: string; clone: string; entrada: Entrada | null }
const chave = location.hash.slice(1);
const p = new URLSearchParams(chave);

/** as mensagens do programa de vídeo vêm em inglês e não ajudam ninguém */
const motivo = (e: unknown) => (/[ãçéõáíúê]|reunião/i.test((e as Error).message) ? (e as Error).message : 'O vídeo não abriu. Confira a internet; algumas redes de empresa bloqueiam chamadas de vídeo.');
/** o mesmo aparelho volta para a mesma conversa quando a internet cai; não identifica a pessoa em outro lugar */
function aparelho(): string {
  try { const antes = localStorage.getItem('sala-aparelho'); if (antes && /^[\w-]{8,40}$/.test(antes)) return antes; const novo = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('sala-aparelho', novo); return novo; } catch { return unico; }
}
const unico = Math.random().toString(36).slice(2, 12).padEnd(10, '0');
async function convite(nome?: string): Promise<Convite> {
  let r: Response;
  try { r = await fetch(`./api/gemeo/convite/${encodeURIComponent(chave)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(nome ? { nome, aparelho: aparelho() } : {}) }); } catch { throw new Error('Sem conexão. Confira a internet e tente de novo.'); }
  const d = await r.json().catch(() => ({})) as Convite & { mensagem?: string };
  if (!r.ok) throw new Error(d.mensagem || 'Não consegui abrir este convite.');
  return d;
}

function tela(t: { titulo: string; texto: string; erro?: boolean }, ...resto: HTMLElement[]) {
  const c = el('section', 'entrada');
  c.append(el('h1', '', t.titulo), el('p', t.erro ? 'erro' : '', t.texto), ...resto);
  raiz.replaceChildren(c);
}

/** o palco com o clone; devolve o que a página precisa para mexer nele */
function palco(cheio = false) {
  const area = el('div', `palco${cheio ? ' cheio' : ''}`), video = el('video'), avisos = el('div', 'aviso'), estado = el('span', 'selo'), cameras = el('div', 'cameras'), centro = el('div', 'centro');
  video.autoplay = true; video.playsInline = true; estado.setAttribute('role', 'status');
  area.append(video, cameras, avisos, centro); avisos.append(estado); centro.append(el('span', 'gira'), el('p', '', 'Entrando na sala…'));
  const mostrar = (...x: HTMLElement[]) => { centro.replaceChildren(...x); centro.hidden = !x.length; centro.style.display = x.length ? '' : 'none'; };
  const aoEstado = (e: Estado, motivo?: string) => {
    estado.className = `selo${e === 'voltando' ? ' voltando' : e === 'caiu' ? ' mau' : ''}`;
    estado.textContent = e === 'ligada' ? '' : e === 'voltando' ? 'A internet oscilou. Voltando…' : e === 'caiu' ? motivo ?? 'A conexão caiu.' : '';
    estado.hidden = !estado.textContent;
  };
  return { area, video, avisos, cameras, mostrar, aoEstado };
}

function convidado() {
  let sala: Sala | null = null, acordado: { release(): Promise<void> } | null = null;
  let dela: { nome: string; minutos: number } | null = null; // quando quem atende é uma personagem
  const fim = () => { void acordado?.release().catch(() => undefined); sala = null; };

  async function entrarComo(nome: string) {
    const { area, video, cameras, mostrar, aoEstado } = palco();
    const barra = el('div', 'barra'), figuras = new Map<string, HTMLElement>();
    let mudo = false, camera = false;
    const nivel = el('span', 'medidor'), agulha = el('i'); nivel.append(agulha);
    const rotulo = el('span', '', 'Microfone ligado');
    const mic = botao('', '', async () => { mudo = !mudo; await sala?.microfone(!mudo).catch(() => { mudo = true; }); rotulo.textContent = mudo ? 'Microfone desligado' : 'Microfone ligado'; mic.classList.toggle('desligado', mudo); });
    mic.append(nivel, rotulo);
    const cam = botao('Ligar câmera', '', async () => { camera = !camera; try { await sala?.camera(camera); } catch { camera = false; } cam.textContent = camera ? 'Desligar câmera' : 'Ligar câmera'; });
    const sair = botao('Sair', 'sair', async () => { await sala?.sair(); fim(); tela({ titulo: dela ? 'Conversa encerrada' : 'Você saiu da sala', texto: 'Pode voltar quando quiser, pelo mesmo link.' }, botao(dela ? `Falar com ${dela.nome} de novo` : 'Voltar para a sala', 'forte', () => void entrarComo(nome))); });
    barra.append(mic, cam, sair); raiz.replaceChildren(area, barra);
    area.append(el('span', 'selo ia', dela ? 'Personagem de IA' : 'Clone de IA')); // em pé, o vídeo enche a tela e a etiqueta gravada nele fica de fora
    const recado = el('span', 'selo recado'); recado.setAttribute('role', 'alert');
    const avisar = (texto: string | null) => { recado.textContent = texto ?? ''; if (texto) area.append(recado); else recado.remove(); };
    let semClone = 0;
    const esperando = () => mostrar(el('span', 'gira'), el('p', '', `${dela?.nome ?? 'O clone'} está chegando…`));
    try {
      const { entrar } = await import('./sala');
      sala = await entrar({
        video,
        entrada: async () => { const c = await convite(nome); if (!c.entrada) throw new Error('A reunião já foi encerrada.'); return c.entrada; },
        estado: (e, motivo) => { aoEstado(e, motivo); if (e === 'encerrada') { fim(); tela(dela ? { titulo: 'A conversa terminou', texto: `Cada conversa dura até ${dela.minutos} minutos. Você pode abrir outra pelo mesmo link.` } : { titulo: 'A reunião terminou', texto: 'Obrigado por participar.' }); } },
        aviso: (texto) => avisar(texto),
        somPreso: (preso) => { if (preso) mostrar(botao('Tocar para ouvir', 'forte', () => { void sala?.liberarSom(); mostrar(); })); },
        pessoas: (l) => { const tem = l.some((x) => x.clone && x.camera); clearTimeout(semClone); if (tem) mostrar(); else semClone = window.setTimeout(esperando, 1500); },
        camera: (id, quem, e) => { figuras.get(id)?.remove(); figuras.delete(id); if (e) { const f = el('figure'); f.append(e, el('figcaption', '', quem)); cameras.append(f); figuras.set(id, f); } },
      });
    } catch (e) { return tela({ titulo: 'Não consegui entrar', texto: motivo(e), erro: true }, botao('Tentar de novo', 'forte', () => void entrarComo(nome))); }
    await sala.microfone(true).catch(() => { mudo = true; rotulo.textContent = 'Microfone bloqueado'; mic.classList.add('desligado'); });
    try { acordado = await (navigator as unknown as { wakeLock?: { request(t: string): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { /* a tela pode apagar; a conversa continua */ }
    window.setInterval(() => { if (sala && !document.hidden) agulha.style.height = `${Math.min(100, Math.round(sala.volume() * 220))}%`; }, 160);
  }

  void (async () => {
    let c: Convite;
    try { c = await convite(); if (c.personagem) dela = { nome: c.clone, minutos: c.minutos ?? 15 }; } catch (e) { return tela({ titulo: 'Convite não encontrado', texto: (e as Error).message, erro: true }); }
    if (['concluida', 'cancelada', 'falhou'].includes(c.estado)) return tela({ titulo: c.titulo, texto: dela ? 'O atendimento por vídeo está desligado agora. Tente mais tarde.' : c.estado === 'cancelada' ? 'Esta reunião foi cancelada.' : 'Esta reunião já terminou.' });
    const aviso = el('p', 'ia'), forte = el('b', '', 'Você vai conversar com uma inteligência artificial. ');
    aviso.append(forte, dela ? `${dela.nome} não é uma pessoa de verdade: o rosto e a voz são gerados por computador. O que for dito fica registrado por escrito para a empresa. A imagem da sua câmera, se você ligar, não é gravada.` : `Quem participa é o clone digital de ${c.clone}, com o rosto e a voz autorizados por essa pessoa. O que for dito vira um resumo por escrito para ela.`);
    const rotulo = el('label', '', 'Seu nome'), nome = el('input'); nome.id = 'nome'; rotulo.htmlFor = 'nome'; nome.maxLength = 40; nome.autocomplete = 'name'; nome.placeholder = 'Como quer ser chamado';
    try { nome.value = localStorage.getItem('sala-nome') ?? ''; } catch { /* sem memória */ }
    const ir = () => { const n = nome.value.trim(); if (!n) { nome.focus(); return; } try { localStorage.setItem('sala-nome', n); } catch { /* sem memória */ } void entrarComo(n); };
    nome.onkeydown = (e) => { if (e.key === 'Enter') ir(); };
    tela({ titulo: c.titulo, texto: dela ? `Conversa por vídeo de até ${dela.minutos} minutos` : c.inicio > Date.now() + 60_000 ? `Marcada para ${hora(c.inicio)}. O clone chega dois minutos antes.` : `Com o clone digital de ${c.clone}` }, aviso, rotulo, nome, botao(dela ? `Conversar com ${dela.nome}` : 'Entrar na sala', 'forte', ir));
  })();
}

/** A página que aparece dentro de outra plataforma: o rosto do clone na tela inteira e o som da reunião entrando nele. */
function ponte(assistida: boolean) {
  const entrada = async (): Promise<Entrada> => ({ url: p.get('em') ?? '', token: p.get('ponte') ?? '' });
  if (!/^wss?:\/\//.test(p.get('em') ?? '')) return tela({ titulo: 'Link incompleto', texto: 'Abra o clone de novo pelo app da CVS.', erro: true });
  const { area, video, aoEstado, mostrar } = palco(true);
  raiz.replaceChildren(area);
  const comecar = async () => {
    const { entrar } = await import('./sala');
    return entrar({ video, entrada, estado: (e, m) => { aoEstado(e, m); if (e === 'encerrada') tela({ titulo: 'O clone saiu', texto: 'A participação terminou.' }); }, pessoas: (l) => { if (l.some((x) => x.clone && x.camera)) mostrar(); } });
  };
  if (!assistida) {
    // num serviço de ponte, o microfone desta página é o som da reunião
    void (async () => { try { const s = await comecar(); await s.microfone(true); await s.liberarSom(); } catch (e) { tela({ titulo: 'Não consegui entrar', texto: motivo(e), erro: true }); } })();
    return;
  }
  const passos = el('ol'); for (const t of ['Entre na reunião (Meet, Zoom ou Teams) em outra aba deste computador.', 'Toque no botão abaixo e escolha a aba da reunião, com “compartilhar áudio da aba” marcado. É assim que o clone ouve.', 'Na reunião, use “Apresentar uma guia” e escolha ESTA aba, também com o áudio. É assim que todos veem e ouvem o clone.', 'Avise os participantes de que é um clone de inteligência artificial. Ele também avisa quando começar a falar.']) passos.append(el('li', '', t));
  const erro = el('p', 'erro');
  const ligar = botao('Escolher a aba da reunião', 'forte', async () => {
    erro.textContent = '';
    if (!navigator.mediaDevices?.getDisplayMedia) { erro.textContent = 'Este navegador não consegue ouvir outra aba. Use o Chrome ou o Edge no computador.'; return; }
    let tudo: MediaStream;
    try { tudo = await navigator.mediaDevices.getDisplayMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: true }); } catch { erro.textContent = 'Nenhuma aba foi escolhida.'; return; }
    const som = tudo.getAudioTracks()[0];
    tudo.getVideoTracks().forEach((t) => { t.enabled = false; });
    if (!som) { tudo.getTracks().forEach((t) => t.stop()); erro.textContent = 'A aba veio sem áudio. Escolha uma ABA (não a tela inteira) e marque “compartilhar áudio”.'; return; }
    mostrar(el('span', 'gira'), el('p', '', 'Chamando o clone…'));
    try {
      const s = await comecar();
      await s.somDaAba(som); await s.liberarSom();
      som.onended = () => mostrar(el('p', '', 'O clone parou de ouvir a reunião.'), botao('Escolher a aba de novo', 'forte', () => location.reload()));
    } catch (e) { mostrar(el('p', 'erro', motivo(e)), botao('Tentar de novo', 'forte', () => location.reload())); }
  });
  mostrar(el('b', '', 'Levar o clone para a reunião'), passos, ligar, erro);
}

if (p.has('ponte')) ponte(p.get('assistida') === '1');
else if (/^[\w-]{16,}$/.test(chave)) convidado();
else tela({ titulo: 'Falta o convite', texto: 'Abra o link completo que você recebeu.', erro: true });
