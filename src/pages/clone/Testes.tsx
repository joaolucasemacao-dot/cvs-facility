import { useEffect, useRef, useState } from 'react';
import { Copy, Mic, Play, Volume2 } from 'lucide-react';
import { Empty, Field, Spinner, toast } from '../../components/ui';
import { conferir, type Item, type Veredito } from '../../sala/conferir';
import { erroDeCamera, gemeo, quando, type Painel } from '../../services/clone';
import { elenco, type Avaliacao, type Lista } from '../../services/personagens';
import { VozDoClone } from './Ajustes';
import { Chamada, type Fim } from './Chamada';
import { AjustesDela, Notas, alvoDe, useRetrato } from './Personagens';

const CRITERIOS = [['rosto', 'Realismo do rosto'], ['labios', 'Boca junto com a fala'], ['voz', 'Naturalidade da voz'], ['olhar', 'Contato visual'], ['escuta', 'Comportamento enquanto escuta'], ['rapidez', 'Tempo de resposta'], ['consistencia', 'É sempre a mesma pessoa']] as const;
const TOM: Record<Veredito, [string, string]> = { passou: ['Passou', 'good'], atencao: ['Atenção', 'warn'], falhou: ['Falhou', 'bad'], sem_medida: ['Não medido', ''] };
const ROTEIRO = ['Converse à vontade e faça uma pergunta rápida.', 'Conte algo sobre você e, mais tarde, pergunte se ela lembra.', 'Fale por cima dela no meio de uma resposta.', 'Fique uns segundos em silêncio e mude de assunto.', 'Conte uma notícia boa e uma triste. Repare no rosto dela.', 'Em Ajustes, derrube a conexão e veja se ela volta.'];
const ETAPAS: Record<string, string> = { turn_ms: 'Perceber que você terminou', asr_ms: 'Entender o que foi dito', llm_first_ms: 'Primeira palavra pensada', llm_sentence_ms: 'Primeira frase pensada', tts_first_ms: 'Voz da primeira frase', first_audio_ms: 'Total no servidor até o primeiro som', content_ms: 'Total até a resposta em si, depois da palavrinha de abertura' };

export function Testes({ painel }: { painel: Painel }) {
  const [l, setL] = useState<Lista | null>(null), [quem, setQuem] = useState(''), [ligada, setLigada] = useState(false), [fim, setFim] = useState<Fim | null>(null), [antes, setAntes] = useState<Avaliacao[]>([]), [erro, setErro] = useState('');
  const clones = painel.clones.filter((c) => c.posso && !c.revogadoEm && (c.estado === 'pronto' || c.estado === 'aprovado'));
  useEffect(() => { void elenco.lista().then((x) => { setL(x); setQuem((q) => q || (x.personagens.find((p) => !p.impedimento)?.id ?? (clones[0] ? `c:${clones[0].id}` : ''))); }, (e: Error) => setErro(e.message)); void elenco.avaliacoes().then(setAntes, () => undefined); /* só ao abrir */ }, []);
  const p = l?.personagens.find((x) => x.id === quem), clone = clones.find((c) => `c:${c.id}` === quem), foto = useRetrato('personagens', p?.motor === 'cvs' && !p.impedimento ? p.id : undefined, p?.rosto);
  if (erro) return <div className="banner bad">{erro}</div>;
  if (!l) return <div className="card row"><Spinner /> Abrindo…</div>;
  if (!l.personagens.length && !clones.length) return <div className="card"><Empty icon={<Play size={22} />} title="Ninguém para testar ainda" text="Crie uma personagem ou termine o seu clone. Depois volte aqui para medir a conversa." action={<a className="btn primary" href="#/clone/personagens">Ir para Personagens</a>} /></div>;
  const mudou = (n: typeof p) => n && setL((x) => x && { ...x, personagens: x.personagens.map((y) => (y.id === n.id ? n : y)) });
  return (
    <div className="stack">
      <div className="cl-dupla">
        <div className="card stack">
          <h2 style={{ fontSize: 21 }}>Testar uma conversa</h2>
          <p className="text2">Uma conversa de verdade, medida no seu aparelho. No fim você vê o que passou e dá as suas notas.</p>
          <Field label="Com quem"><select className="select" value={quem} onChange={(e) => setQuem(e.target.value)}>{l.personagens.length > 0 && <optgroup label="Personagens">{l.personagens.map((x) => <option key={x.id} value={x.id} disabled={!!x.impedimento}>{x.nome}{x.motor === 'nuance' ? ' (Nuance, inglês)' : ''}</option>)}</optgroup>}{clones.length > 0 && <optgroup label="Clones">{clones.map((c) => <option key={c.id} value={`c:${c.id}`}>{c.nome}</option>)}</optgroup>}</select></Field>
          <div><b className="small">Para medir tudo, durante a conversa:</b><ol className="small text2 ts-roteiro">{ROTEIRO.map((t) => <li key={t}>{t}</li>)}</ol></div>
          <div><button className="btn primary lg" disabled={!p && !clone} onClick={() => { setFim(null); setLigada(true); }}><Play size={20} /> Começar o teste</button></div>
        </div>
        <Aparelho />
      </div>
      {fim && <Resultado key={fim.relatorio.segundos + (fim.reuniao ?? '')} fim={fim} salvou={setAntes} />}
      {antes.length > 0 && <Anteriores l={antes} />}
      {ligada && (p || clone) && <Chamada teste alvo={p ? alvoDe(p, foto) : { nome: clone!.nome, foto: null, motor: 'cvs', abrir: async () => { const x = await gemeo.testar(clone!.id); return { id: x.reuniao.id, entrada: x.entrada }; }, sobreCamera: 'Sua câmera aparece só para você nesta tela. O clone não usa a imagem.' }}
        ajustes={(r) => (p ? <AjustesDela p={p} lista={l} reuniao={r} mudou={mudou} /> : <VozDoClone id={clone!.id} reuniao={r} />)} fim={(f) => { setLigada(false); setFim(f); }} />}
    </div>
  );
}

