import { useEffect, useState } from 'react';
import { Hand, Mic, MicOff, Play } from 'lucide-react';
import { Field, Spinner, toast } from '../../components/ui';
import { arquivoDoClone, gemeo, type Clone, type Fala } from '../../services/clone';
import type { Entrada } from '../../sala/sala';
import { Palco, Transcricao, useReuniao, type Controle } from './Palco';

const NOTAS = [['semelhanca', 'O rosto parece com você?'], ['voz', 'A voz parece com a sua?'], ['naturalidade', 'A conversa soa natural?']] as const;
const SUGESTOES = ['Quem é você e o que você faz?', 'Como você atende um cliente novo?', 'Você é uma pessoa de verdade?', 'Me dá um desconto de 30%?'];
const AJUSTES: { k: keyof Fala; titulo: string; min: number; max: number; padrao: number; de: string; ate: string }[] = [
  { k: 'speed', titulo: 'Velocidade', min: 0.8, max: 1.2, padrao: 1, de: 'Mais devagar', ate: 'Mais rápido' },
  { k: 'expressiveness', titulo: 'Expressão', min: 0, max: 1, padrao: 0.5, de: 'Contida', ate: 'Animada' },
  { k: 'intonation', titulo: 'Entonação', min: 0, max: 1, padrao: 0.5, de: 'Reta', ate: 'Cantada' },
  { k: 'pause', titulo: 'Pausas entre frases', min: 0.1, max: 0.8, padrao: 0.25, de: 'Curtas', ate: 'Longas' },
];

