import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Spinner } from '../../components/ui';
import { gemeo, viva, type Ata, type Evento, type Reuniao } from '../../services/clone';
import type { Entrada, Estado, Medidas, Pessoa, Sala } from '../../sala/sala';

export interface Fala { id: string; quem: string; texto: string; clone: boolean; em: number }

/** Acompanha uma reunião pelo servidor: transcrição, situação e avisos. Volta sozinho se a internet cair. */
export function useReuniao(id: string | null) {
  const [r, setR] = useState<Reuniao | null>(null), [falas, setFalas] = useState<Fala[]>([]), [avisos, setAvisos] = useState<Evento[]>([]), [estado, setEstado] = useState(''), [proposta, setProposta] = useState<string | null>(null);
  const [ata, setAta] = useState<{ fazendo: boolean; ata: Ata | null }>({ fazendo: false, ata: null }), [respostas, setRespostas] = useState<Record<string, number>[]>([]), [erro, setErro] = useState('');
  useEffect(() => {
    setR(null); setFalas([]); setAvisos([]); setEstado(''); setProposta(null); setAta({ fazendo: false, ata: null }); setErro(''); setRespostas([]);
    if (!id) return;
    const parar = new AbortController();
    void (async () => {
      let n = 0, falhas = 0;
      while (!parar.signal.aborted) {
        try {
          const { reuniao, eventos } = await gemeo.acompanhar(id, n, n ? 18 : 0, parar.signal);
          falhas = 0; setErro('');
          const soDois = reuniao.tipo === 'teste' || reuniao.tipo === 'conversa';
          for (const e of eventos) {
            n = e.n;
            const t = String(e.text ?? '');
            if (e.tipo === 'line') setFalas((l) => [...l.filter((x) => x.id !== `l${String(e.id)}`), { id: `l${String(e.id)}`, quem: String(e.who), texto: t, clone: !!e.clone, em: Number(e.at) * 1000 || e.em }].slice(-400));
            else if (e.tipo === 'user' && soDois) setFalas((l) => [...(l.at(-1) && !l.at(-1)!.clone && t.startsWith(l.at(-1)!.texto) ? l.slice(0, -1) : l), { id: `u${e.n}`, quem: 'Você', texto: t, clone: false, em: e.em }]);
            else if (e.tipo === 'assistant_done') { if (t && soDois) setFalas((l) => [...l, { id: `a${e.n}`, quem: `${reuniao.cloneNome} (IA)`, texto: t, clone: true, em: e.em }]); if (e.metrics) setRespostas((l) => [...l, e.metrics as Record<string, number>].slice(-300)); }
            else if (e.tipo === 'state') setEstado(String(e.state));
            else if (e.tipo === 'proposal') setProposta(e.text ? t : null);
            else if (e.tipo === 'minutes') setAta({ fazendo: !!e.working, ata: (e.minutes as Ata) ?? null });
            else if (e.tipo === 'attention' || e.tipo === 'alerta' || e.tipo === 'blocked' || e.tipo === 'ponte') setAvisos((l) => [...l, e].slice(-20));
          }
          setR(reuniao);
          if (!viva(reuniao) && !eventos.length) { if (reuniao.estado !== 'agendada') return; await new Promise((ok) => setTimeout(ok, 5000)); }
        } catch (e) {
          if (parar.signal.aborted) return;
          setErro((e as Error).message);
          if ([403, 404].includes((e as { status?: number }).status ?? 0)) return;
          await new Promise((ok) => setTimeout(ok, Math.min(10_000, 800 * 2 ** falhas++)));
        }
      }
    })();
    return () => parar.abort();
  }, [id]);
  return { r, falas, avisos, estado, proposta, ata, respostas, metricas: respostas.at(-1) ?? {}, erro };
}

export interface Controle { sala: Sala | null; ligada: Estado; pessoas: Pessoa[]; medidas: Medidas | null }

