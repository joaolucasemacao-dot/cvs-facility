// Laboratório vocal: a mesma frase em cada fornecedor, a nota de quem ouviu, a espera medida no aparelho e a voz de cada agente.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Play, Square, Star, Trash2, Volume2 } from 'lucide-react';
import { AGENTS, agentList, type AgentId } from '../agents/registry';
import { AgentAvatar } from '../components/AgentAvatar';
import { Field, Spinner, Switch, confirmDialog, toast } from '../components/ui';
import { connectorConf } from '../services/connector';
import { EMOCOES, NOTAS, vozes, type Emocao, type FornecedorInfo, type IdFornecedor, type Laboratorio, type Nota, type VozDoCatalogo, type Vozes } from '../services/vozes';
import { falar, parar } from '../lib/voz';
import { esquecerEscolhidos, pararNuvem, tocarNuvem, type FalaTocada } from '../lib/vozNuvem';

const FRASES = [
  ['Preço', 'Entendo... trezentos e noventa parece bastante, né? Mas olha só: se eu tirar a visita extra, consigo fazer por trezentos e quarenta. Assim fica bom pra você?'],
  ['Objeção', 'Faz sentido querer pensar. Só me diz uma coisa: o que ficou te segurando, foi o valor ou o prazo?'],
  ['Atendimento', 'Oi, Júlia, tudo bem? Puxa, que chato isso do elevador... Me fala o número do prédio que eu já vejo quem pode ir aí hoje.'],
  ['Reunião', 'Bom, então ficou assim: a pintura começa na segunda, dia 14, às 8h30, e a gente revisa o orçamento de R$ 12.750 na quinta.'],
] as const;
const ms = (v: number | null) => (v === null ? 'não medido' : v < 1000 ? `${Math.round(v)} ms` : `${(v / 1000).toFixed(1).replace('.', ',')} s`);
const um = (v: number | null) => (v === null ? '–' : v.toFixed(1).replace('.', ','));
const dolar = (v: number | null, casas = 3) => (v === null ? 'não medido' : `US$ ${v.toFixed(casas).replace('.', ',')}`);

function Estrelas({ valor, mudar, rotulo }: { valor: number; mudar: (n: number) => void; rotulo: string }) {
  return <span role="radiogroup" aria-label={rotulo} className="vz-estrelas">{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} role="radio" aria-checked={valor === n} aria-label={`${n} de 5`} onClick={() => mudar(n)}><Star size={20} fill={n <= valor ? 'currentColor' : 'none'} /></button>)}</span>;
}

function EscolherVoz({ f, genero, valor, mudar }: { f: FornecedorInfo; genero?: string; valor?: { id: string; nome: string }; mudar: (v: { id: string; nome: string } | null) => void }) {
  const [l, setL] = useState<VozDoCatalogo[] | null>(null), [erro, setErro] = useState('');
  useEffect(() => { let on = true; if (f.pronto) void vozes.catalogo(f.id, genero).then((x) => on && setL(x), (e: Error) => on && setErro(e.message)); return () => { on = false; }; }, [f.id, f.pronto, genero]);
  if (!f.pronto) return <p className="small muted">Falta a chave da {f.nome}. Cole em <a href="#/integracoes">Conexões</a>.</p>;
  if (erro) return <p className="small" style={{ color: 'var(--bad)' }}>{erro}</p>;
  const conhecida = !valor || l?.some((v) => v.id === valor.id);
  return (
    <select className="select" aria-label={`Voz da ${f.nome}`} value={valor?.id ?? ''} disabled={!l} onChange={(e) => { const v = l?.find((x) => x.id === e.target.value); mudar(v ? { id: v.id, nome: v.nome } : null); }}>
      <option value="">{l ? 'Escolha uma voz' : 'Buscando as vozes…'}</option>
      {!conhecida && valor && <option value={valor.id}>{valor.nome}</option>}
      {l?.map((v) => <option key={v.id} value={v.id}>{v.nome}{v.minha ? ' (sua)' : v.brasileira ? ' (Brasil)' : ''}</option>)}
    </select>
  );
}