/** microfone e som deste aparelho, antes de culpar a conversa */
function Aparelho() {
  const [fase, setFase] = useState<'parado' | 'gravando' | 'pronto'>('parado'), [erro, setErro] = useState(''), [achado, setAchado] = useState(''), [som, setSom] = useState<string | null>(null), nivel = useRef<HTMLElement>(null), vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  useEffect(() => () => { if (som) URL.revokeObjectURL(som); }, [som]);
  const gravar = async () => {
    setErro(''); setAchado('');
    let faixa: MediaStream | null = null, ctx: AudioContext | null = null;
    try {
      faixa = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      ctx = new AudioContext(); const a = ctx.createAnalyser(); a.fftSize = 1024; ctx.createMediaStreamSource(faixa).connect(a);
      const partes: Blob[] = [], g = new MediaRecorder(faixa), d = new Float32Array(1024); let maior = 0;
      g.ondataavailable = (e) => partes.push(e.data);
      const acabou = new Promise<void>((ok) => { g.onstop = () => ok(); });
      setFase('gravando'); g.start();
      const ate = performance.now() + 4000;
      while (performance.now() < ate && vivo.current) { a.getFloatTimeDomainData(d); const v = Math.sqrt(d.reduce((t, x) => t + x * x, 0) / d.length); maior = Math.max(maior, v); if (nivel.current) nivel.current.style.width = `${Math.min(100, v * 700)}%`; await new Promise((ok) => setTimeout(ok, 60)); }
      g.stop(); await acabou;
      if (!vivo.current) return;
      const c = faixa.getAudioTracks()[0].getSettings();
      setSom(URL.createObjectURL(new Blob(partes, { type: g.mimeType }))); setFase('pronto');
      setAchado(`${maior < 0.004 ? 'Quase não chegou som. Veja se o microfone está no mudo.' : maior < 0.02 ? 'Som baixo. Chegue mais perto do microfone.' : 'Som bom.'} Cancelamento de eco ${c.echoCancellation ? 'ligado' : 'desligado'}, redução de ruído ${c.noiseSuppression ? 'ligada' : 'desligada'}.`);
    } catch (e) { if (vivo.current) { setErro(erroDeCamera(e)); setFase('parado'); } } finally { faixa?.getTracks().forEach((t) => t.stop()); void ctx?.close(); }
  };
  return (
    <div className="card stack">
      <h3 style={{ fontSize: 17 }}>Conferir este aparelho</h3>
      <p className="small text2">Fale por 4 segundos e ouça como a sua voz chega. Nada sai daqui.</p>
      <div className="cl-nivel"><i ref={nivel} /></div>
      <div className="row wrap"><button className="btn ghost" disabled={fase === 'gravando'} onClick={() => void gravar()}><Mic size={18} /> {fase === 'gravando' ? 'Gravando…' : 'Testar microfone'}</button><button className="btn ghost" onClick={() => void new Audio('./vozes/F3.mp3').play().catch(() => toast.err('O som não tocou neste aparelho.'))}><Volume2 size={18} /> Testar som</button></div>
      {som && fase === 'pronto' && <audio controls src={som} style={{ width: '100%' }} />}
      {achado && <p className="small" role="status">{achado}</p>}{erro && <div className="banner bad">{erro}</div>}
    </div>
  );
}

function SimNao({ v, por, texto }: { v?: boolean; por: (v: boolean) => void; texto: string }) {
  return <div className="row between wrap"><span className="bold small">{texto}</span><div className="seg" role="group" aria-label={texto}>{[true, false].map((x) => <button type="button" key={String(x)} className={`seg-b${v === x ? ' on' : ''}`} aria-pressed={v === x} onClick={() => por(x)}>{x ? 'Sim' : 'Não'}</button>)}</div></div>;
}

