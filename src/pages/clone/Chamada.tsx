import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Camera, CameraOff, Hand, MessageSquareText, Mic, MicOff, PhoneOff, PlugZap, SendHorizontal, SlidersHorizontal, X } from 'lucide-react';
import { erroDeCamera, gemeo } from '../../services/clone';
import { Caderno, type Relatorio } from '../../sala/relatorio';
import type { Entrada, Estado } from '../../sala/sala';
import type { Ligacao, Medidas } from '../../sala/ligacao';
import { Transcricao, useReuniao, type Fala } from './Palco';
import './chamada.css';

export interface Alvo {
  nome: string; foto: string | null; motor: 'cvs' | 'nuance';
  /** motor da CVS: abre a conversa no servidor */
  abrir?: () => Promise<{ id: string; entrada: Entrada }>;
  /** motor da Nuance: o passe de uma conversa e onde guardar o que foi dito */
  passe?: () => Promise<string>;
  guardar?: (d: { comecou: number; linhas: { de: 'pessoa' | 'ela'; texto: string; em: number }[]; medidas: Relatorio }) => Promise<{ id: string }>;
  /** o que acontece com a imagem da minha câmera, dito antes de ligar */
  sobreCamera: string;
  sugestoes?: string[];
}
export interface Fim { reuniao: string | null; relatorio: Relatorio; falas: Fala[] }

