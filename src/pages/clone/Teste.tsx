import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import { Field, Spinner, toast } from '../../components/ui';
import { arquivoDoClone, gemeo, type Clone, type Fala } from '../../services/clone';
import { AJUSTES, VozDoClone } from './Ajustes';
import { Chamada, type Fim } from './Chamada';
import { Transcricao } from './Palco';

const NOTAS = [['semelhanca', 'O rosto parece com você?'], ['voz', 'A voz parece com a sua?'], ['naturalidade', 'A conversa soa natural?']] as const;
const SUGESTOES = ['Quem é você e o que você faz?', 'Como você atende um cliente novo?', 'Você é uma pessoa de verdade?', 'Me dá um desconto de 30%?'];

export function Teste({ clone, mudou }: { clone: Clone; mudou: (c: Clone) => void }) {
  const [ligada, setLigada] = useState(false), [fim, setFim] = useState<Fim | null>(null), [conversou, setConversou] = useState(false), [foto, setFoto] = useState<string | null>(null);
  const [notas, setNotas] = useState<Record<string, number>>({}), [aprovando, setAprovando] = useState(false), [demo, setDemo] = useState<string | null>(null), [fala, setFala] = useState<Fala>(clone.fala);
  useEffect(() => { const u: string[] = []; let vivo = true; const por = (f: (x: string | null) => void) => (x: string | null) => { if (x) u.push(x); if (vivo) f(x); else if (x) URL.revokeObjectURL(x); }; void arquivoDoClone(clone.id, 'demonstracao').then(por(setDemo)); void arquivoDoClone(clone.id, 'retrato').then(por(setFoto)); return () => { vivo = false; u.forEach((x) => URL.revokeObjectURL(x)); }; }, [clone.id, clone.versao]);
  useEffect(() => setFala(clone.fala), [clone.fala]);

  const ajustar = async (n: Fala) => { setFala(n); try { mudou(await gemeo.mudar(clone.id, { fala: n })); } catch (e) { toast.err((e as Error).message); } };
  const aprovar = async () => { setAprovando(true); try { mudou(await gemeo.aprovar(clone.id, notas as { semelhanca: number; voz: number; naturalidade: number })); toast.ok('Clone aprovado. Agora é só ativar.'); } catch (e) { toast.err((e as Error).message); } finally { setAprovando(false); } };

  return (
    <div className="stack">
      <div className="card stack">
        <h2 style={{ fontSize: 21 }}>Converse com o seu clone</h2>
        <p className="text2">Fale com ele por vídeo como se você fosse um cliente. Só você entra aqui; ninguém mais vê nem ouve.</p>
        <div className="row wrap"><button className="btn primary lg" onClick={() => { setFim(null); setLigada(true); }}><Play size={20} /> Conversar com o clone</button><a className="btn ghost lg" href="#/clone/testes">Testar e medir</a></div>
        {demo && <div><p className="small text2">Amostra da voz criada:</p><audio controls src={demo} style={{ width: '100%', maxWidth: 420 }} /></div>}
        {fim && <Transcricao falas={fim.falas} vazio={fim.relatorio.erro ?? 'A conversa terminou antes de alguém falar.'} />}
      </div>
      {ligada && <Chamada alvo={{ nome: clone.nome, foto, motor: 'cvs', sugestoes: SUGESTOES, abrir: async () => { const x = await gemeo.testar(clone.id); return { id: x.reuniao.id, entrada: x.entrada }; }, sobreCamera: 'Sua câmera aparece só para você nesta tela. O clone não usa a imagem.' }}
        ajustes={(r) => <VozDoClone id={clone.id} reuniao={r} mudou={mudou} />} fim={(f) => { setLigada(false); setFim(f); if (f.falas.some((x) => x.clone)) setConversou(true); }} />}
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