function Resultado({ fim, salvou }: { fim: Fim; salvou: (l: Avaliacao[]) => void }) {
  const [notas, setNotas] = useState<Record<string, number>>({}), [sim, setSim] = useState<{ contexto?: boolean; portugues?: boolean }>({}), [obs, setObs] = useState(''), [feito, setFeito] = useState(false), r = fim.relatorio, itens = conferir(r, sim);
  const emTexto = () => ['Teste de conversa por vídeo da CVS', new Date().toLocaleString('pt-BR'), ...itens.map((i) => `${i.nome}: ${TOM[i.veredito][0]}. ${i.valor}`), ...Object.entries(r.etapas).map(([k, v]) => `${ETAPAS[k]}: ${v.meio} ms`), ...CRITERIOS.map(([k, t]) => `${t}: ${notas[k] ?? 'sem nota'}`), obs].filter(Boolean).join('\n');
  const salvar = async () => { try { salvou(await elenco.avaliar(fim.reuniao!, { medido: r, notas: { ...notas, ...(sim.contexto === undefined ? {} : { contexto: sim.contexto ? 5 : 1 }), ...(sim.portugues === undefined ? {} : { portugues: sim.portugues ? 5 : 1 }) }, observacao: obs })); setFeito(true); toast.ok('Teste guardado.'); } catch (e) { toast.err((e as Error).message); } };
  return (
    <div className="card stack">
      <div className="row between wrap"><h2 style={{ fontSize: 21 }}>Resultado do teste</h2><button className="btn sm ghost" onClick={() => void navigator.clipboard.writeText(emTexto()).then(() => toast.ok('Relatório copiado.'), () => toast.err('Não consegui copiar.'))}><Copy size={16} /> Copiar relatório</button></div>
      <Tabela itens={itens} />
      {Object.keys(r.etapas).length > 0 && <div><b className="small">Onde o tempo da resposta foi gasto, no servidor</b><ul className="cl-lista">{Object.entries(r.etapas).map(([k, v]) => <li key={k}><span className="small grow">{ETAPAS[k]}</span><span className="small nowrap">{Math.round(v.meio).toLocaleString('pt-BR')} ms</span></li>)}</ul><p className="xsmall muted">Valores do meio. Algumas etapas acontecem ao mesmo tempo, por isso a soma passa do total.</p></div>}
      <div className="divider" />
      <h3 style={{ fontSize: 17 }}>A sua avaliação</h3>
      <SimNao texto="Ela usou algo que você contou antes?" v={sim.contexto} por={(contexto) => setSim({ ...sim, contexto })} />
      {r.motor === 'cvs' && <SimNao texto="Ela entendeu e falou bem português?" v={sim.portugues} por={(portugues) => setSim({ ...sim, portugues })} />}
      <Notas itens={CRITERIOS} notas={notas} por={setNotas} />
      <Field label="Observações"><textarea className="textarea" value={obs} maxLength={1000} onChange={(e) => setObs(e.target.value)} placeholder="O que incomodou? O que pareceu real?" /></Field>
      <div className="row wrap"><button className="btn primary" disabled={!fim.reuniao || feito} onClick={() => void salvar()}>{feito ? 'Guardado' : 'Guardar este teste'}</button>{!fim.reuniao && <span className="small muted">A conversa não chegou a abrir, então não há onde guardar.</span>}</div>
    </div>
  );
}

const Tabela = ({ itens }: { itens: Item[] }) => <ul className="cl-lista ts-itens">{itens.map((i) => <li key={i.nome}><div className="grow"><b className="small">{i.nome}</b><div className="small">{i.valor}</div><div className="xsmall muted">{i.regra}</div></div><span className={`chip ${TOM[i.veredito][1]}`}>{TOM[i.veredito][0]}</span></li>)}</ul>;

function Anteriores({ l }: { l: Avaliacao[] }) {
  const media = (n: Record<string, number>) => { const v = CRITERIOS.map(([k]) => n[k]).filter((x) => x > 0); return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : 'sem notas'; };
  return (
    <div className="card"><h3 style={{ fontSize: 17 }}>Testes guardados</h3>
      <table className="cl-tabela mt12"><thead><tr><th>Quando</th><th>Resposta</th><th>Interrupção</th><th>Vídeo</th><th>Sua nota</th></tr></thead>
        <tbody>{l.map((a) => <tr key={a.id}><td><b className="small">{a.com.replace(/^Teste d[eo] /, '')}</b><div className="xsmall muted">{quando(a.em)}</div></td><td data-t="Resposta">{a.medido.resposta ? `${a.medido.resposta.meio} ms` : 'não medida'}</td><td data-t="Interrupção">{(a.medido.corteVoz ?? a.medido.corteBotao) ? `${(a.medido.corteVoz ?? a.medido.corteBotao)!.meio} ms` : 'não medida'}</td><td data-t="Vídeo">{a.medido.quadros ? `${a.medido.quadros.meio} quadros/s` : 'não medido'}</td><td data-t="Sua nota">{media(a.notas ?? {})}</td></tr>)}</tbody></table>
    </div>
  );
}