const seg = (ms: number) => `${(ms / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
const relogio = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** A chamada: ocupa a tela toda e serve para personagens, clones e para a área de testes, com qualquer um dos dois motores. */
export function Chamada({ alvo, teste, ajustes, fim }: { alvo: Alvo; teste?: boolean; ajustes?: (reuniao: string | null) => ReactNode; fim: (f: Fim) => void }) {
  const video = useRef<HTMLVideoElement>(null), minha = useRef<HTMLDivElement>(null), agulha = useRef<HTMLElement>(null), ligacao = useRef<Ligacao | null>(null), caderno = useRef(new Caderno(alvo.motor)), acabou = useRef(false);
  const [vez, setVez] = useState(0), [id, setId] = useState<string | null>(null), [conexao, setConexao] = useState<Estado>('conectando'), [motivo, setMotivo] = useState(''), [apareceu, setApareceu] = useState(false), [aviso, setAviso] = useState<string | null>(null), [preso, setPreso] = useState(false);
  const [mic, setMic] = useState(true), [cam, setCam] = useState(false), [euFalo, setEuFalo] = useState(false), [elaFala, setElaFala] = useState(false), [medidas, setMedidas] = useState<Partial<Medidas> | null>(null), [resposta, setResposta] = useState<number | null>(null);
  const [painel, setPainel] = useState<'' | 'conversa' | 'ajustes'>(''), [texto, setTexto] = useState(''), [segundos, setSegundos] = useState(0), [naNuance, setNaNuance] = useState<Fala[]>([]), [volume, setVolume] = useState(1), [mics, setMics] = useState<{ id: string; nome: string; usado: boolean }[]>([]), [caindo, setCaindo] = useState(false);
  const doServidor = useReuniao(id), falas = alvo.motor === 'nuance' ? naNuance : doServidor.falas, r = doServidor.r;
  const agora = useRef({ falas, id, alvo, fim }); agora.current = { falas, id, alvo, fim };

  const encerrar = useCallback(async () => {
    if (acabou.current) return;
    acabou.current = true;
    const c = caderno.current, a = agora.current, l = ligacao.current;
    c.tratamento = l?.tratamento() ?? c.tratamento; c.minhas = a.falas.filter((f) => !f.clone).length; c.dela = a.falas.filter((f) => f.clone).length;
    const relatorio = c.fechar();
    let reuniao = a.id;
    ligacao.current = null;
    void l?.sair();
    if (a.alvo.motor === 'cvs') { if (reuniao) void gemeo.encerrar(reuniao).catch(() => undefined); }
    else if (a.falas.length) reuniao = await a.alvo.guardar?.({ comecou: c.comecou, linhas: a.falas.map((f) => ({ de: f.clone ? 'ela' as const : 'pessoa' as const, texto: f.texto, em: f.em })), medidas: relatorio }).then((x) => x.id, () => null) ?? null;
    a.fim({ reuniao, relatorio, falas: a.falas });
  }, []);
  // fechar a tela por outro caminho também desliga: ninguém fica falando sozinho no servidor
  const saindo = useRef(0);
  useEffect(() => { clearTimeout(saindo.current); return () => { saindo.current = window.setTimeout(() => void encerrar(), 0); }; }, [encerrar]);

  useEffect(() => {
    let vivo = true;
    const c = caderno.current;
    setConexao('conectando'); setMotivo(''); setApareceu(false); setAviso(null);
    const mudou = (e: Estado, m?: string) => { if (!vivo) return; c.conexao(e); setConexao(e); if (e === 'caiu' || e === 'encerrada') setMotivo(m ?? ''); };
    const medir = {
      eu: (f: boolean) => { c.falando('eu', f); setEuFalo(f); }, outro: (f: boolean) => { c.falando('ela', f); setElaFala(f); },
      resposta: (ms: number) => { c.resposta(ms); setResposta(ms); }, cortou: (ms: number, por: 'voz' | 'botao') => c.corte(ms, por),
    };
    const camera = (e: HTMLVideoElement | null) => { minha.current?.replaceChildren(...(e ? [e] : [])); };
    void (async () => {
      try {
        let l: Ligacao;
        if (alvo.motor === 'nuance') {
          const { entrarNaNuance } = await import('../../sala/nuance');
          l = await entrarNaNuance({
            passe: alvo.passe!, video: video.current!, estado: mudou, medir, camera, aviso: (t) => { if (vivo) setAviso(t); }, fila: (n) => { if (vivo) setAviso(n > 0 ? `Você é o número ${n} da fila da Nuance.` : null); },
            apareceu: () => { if (vivo) { c.rosto(); setApareceu(true); } }, fala: (f) => { if (vivo) setNaNuance((x) => (x.some((y) => y.id === f.id) ? x.map((y) => (y.id === f.id ? { ...y, texto: f.texto } : y)) : [...x, { ...f, quem: f.clone ? `${alvo.nome} (IA)` : 'Você', em: Date.now() }])); },
          });
        } else {
          const { id: nova, entrada } = await alvo.abrir!();
          if (!vivo) { void gemeo.encerrar(nova).catch(() => undefined); return; }
          setId(nova);
          const { entrar } = await import('../../sala/sala');
          let primeira: Entrada | null = entrada;
          const s = await entrar({
            video: video.current!, entrada: async () => { const e = primeira ?? await gemeo.entrada(nova, 'dono'); primeira = null; return e; }, estado: mudou, medir,
            pessoas: (p) => { if (vivo && p.some((x) => x.clone && x.camera)) { c.rosto(); setApareceu(true); } }, somPreso: (x) => { if (vivo) setPreso(x); }, camera: (quem, _n, e) => { if (quem === 'eu') camera(e); }, aviso: (t) => { if (vivo) setAviso(t); },
          });
          l = { ...s, interromper: async () => { await gemeo.comando(nova, { type: 'interrupt' }); }, escrever: async (t) => { await gemeo.comando(nova, { type: 'text', text: t }); } };
        }
        if (!vivo) { void l.sair(); return; }
        ligacao.current = l;
        try { await l.microfone(true); c.microfone = true; c.tratamento = l.tratamento(); } catch (e) { setMic(false); setAviso(`${erroDeCamera(e)} Enquanto isso, você pode escrever.`); }
      } catch (e) { if (vivo) { c.erro = (e as Error).message.slice(0, 200); setConexao('caiu'); setMotivo(/[ãçéõáíúê]|vaga|servidor/i.test((e as Error).message) ? (e as Error).message : 'Não consegui abrir o vídeo. Confira a internet; algumas redes de empresa bloqueiam chamadas de vídeo.'); } }
    })();
    const t = setInterval(() => void ligacao.current?.medidas().then((m) => { if (vivo && m) { setMedidas(m); c.amostra(m); } }).catch(() => undefined), 3000);
    return () => { vivo = false; clearInterval(t); void ligacao.current?.sair(); ligacao.current = null; };
  }, [vez]);

  useEffect(() => { if (!apareceu) return; const de = Date.now(), t = setInterval(() => setSegundos(Math.round((Date.now() - de) / 1000)), 1000); return () => clearInterval(t); }, [apareceu]);
  useEffect(() => { const t = setInterval(() => { if (agulha.current && !document.hidden) agulha.current.style.transform = `scaleY(${Math.min(1, (ligacao.current?.volume() ?? 0) * 2.2)})`; }, 120); return () => clearInterval(t); }, []);
  const contadas = useRef(0);
  useEffect(() => { for (const m of doServidor.respostas.slice(contadas.current)) caderno.current.etapas(m); contadas.current = doServidor.respostas.length; }, [doServidor.respostas]);
  useEffect(() => {
    let trava: { release(): Promise<void> } | null = null, foi = false;
    void (navigator as unknown as { wakeLock?: { request(t: string): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen').then((x) => { if (foi) void x.release(); else trava = x; }, () => undefined);
    document.body.classList.add('em-chamada');
    return () => { foi = true; void trava?.release().catch(() => undefined); document.body.classList.remove('em-chamada'); };
  }, []);
  useEffect(() => { const t = (e: KeyboardEvent) => { if (e.key === 'Escape') setPainel(''); }; window.addEventListener('keydown', t); return () => window.removeEventListener('keydown', t); }, []);
  useEffect(() => { if (painel === 'ajustes') void ligacao.current?.microfones().then(setMics, () => undefined); }, [painel, mic, conexao]);
  // o servidor encerrou (tempo, erro, outra conversa aberta): conta o motivo em vez de só apagar a tela
  const terminou = !!r && ['concluida', 'cancelada', 'falhou'].includes(r.estado);
  useEffect(() => { if (terminou) { setConexao(r!.estado === 'falhou' ? 'caiu' : 'encerrada'); setMotivo(r!.motivo ?? ''); } }, [terminou, r]);

  const trocarMic = async () => { const l = !mic; try { await ligacao.current?.microfone(l); setMic(l); if (l) { setAviso(null); caderno.current.microfone = true; } } catch (e) { setAviso(erroDeCamera(e)); } };
  const trocarCam = async () => { const l = !cam; try { await ligacao.current?.camera(l); setCam(l); if (l) { caderno.current.camera = true; setAviso(alvo.sobreCamera); } } catch (e) { setCam(false); setAviso(erroDeCamera(e).replace('a câmera ou o microfone', 'a câmera')); } };
  const interromper = () => { ligacao.current?.calar(); void ligacao.current?.interromper().catch(() => setAviso('Não consegui avisar o servidor. Fale por cima: também funciona.')); };
  const escrever = (t: string) => { if (!t.trim()) return; setTexto(''); void ligacao.current?.escrever(t.trim()).catch((e: Error) => setAviso(e.message)); };
  const derrubar = async () => { setCaindo(true); try { const ms = await ligacao.current!.derrubar!(); caderno.current.voltaForcada(ms); setAviso(`A conexão caiu de propósito e voltou em ${seg(ms)}.`); } catch (e) { setAviso((e as Error).message); } finally { setCaindo(false); } };

  const pronta = conexao === 'ligada' && apareceu, parou = conexao === 'caiu' || conexao === 'encerrada', servidor = doServidor.estado;
  const ritmo = !pronta ? '' : elaFala ? 'falando' : euFalo ? 'ouvindo' : servidor === 'pensando' ? 'pensando' : mic ? 'ouvindo' : 'mudo';
  const dizer = conexao === 'voltando' ? 'A internet oscilou. Voltando…' : { falando: `${alvo.nome} está falando`, ouvindo: euFalo ? 'Ouvindo você' : 'Pode falar', pensando: 'Pensando', mudo: 'Seu microfone está desligado', '': '' }[ritmo];
  const esperando = r?.estado === 'fila' ? 'Esperando uma vaga no servidor…' : conexao === 'conectando' ? 'Abrindo a chamada…' : `${alvo.nome} está chegando…`;
  const rede = !medidas ? '' : (medidas.perda ?? 0) > 5 || (medidas.atraso ?? 0) > 350 ? 'fraca' : (medidas.perda ?? 0) > 1.5 || (medidas.atraso ?? 0) > 180 ? 'media' : 'boa';

  return createPortal(
    <div className={`chamada${painel ? ' com-painel' : ''}`} role="dialog" aria-modal="true" aria-label={`Conversa com ${alvo.nome}`}>
      <div className="ch-palco">
        {alvo.foto && <img className="ch-foto" src={alvo.foto} alt="" />}
        <video ref={video} className={apareceu ? 'on' : ''} playsInline autoPlay />
        <div className="ch-topo">
          {!parou && <div className="ch-medidas" title={medidas ? `Imagem ${medidas.largura}×${medidas.altura} a ${medidas.fps} quadros por segundo` : undefined}>
            <span className={`ch-ponto ${conexao === 'voltando' ? 'fraca' : rede}`} aria-hidden /><span>{conexao === 'voltando' ? 'Reconectando' : pronta ? `Conectada${medidas?.atraso ? ` · ${medidas.atraso} ms` : ''}` : 'Conectando'}</span>
            {resposta !== null && <span className="ch-resposta">Resposta em {seg(resposta)}</span>}{apareceu && <span className="ch-tempo">{relogio(segundos)}</span>}
          </div>}
        </div>
        <div className="ch-nome"><b>{alvo.nome}</b><span>Inteligência artificial{alvo.motor === 'nuance' ? ' · só em inglês' : ''}</span></div>
        {!pronta && !parou && conexao !== 'voltando' && <div className="ch-centro" role="status"><span className="ch-gira" aria-hidden />{esperando}</div>}
        {parou && <div className="ch-centro ch-fim"><b>{conexao === 'caiu' ? 'A chamada não continuou' : 'A conversa terminou'}</b>{motivo && <p>{motivo}</p>}<div>{conexao === 'caiu' && <button className="ch-b claro" onClick={() => { void ligacao.current?.sair(); setVez((v) => v + 1); }}>Tentar de novo</button>}<button className="ch-b" onClick={() => void encerrar()}>Fechar</button></div></div>}
        {preso && !parou && <div className="ch-centro"><button className="ch-b claro" onClick={() => { void ligacao.current?.liberarSom(); setPreso(false); }}>Tocar para ouvir</button></div>}
        <div className={`ch-minha${cam ? ' on' : ''}`} ref={minha} aria-label="Sua câmera" />
        <div className="ch-pe">
          {aviso && !parou && <div className="ch-aviso" role="alert"><span>{aviso}</span><button aria-label="Fechar aviso" onClick={() => setAviso(null)}><X size={16} /></button></div>}
          {dizer && <div className={`ch-estado ${conexao === 'voltando' ? 'mudo' : ritmo}`} role="status"><i aria-hidden /><i aria-hidden /><i aria-hidden />{dizer}</div>}
          <div className="ch-barra">
            <button className={`ch-c${mic ? '' : ' off'}`} disabled={!pronta} aria-pressed={!mic} onClick={() => void trocarMic()}><span>{mic ? <><Mic size={22} /><em ref={agulha} aria-hidden /></> : <MicOff size={22} />}</span>{mic ? 'Microfone' : 'Desligado'}</button>
            <button className={`ch-c${cam ? ' on' : ''}`} disabled={!pronta} aria-pressed={cam} onClick={() => void trocarCam()}><span>{cam ? <Camera size={22} /> : <CameraOff size={22} />}</span>Câmera</button>
            <button className="ch-c" disabled={!pronta || (!elaFala && servidor !== 'pensando')} onClick={interromper}><span><Hand size={22} /></span>Interromper</button>
            <button className={`ch-c${painel === 'conversa' ? ' on' : ''}`} aria-expanded={painel === 'conversa'} onClick={() => setPainel(painel === 'conversa' ? '' : 'conversa')}><span><MessageSquareText size={22} /></span>Conversa</button>
            <button className={`ch-c${painel === 'ajustes' ? ' on' : ''}`} aria-expanded={painel === 'ajustes'} onClick={() => setPainel(painel === 'ajustes' ? '' : 'ajustes')}><span><SlidersHorizontal size={22} /></span>Ajustes</button>
            <button className="ch-c sair" onClick={() => void encerrar()}><span><PhoneOff size={22} /></span>Encerrar</button>
          </div>
        </div>
      </div>
      {painel && (
        <aside className="ch-lado" aria-label={painel === 'conversa' ? 'Conversa escrita' : 'Ajustes'}>
          <div className="ch-lado-topo"><b>{painel === 'conversa' ? 'Conversa' : 'Ajustes'}</b><button aria-label="Fechar" onClick={() => setPainel('')}><X size={20} /></button></div>
          {painel === 'conversa' ? (
            <>
              <Transcricao falas={falas} vazio="O que vocês disserem aparece aqui." />
              {!!alvo.sugestoes?.length && falas.filter((f) => !f.clone).length < 2 && <div className="ch-sugestoes">{alvo.sugestoes.map((s) => <button key={s} disabled={!pronta} onClick={() => escrever(s)}>{s}</button>)}</div>}
              <form onSubmit={(e) => { e.preventDefault(); escrever(texto); }}><input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escreva em vez de falar" aria-label="Escreva em vez de falar" maxLength={500} /><button disabled={!pronta || !texto.trim()} aria-label="Enviar"><SendHorizontal size={20} /></button></form>
            </>
          ) : (
            <div className="ch-ajustes">
              <label>Volume<input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => { const v = Number(e.target.value); setVolume(v); ligacao.current?.altura(v); }} /></label>
              {mics.length > 0 && <label>Microfone<select value={mics.find((m) => m.usado)?.id ?? mics[0].id} onChange={(e) => void ligacao.current?.trocarMicrofone(e.target.value).then(() => ligacao.current?.microfones().then(setMics), (x) => setAviso(erroDeCamera(x)))}>{mics.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}</select></label>}
              {ajustes?.(id)}
              {teste && ligacao.current?.derrubar && <div><button className="ch-b" disabled={!pronta || caindo} onClick={() => void derrubar()}><PlugZap size={18} /> {caindo ? 'Voltando…' : 'Derrubar a conexão'}</button><small>Corta a conexão de verdade e mede quanto demora para voltar.</small></div>}
            </div>
          )}
        </aside>
      )}
    </div>, document.body);
}