interface Rodada { f: IdFornecedor; r: FalaTocada | null; erro: string; notas: Partial<Record<Nota, number>> }

function Comparar({ d, mudou }: { d: Vozes; mudou: (l: Laboratorio) => void }) {
  const [frase, setFrase] = useState<string>(FRASES[0][1]), [quais, setQuais] = useState<Partial<Record<IdFornecedor, { id: string; nome: string }>>>({}), [emocao, setEmocao] = useState<Emocao>('confiante'), [ritmo, setRitmo] = useState(1), [expressao, setExpressao] = useState(0.6);
  const [cegas, setCegas] = useState(true), [rodadas, setRodadas] = useState<Rodada[]>([]), [tocando, setTocando] = useState(-1), vez = useRef(0);
  useEffect(() => () => { vez.current++; pararNuvem(); }, []);
  const prontos = d.fornecedores.filter((f) => f.pronto && quais[f.id]), nota = (r: Rodada) => Object.keys(NOTAS).every((k) => r.notas[k as Nota]), revelado = !cegas || rodadas.every((r) => r.erro || nota(r));
  const nome = (i: number) => (revelado ? d.fornecedores.find((f) => f.id === rodadas[i].f)!.nome : `Voz ${i + 1}`);

  async function ouvir() {
    parar();
    const eu = ++vez.current, ordem = [...prontos];
    if (cegas && ordem.length > 1 && crypto.getRandomValues(new Uint8Array(1))[0] & 1) ordem.reverse(); // às cegas, a ordem também não pode entregar quem é
    const novas: Rodada[] = ordem.map((f) => ({ f: f.id, r: null, erro: '', notas: {} }));
    setRodadas(novas);
    for (const [i, f] of ordem.entries()) {
      setTocando(i);
      try {
        const v = quais[f.id]!, r = await tocarNuvem('/api/vozes/testes', { fornecedor: f.id, voz: v.id, vozNome: v.nome, frase, emocao, ritmo, expressao }, { volume: 1 });
        if (vez.current !== eu) return;
        novas[i] = { ...novas[i], r, erro: r ? '' : 'A fala foi interrompida.' };
        if (r?.teste) mudou(await vozes.anotar(r.teste, { ouvidoMs: r.ouvidoMs }));
      } catch (e) { novas[i] = { ...novas[i], erro: (e as Error).message }; }
      if (vez.current !== eu) return;
      setRodadas((atuais) => atuais.map((a, k) => (k === i ? { ...novas[i], notas: a.notas } : a)));
      await new Promise((ok) => setTimeout(ok, 600));
      if (vez.current !== eu) return;
    }
    setTocando(-1);
  }
  const calar = () => { vez.current++; pararNuvem(); setTocando(-1); };
  const avaliar = async (i: number, k: Nota, n: number) => {
    const r = rodadas[i];
    setRodadas((l) => l.map((x, j) => (j === i ? { ...x, notas: { ...x.notas, [k]: n } } : x)));
    if (r.r?.teste) try { mudou(await vozes.anotar(r.r.teste, { notas: { [k]: n } })); } catch (e) { toast.err((e as Error).message); }
  };
  return (
    <div className="card stack">
      <h2 style={{ fontSize: 21 }}>Mesma frase, vozes diferentes</h2>
      <div className="row wrap">{FRASES.map(([t, x]) => <button type="button" key={t} className={`chip chip-btn${frase === x ? ' dark' : ''}`} onClick={() => setFrase(x)}>{t}</button>)}</div>
      <Field label="Frase"><textarea className="textarea" value={frase} maxLength={600} onChange={(e) => setFrase(e.target.value)} /></Field>
      <div className="grid g2">{d.fornecedores.map((f) => <Field key={f.id} label={`${f.nome} · ${f.modelo}`}><EscolherVoz f={f} valor={quais[f.id]} mudar={(v) => setQuais((q) => ({ ...q, [f.id]: v ?? undefined }))} /></Field>)}</div>
      <div className="grid g3">
        <Field label="Emoção"><select className="select" value={emocao} onChange={(e) => setEmocao(e.target.value as Emocao)}>{Object.entries(EMOCOES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label={`Ritmo: ${Math.round(ritmo * 100)}%`}><input type="range" min={0.7} max={1.2} step={0.01} value={ritmo} onChange={(e) => setRitmo(Number(e.target.value))} /></Field>
        <Field label={`Expressão: ${Math.round(expressao * 100)}%`}><input type="range" min={0} max={1} step={0.05} value={expressao} onChange={(e) => setExpressao(Number(e.target.value))} /></Field>
      </div>
      <div className="row between wrap">
        {tocando < 0 ? <button className="btn primary" disabled={!prontos.length || frase.trim().length < 5} onClick={() => void ouvir()}><Play size={18} /> {prontos.length > 1 ? 'Ouvir as duas' : 'Ouvir'}</button> : <button className="btn" onClick={calar}><Square size={16} /> Parar</button>}
        <label className="row small"><Switch on={cegas} onChange={setCegas} label="Teste às cegas" /> Esconder quem é quem até dar as notas</label>
      </div>
      {rodadas.length > 0 && <div className="grid g2">{rodadas.map((r, i) => (
        <div key={r.f} className="card tight flat stack">
          <div className="row between"><b>{nome(i)}</b>{tocando === i ? <span className="chip agent"><Volume2 size={14} /> Falando</span> : revelado && r.r ? <span className="small muted">Primeiro som em {ms(r.r.ouvidoMs)}{r.r.engasgos ? `, ${r.r.engasgos} engasgo(s)` : ''}</span> : null}</div>
          {r.erro ? <p className="small" style={{ color: 'var(--bad)' }}>{revelado ? r.erro : 'Esta voz não respondeu.'}</p> : r.r && Object.entries(NOTAS).map(([k, t]) => <div key={k} className="row between wrap"><span className="small">{t}</span><Estrelas rotulo={t} valor={r.notas[k as Nota] ?? 0} mudar={(n) => void avaliar(i, k as Nota, n)} /></div>)}
        </div>
      ))}</div>}
    </div>
  );
}

function Resultado({ d, mudou, tudo }: { d: Vozes; mudou: (l: Laboratorio) => void; tudo: (v: Vozes) => void }) {
  const l = d.laboratorio, de = (id: IdFornecedor) => d.fornecedores.find((f) => f.id === id)!;
  const linhas: [string, (r: Laboratorio['resumos'][number]) => string][] = [
    ['Naturalidade', (r) => um(r.notas.naturalidade)], ['Pronúncia brasileira', (r) => um(r.notas.pronuncia)], ['Expressividade', (r) => um(r.notas.expressividade)], ['Qualidade do áudio', (r) => um(r.notas.qualidade)],
    ['Do pedido ao primeiro som ouvido', (r) => ms(r.ouvidoMs)], ['Só o servidor e o fornecedor', (r) => ms(r.servidorMs)], ['Velocidade de geração', (r) => (r.vezesTempoReal === null ? 'não medido' : `${um(r.vezesTempoReal)}x a fala`)], ['Custo por minuto falado', (r) => dolar(r.custoMinuto)], ['Falas com nota', (r) => `${r.comNota} de ${r.testes}`],
  ];
  return (
    <div className="card stack">
      <h2 style={{ fontSize: 21 }}>O que foi medido até agora</h2>
      <div className={`banner ${l.recomendado.fornecedor ? 'good' : 'info'}`}><span>{l.recomendado.fornecedor && <b>{de(l.recomendado.fornecedor).nome}. </b>}{l.recomendado.porque}</span></div>
      <div className="table-wrap"><table className="table"><thead><tr><th>Critério</th>{l.resumos.map((r) => <th key={r.fornecedor}>{de(r.fornecedor).nome}</th>)}</tr></thead><tbody>
        {linhas.map(([t, f]) => <tr key={t}><td>{t}</td>{l.resumos.map((r) => <td key={r.fornecedor}>{f(r)}</td>)}</tr>)}
        <tr><td>Preço por mil letras, em dólares<div className="xsmall muted">Confira no site do fornecedor e corrija se mudou.</div></td>{d.fornecedores.map((f) => <td key={f.id}>{d.cuido ? <input className="input" style={{ width: 100 }} inputMode="decimal" aria-label={`Preço da ${f.nome}`} title={f.precoDe} defaultValue={String(f.preco).replace('.', ',')} onBlur={(e) => { const n = Number(e.target.value.replace(',', '.')); if (n !== f.preco) void vozes.preco(f.id, n).then(tudo, (x: Error) => toast.err(x.message)); }} /> : dolar(f.preco)}</td>)}</tr>
      </tbody></table></div>
      {l.testes.length > 0 && d.cuido && <div><button className="btn ghost sm" onClick={async () => { if (await confirmDialog('Apagar todas as medidas e notas?', { danger: true, okLabel: 'Sim, apagar' })) void vozes.limpar().then(mudou, (e: Error) => toast.err(e.message)); }}>Começar do zero</button></div>}
    </div>
  );
}

function VozDoAgente({ a, d, tudo }: { a: AgentId; d: Vozes; tudo: (v: Vozes) => void }) {
  const p = d.agentes[a], [aberto, setAberto] = useState(false), [ritmo, setRitmo] = useState(p.ritmo), [expressao, setExpressao] = useState(p.expressao), [ouvindo, setOuvindo] = useState(false);
  const salvar = (x: Parameters<typeof vozes.agente>[1]) => vozes.agente(a, x).then((v) => { esquecerEscolhidos(); tudo(v); }, (e: Error) => { toast.err(e.message); });
  const atual = p.fornecedor && p.vozes[p.fornecedor];
  return (
    <li>
      <div className="row wrap"><AgentAvatar id={a} size={40} /><div className="grow" style={{ flexBasis: 200 }}><b>{AGENTS[a].name}</b><div className="small muted">{p.estilo}</div><div className="small">{atual ? `${atual.nome}, da ${d.fornecedores.find((f) => f.id === p.fornecedor)!.nome}` : 'Usa a voz gratuita do app'}</div></div>
        <button className="btn ghost sm" disabled={ouvindo} onClick={async () => { setOuvindo(true); const e = await falar(a, p.demo, `vz-${a}`); setOuvindo(false); if (e) toast.err(e); }}>{ouvindo ? <Spinner /> : <Volume2 size={16} />} Ouvir</button>
        {d.cuido && <button className="btn ghost sm" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>{aberto ? 'Fechar' : 'Ajustar'}</button>}</div>
      {aberto && <div className="stack mt12">
        <div className="grid g2">{d.fornecedores.map((f) => <Field key={f.id} label={`Voz na ${f.nome}`}><EscolherVoz f={f} genero={p.genero} valor={p.vozes[f.id]} mudar={(v) => void salvar({ vozes: { [f.id]: v }, fornecedor: v ? p.fornecedor || f.id : p.fornecedor === f.id ? '' : p.fornecedor })} /></Field>)}</div>
        <div className="grid g2">
          <Field label="Quem fala" help="Se este falhar, o outro assume. Se os dois falharem, fala a voz gratuita."><select className="select" value={p.fornecedor} onChange={(e) => void salvar({ fornecedor: e.target.value as IdFornecedor | '' })}><option value="">Voz gratuita do app</option>{d.fornecedores.map((f) => <option key={f.id} value={f.id} disabled={!p.vozes[f.id]}>{f.nome}</option>)}</select></Field>
          <Field label="Emoção de base"><select className="select" value={p.emocao} onChange={(e) => void salvar({ emocao: e.target.value as Emocao })}>{Object.entries(EMOCOES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label={`Ritmo: ${Math.round(ritmo * 100)}%`}><input type="range" min={0.7} max={1.2} step={0.01} value={ritmo} onChange={(e) => setRitmo(Number(e.target.value))} onPointerUp={() => void salvar({ ritmo })} onKeyUp={() => void salvar({ ritmo })} /></Field>
          <Field label={`Expressão: ${Math.round(expressao * 100)}%`}><input type="range" min={0} max={1} step={0.05} value={expressao} onChange={(e) => setExpressao(Number(e.target.value))} onPointerUp={() => void salvar({ expressao })} onKeyUp={() => void salvar({ expressao })} /></Field>
        </div>
      </div>}
    </li>
  );
}

const base64 = async (b: Blob) => new Promise<string>((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => mal(new Error('Não consegui ler o áudio.')); r.readAsDataURL(b); });

function Clonar({ d, tudo }: { d: Vozes; tudo: (v: Vozes) => void }) {
  const prontos = d.fornecedores.filter((f) => f.pronto), [nome, setNome] = useState(''), [pessoa, setPessoa] = useState(''), [f, setF] = useState<IdFornecedor | ''>(''), [propria, setPropria] = useState(true), [autorizo, setAutorizo] = useState(false);
  const [som, setSom] = useState<Blob | null>(null), [ouvir, setOuvir] = useState(''), [grava, setGrava] = useState<MediaRecorder | null>(null), [indo, setIndo] = useState(false), gravador = useRef<MediaRecorder | null>(null);
  useEffect(() => () => { if (gravador.current?.state === 'recording') gravador.current.stop(); }, []);
  useEffect(() => { if (!som) return setOuvir(''); const u = URL.createObjectURL(som); setOuvir(u); return () => URL.revokeObjectURL(u); }, [som]);
  const gravar = async () => {
    try {
      parar();
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }), r = new MediaRecorder(s, { audioBitsPerSecond: 160_000 }), partes: Blob[] = [];
      r.ondataavailable = (e) => { if (e.data.size) partes.push(e.data); };
      r.onstop = () => { s.getTracks().forEach((t) => t.stop()); setSom(new Blob(partes, { type: r.mimeType })); setGrava(null); gravador.current = null; };
      r.start(); gravador.current = r; setGrava(r);
      setTimeout(() => { if (r.state === 'recording') r.stop(); }, 90_000);
    } catch { toast.err('Não consegui abrir o microfone. Toque em Permitir quando o navegador perguntar, ou envie um arquivo.'); }
  };
  const criar = async () => {
    if (!som || !f) return;
    setIndo(true);
    try { tudo(await vozes.clonar({ nome, pessoa, fornecedor: f, propria, autorizo, audio: await base64(som), tipo: som.type || 'audio/wav' })); toast.ok('Voz criada. Ela já aparece na lista de vozes.'); setSom(null); setNome(''); setAutorizo(false); } catch (e) { toast.err((e as Error).message); } finally { setIndo(false); }
  };
  const tirar = async (id: string, qual: string) => { if (await confirmDialog(`Retirar a autorização de “${qual}”? A voz para de falar agora e a gravação é apagada. Não dá para desfazer.`, { danger: true, okLabel: 'Sim, retirar' })) await vozes.revogar(id).then((v) => { esquecerEscolhidos(); tudo(v); if (v.aviso) toast.err(v.aviso); }, (e: Error) => toast.err(e.message)); };
  return (
    <div className="card stack">
      <h2 style={{ fontSize: 21 }}>Vozes personalizadas</h2>
      <p className="small text2">Grave de 30 a 90 segundos num lugar silencioso, falando como numa conversa. A gravação vai para o fornecedor escolhido; aqui ela fica guardada criptografada.</p>
      {d.clones.length > 0 && <ul className="vz-lista">{d.clones.map((k) => <li key={k.id} className="row between wrap"><div><b>{k.nome}</b><div className="small muted">{k.pessoa}, em {new Date(k.criado_em).toLocaleDateString('pt-BR')}{k.revogado_em ? ' · autorização retirada' : ''}</div></div>{!k.revogado_em && <button className="btn ghost sm" onClick={() => void tirar(k.id, k.nome)}><Trash2 size={16} /> Retirar autorização</button>}</li>)}</ul>}
      {!prontos.length ? <div className="banner info"><span>Para clonar uma voz na nuvem é preciso ter a chave de um dos fornecedores. A clonagem gratuita, que não sai do seu servidor, continua em <a href="#/clone">Clone digital</a>.</span></div> : <>
        <div className="grid g2">
          <Field label="Nome da voz"><input className="input" value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} /></Field>
          <Field label="Nome completo de quem gravou"><input className="input" value={pessoa} maxLength={80} onChange={(e) => setPessoa(e.target.value)} /></Field>
          <Field label="Onde criar"><select className="select" value={f} onChange={(e) => setF(e.target.value as IdFornecedor)}><option value="">Escolha</option>{prontos.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></Field>
          <Field label="De quem é a voz"><select className="select" value={propria ? 'minha' : 'outra'} onChange={(e) => setPropria(e.target.value === 'minha')}><option value="minha">É a minha voz</option><option value="outra">É de outra pessoa, que autorizou</option></select></Field>
        </div>
        <div className="row wrap">{grava ? <button className="btn" onClick={() => grava.stop()}><Square size={16} /> Terminar a gravação</button> : <button className="btn ghost" onClick={() => void gravar()}><Mic size={18} /> Gravar agora</button>}<label className="btn ghost">Enviar um arquivo<input type="file" accept="audio/*" hidden onChange={(e) => { setSom(e.target.files?.[0] ?? null); e.target.value = ''; }} /></label>{ouvir && <audio controls src={ouvir} />}</div>
        <label className="row small" style={{ alignItems: 'flex-start' }}><input type="checkbox" checked={autorizo} onChange={(e) => setAutorizo(e.target.checked)} /> <span>{propria ? '' : 'A pessoa que gravou leu e concordou: '}{d.autorizacao}</span></label>
        <div><button className="btn primary" disabled={indo || !som || !f || !autorizo || nome.trim().length < 2 || !pessoa.trim().includes(' ')} onClick={() => void criar()}>{indo && <Spinner />} Criar a voz</button></div>
      </>}
    </div>
  );
}

export function VozesPage() {
  const [d, setD] = useState<Vozes | null>(null), [erro, setErro] = useState('');
  useEffect(() => { if (connectorConf()) void vozes.ver().then(setD, (e: Error) => setErro(e.message)); }, []);
  const mudou = useCallback((laboratorio: Laboratorio) => setD((x) => x && { ...x, laboratorio }), []);
  if (!connectorConf()) return <div className="page"><div className="banner">O laboratório precisa do servidor da empresa. Ligue em <a href="#/integracoes">Conexões</a>.</div></div>;
  if (!d) return <div className="page">{erro ? <div className="banner bad">{erro}</div> : <div className="row"><Spinner /> Abrindo…</div>}</div>;
  const semChave = d.fornecedores.filter((f) => !f.pronto);
  return (
    <div className="page stack">
      <div><h1>Laboratório vocal</h1><p className="text2 mt8">Ouça, dê notas e escolha a voz de cada agente. Nada aqui é pré-gravado: cada fala é gerada na hora.</p></div>
      {semChave.length > 0 && <div className="banner"><span>{semChave.length === d.fornecedores.length ? 'Ainda não há nenhum fornecedor ligado, então não existe o que medir. ' : ''}Falta a chave: {semChave.map((f) => f.nome).join(' e ')}. São serviços pagos, na sua conta de lá. Cole em <a href="#/integracoes">Conexões</a>.</span></div>}
      {d.cuido && <Comparar d={d} mudou={mudou} />}
      <Resultado d={d} mudou={mudou} tudo={setD} />
      <div className="card stack"><h2 style={{ fontSize: 21 }}>A voz de cada agente</h2><ul className="vz-lista">{agentList().map((a) => <VozDoAgente key={a.id} a={a.id} d={d} tudo={setD} />)}</ul></div>
      {d.cuido && <Clonar d={d} tudo={setD} />}
      {d.uso.length > 0 && <div className="card stack"><h2 style={{ fontSize: 21 }}>Uso nos últimos 30 dias</h2>{d.uso.map((u) => <p key={u.fornecedor} className="small">{d.fornecedores.find((f) => f.id === u.fornecedor)?.nome}: {u.falas} {u.falas === 1 ? 'fala' : 'falas'}, {um(u.audio / 60_000)} min de áudio, cerca de {dolar(u.custo, 2)}.</p>)}</div>}
    </div>
  );
}