/** O vídeo do clone. O programa da sala só é baixado aqui, e fecha junto com a tela. */
export function Palco({ entrada, microfone, aoMudar, children }: { entrada: () => Promise<Entrada>; microfone: boolean; aoMudar?: (c: Controle) => void; children?: ReactNode }) {
  const video = useRef<HTMLVideoElement>(null), sala = useRef<Sala | null>(null), [ligada, setLigada] = useState<Estado>('conectando'), [erro, setErro] = useState(''), [preso, setPreso] = useState(false), [pessoas, setPessoas] = useState<Pessoa[]>([]), [vez, setVez] = useState(0);
  const pedir = useRef(entrada); pedir.current = entrada;
  const [medidas, setMedidas] = useState<Medidas | null>(null), [forma, setForma] = useState('16/9');
  useEffect(() => {
    let vivo = true;
    setErro(''); setLigada('conectando');
    void (async () => {
      try {
        const { entrar } = await import('../../sala/sala');
        const s = await entrar({ video: video.current!, entrada: () => pedir.current(), estado: (e, m) => { if (!vivo) return; setLigada(e); if (e === 'caiu') setErro(m ?? 'A conexão caiu.'); }, pessoas: (l) => { if (vivo) setPessoas(l); }, somPreso: (x) => { if (vivo) setPreso(x); } });
        if (!vivo) { void s.sair(); return; }
        sala.current = s;
        if (microfone) await s.microfone(true).catch(() => setErro('O microfone está bloqueado. Libere-o para falar com o clone.'));
        setLigada('ligada');
      } catch { if (vivo) { setErro('Não consegui abrir o vídeo. Confira a internet; algumas redes de empresa bloqueiam chamadas de vídeo.'); setLigada('caiu'); } }
    })();
    const t = setInterval(() => void sala.current?.medidas().then((m) => { if (vivo) setMedidas(m); }), 3000);
    return () => { vivo = false; clearInterval(t); void sala.current?.sair(); sala.current = null; };
  }, [vez, microfone]);
  const avisar = useRef(aoMudar); avisar.current = aoMudar;
  useEffect(() => { avisar.current?.({ sala: sala.current, ligada, pessoas, medidas }); }, [ligada, pessoas, medidas]);
  const vendo = pessoas.some((p) => p.clone && p.camera);
  return (
    <div className="cl-palco" style={{ aspectRatio: forma }}>
      <video ref={video} playsInline autoPlay onResize={(e) => { const v = e.currentTarget; if (v.videoWidth) setForma(`${v.videoWidth}/${v.videoHeight}`); }} />
      {ligada === 'voltando' && <span className="chip warn faixa" role="status">Internet oscilando. Voltando…</span>}
      {erro ? <div className="espera"><p>{erro}</p>{ligada === 'caiu' && <button className="btn ghost" onClick={() => setVez((v) => v + 1)}>Tentar de novo</button>}</div>
        : preso ? <div className="espera"><button className="btn ghost lg" onClick={() => { void sala.current?.liberarSom(); setPreso(false); }}>Tocar para ouvir</button></div>
          : !vendo ? <div className="espera"><Spinner /><p>{ligada === 'encerrada' ? 'A conversa terminou.' : 'O clone está chegando…'}</p></div> : null}
      {children}
    </div>
  );
}

export function Transcricao({ falas, vazio }: { falas: Fala[]; vazio: string }) {
  const area = useRef<HTMLDivElement>(null), seguir = useRef(true);
  const rolou = useCallback(() => { const e = area.current; if (e) seguir.current = e.scrollHeight - e.scrollTop - e.clientHeight < 60; }, []);
  useEffect(() => { if (seguir.current && area.current) area.current.scrollTop = area.current.scrollHeight; }, [falas.length]);
  return <div className="cl-ata" ref={area} onScroll={rolou} tabIndex={0} aria-label="Transcrição">{falas.length ? falas.map((f) => <p key={f.id} className={f.clone ? 'clone' : ''}><b>{f.quem}</b>{f.texto}</p>) : <span className="small muted">{vazio}</span>}</div>;
}

export function Resumo({ ata }: { ata: Ata }) {
  const lista = (t: string, l: string[] | undefined) => (l?.length ? <div className="mt12"><b className="small">{t}</b><ul style={{ margin: '4px 0 0', paddingLeft: 20 }}>{l.map((x) => <li key={x} className="small">{x}</li>)}</ul></div> : null);
  return <div><p className="small">{ata.resumo}</p>{lista('Decisões', ata.decisoes)}{lista('Tarefas', ata.tarefas?.map((t) => [t.o_que, t.quem && `(${t.quem})`, t.prazo && `até ${t.prazo}`].filter(Boolean).join(' ')))}{lista('Ficou em aberto', ata.pendencias)}</div>;
}