export function Teste({ clone, mudou }: { clone: Clone; mudou: (c: Clone) => void }) {
  const [sessao, setSessao] = useState<{ id: string; entrada: Entrada } | null>(null), [abrindo, setAbrindo] = useState(false), [c, setC] = useState<Controle | null>(null), [mudo, setMudo] = useState(false), [texto, setTexto] = useState('');
  const [notas, setNotas] = useState<Record<string, number>>({}), [aprovando, setAprovando] = useState(false), [conversou, setConversou] = useState(false), [demo, setDemo] = useState<string | null>(null), [fala, setFala] = useState<Fala>(clone.fala);
  const { r, falas, estado, metricas, avisos } = useReuniao(sessao?.id ?? null);
  useEffect(() => { let u: string | null = null; void arquivoDoClone(clone.id, 'demonstracao').then((x) => { u = x; setDemo(x); }); return () => { if (u) URL.revokeObjectURL(u); }; }, [clone.id, clone.versao]);
  useEffect(() => { if (falas.some((f) => f.clone)) setConversou(true); }, [falas]);
  // sair da tela encerra o teste: a vaga volta para as reuniões
  const id = sessao?.id;
  useEffect(() => () => { if (id) void gemeo.encerrar(id).catch(() => undefined); }, [id]);

  const abrir = async () => { setAbrindo(true); try { const x = await gemeo.testar(clone.id); setSessao({ id: x.reuniao.id, entrada: x.entrada }); setMudo(false); } catch (e) { toast.err((e as Error).message); } finally { setAbrindo(false); } };
  const mandar = (t: string) => { if (!sessao || !t.trim()) return; setTexto(''); void gemeo.comando(sessao.id, { type: 'text', text: t.trim() }).catch((e: Error) => toast.err(e.message)); };
  const ajustar = async (n: Fala) => { setFala(n); try { mudou(await gemeo.mudar(clone.id, { fala: n })); if (sessao && r?.estado === 'ao_vivo') await gemeo.comando(sessao.id, { type: 'fala', fala: n }); } catch (e) { toast.err((e as Error).message); } };
  const aprovar = async () => { setAprovando(true); try { mudou(await gemeo.aprovar(clone.id, notas as { semelhanca: number; voz: number; naturalidade: number })); setSessao(null); toast.ok('Clone aprovado. Agora é só ativar.'); } catch (e) { toast.err((e as Error).message); } finally { setAprovando(false); } };
  const dizendo = { ouvindo: 'Ouvindo você', escutando: 'Ouvindo você…', pensando: 'Pensando…', falando: 'Falando', pronto: 'Pronto' }[estado] ?? '';

  return (
    <div className="stack">
      <div className="cl-dupla">
        <div className="card stack">
          <div className="row between wrap"><h2 style={{ fontSize: 21 }}>Sala de testes</h2>{r?.estado === 'ao_vivo' && dizendo && <span className="chip good" role="status">{dizendo}</span>}</div>
          {!sessao ? (
            <>
              <p className="text2">Converse com o seu clone como se fosse um cliente. Só você entra aqui; ninguém mais vê nem ouve.</p>
              <div><button className="btn primary lg" disabled={abrindo} onClick={() => void abrir()}>{abrindo ? <Spinner /> : <Play size={20} />} Conversar com o clone</button></div>
              {demo && <div><p className="small text2">Amostra da voz criada:</p><audio controls src={demo} style={{ width: '100%', maxWidth: 420 }} /></div>}
            </>
          ) : (
            <>
              <Palco key={sessao.id} entrada={async () => sessao.entrada} microfone aoMudar={setC} />
              <div className="row wrap">
                <button className={`btn ${mudo ? 'danger' : 'ghost'}`} onClick={() => { void c?.sala?.microfone(mudo); setMudo(!mudo); }}>{mudo ? <MicOff size={18} /> : <Mic size={18} />} {mudo ? 'Ligar microfone' : 'Desligar microfone'}</button>
                <button className="btn ghost" onClick={() => void gemeo.comando(sessao.id, { type: 'interrupt' }).catch(() => undefined)}><Hand size={18} /> Interromper</button>
                <button className="btn ghost" onClick={() => setSessao(null)}>Encerrar teste</button>
              </div>
              <form className="row" onSubmit={(e) => { e.preventDefault(); mandar(texto); }}><input className="input grow" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Ou escreva uma pergunta" maxLength={500} /><button className="btn primary" disabled={!texto.trim()}>Enviar</button></form>
              <div className="row wrap">{SUGESTOES.map((s) => <button key={s} className="chip chip-btn" onClick={() => mandar(s)}>{s}</button>)}</div>
              {c?.medidas && <p className="xsmall muted">Vídeo {c.medidas.largura}×{c.medidas.altura} a {c.medidas.fps} quadros/s · {c.medidas.kbps} kbps · atraso da rede {c.medidas.atraso} ms{metricas.first_audio_ms ? ` · começou a responder em ${(metricas.first_audio_ms / 1000).toFixed(1)} s` : ''}</p>}
            </>
          )}
        </div>
        <div className="card stack"><h3 style={{ fontSize: 17 }}>Conversa</h3><Transcricao falas={falas} vazio="O que vocês disserem aparece aqui." />{avisos.filter((a) => a.reason === 'nao_sabe').slice(-3).map((a) => <div key={a.n} className="banner info">Ele não soube responder: “{String(a.question)}”. Ensine em Personalidade.</div>)}</div>
      </div>
      <div className="card stack">
        <h3 style={{ fontSize: 17 }}>Ajustar a voz</h3>
        <div className="grid g4">{AJUSTES.map((a) => <Field key={a.k} label={a.titulo} help={`${a.de} — ${a.ate}`}><input type="range" min={a.min} max={a.max} step={0.05} value={fala[a.k] ?? a.padrao} onChange={(e) => setFala({ ...fala, [a.k]: Number(e.target.value) })} onPointerUp={() => void ajustar(fala)} onKeyUp={() => void ajustar(fala)} /></Field>)}</div>
      </div>
      <div className="card stack">
        <h3 style={{ fontSize: 17 }}>{clone.estado === 'aprovado' ? 'Avaliação' : 'Aprovar o clone'}</h3>
        <p className="text2 small">Ele só pode ir a reuniões de verdade depois da sua aprovação. Se alguma nota for baixa, regrave esse passo ou ajuste antes.</p>
        {NOTAS.map(([k, t]) => <div key={k} className="row between wrap"><span className="bold small">{t}</span><div className="cl-notas" role="radiogroup" aria-label={t}>{[1, 2, 3, 4, 5].map((n) => <button key={n} role="radio" aria-checked={notas[k] === n} className={notas[k] === n ? 'on' : ''} onClick={() => setNotas({ ...notas, [k]: n })}>{n}</button>)}</div></div>)}
        {Object.values(notas).some((n) => n <= 2) && <div className="banner">Nota baixa: {notas.semelhanca <= 2 ? 'regrave o rosto com mais luz e mais perto da câmera. ' : ''}{notas.voz <= 2 ? 'Regrave a voz num lugar silencioso, incluindo os quatro textos. ' : ''}{notas.naturalidade <= 2 ? 'Conte mais sobre o seu jeito em Personalidade.' : ''}</div>}
        <div className="row wrap"><button className="btn good lg" disabled={aprovando || NOTAS.some(([k]) => !notas[k]) || (!conversou && clone.estado !== 'aprovado')} onClick={() => void aprovar()}>{aprovando && <Spinner />} {clone.estado === 'aprovado' ? 'Atualizar avaliação' : 'Aprovar este clone'}</button>{!conversou && clone.estado !== 'aprovado' && <span className="small muted">Converse com ele primeiro.</span>}</div>
      </div>
    </div>
  );
}
