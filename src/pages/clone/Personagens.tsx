import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, Copy, Play, Plus, Trash2, Upload, Video, Volume2 } from 'lucide-react';
import { Empty, Field, Spinner, Switch, Tabs, confirmDialog, toast } from '../../components/ui';
import { go } from '../../components/router';
import { quando, type Fala, type Persona } from '../../services/clone';
import { elenco, retrato, type Conversa, type Lista, type Memorias, type Personagem } from '../../services/personagens';
import { AGENTS, agentList, type AgentId } from '../../agents/registry';
import { vozes as naNuvem, type Vozes as DaNuvem } from '../../services/vozes';
import { Chamada, type Alvo, type Fim } from './Chamada';
import { DA_VOZ_PRONTA, VozNaChamada } from './Ajustes';
import { ESCOLHAS, Jeito, Limites, Saberes } from './Personalidade';
import { Transcricao, type Fala as Linha } from './Palco';

export function useRetrato(de: 'personagens' | 'corpos', id: string | undefined, versao = '') {
  const [u, setU] = useState<string | null>(null);
  useEffect(() => { setU(null); if (!id) return; let x: string | null = null, vivo = true; void retrato(de, id).then((v) => { x = v; if (vivo) setU(v); else if (v) URL.revokeObjectURL(v); }); return () => { vivo = false; if (x) URL.revokeObjectURL(x); }; }, [de, id, versao]);
  return u;
}
function Retrato({ de, id, nome, versao, classe = 'ps-foto' }: { de: 'personagens' | 'corpos'; id?: string; nome: string; versao?: string; classe?: string }) {
  const u = useRetrato(de, id, versao);
  return u ? <img src={u} alt="" className={classe} /> : <span className={classe} aria-hidden>{nome[0]?.toUpperCase()}</span>;
}
export const temVozPronta = (p: Personagem) => p.voz.startsWith('pronta:');

/** o que a chamada precisa para conversar com esta personagem */
export function alvoDe(p: Personagem, foto: string | null): Alvo {
  return {
    nome: p.nome, foto, motor: p.motor,
    abrir: async () => { const x = await elenco.conversar(p.id); return { id: x.reuniao.id, entrada: x.entrada }; },
    passe: async () => (await elenco.passeDaNuance(p.id, true)).token, guardar: (d) => elenco.registrar(p.id, d),
    sobreCamera: p.motor === 'nuance' ? 'Com a câmera ligada, a sua imagem vai para a Nuance, que cuida desta conversa.' : `Com a câmera ligada, ${p.nome} percebe se você está na frente da tela e se sorri. A imagem não é gravada.`,
    sugestoes: p.motor === 'nuance' ? ['Who are you and what do you do?', 'Tell me something interesting.'] : ['Quem é você e o que você faz?', 'Me conta uma história curta.', 'Você é uma pessoa de verdade?'],
  };
}

/** Ajustes dentro da chamada: a voz muda na hora; quem ela é e que voz usa, na próxima conversa. */
export function AjustesDela({ p, lista, reuniao, mudou }: { p: Personagem; lista: Lista | null; reuniao: string | null; mudou: (p: Personagem) => void }) {
  const [mem, setMem] = useState<Memorias | null>(null), [salvo, setSalvo] = useState('');
  useEffect(() => { void elenco.memorias(p.id).then(setMem, () => undefined); }, [p.id]);
  const salvar = async (d: Partial<Personagem>) => { try { mudou(await elenco.salvar(p.id, d)); setSalvo('Guardado. Vale a partir da próxima conversa.'); } catch (e) { setSalvo((e as Error).message); } };
  return (
    <>
      {p.motor === 'cvs' && p.posso && <VozNaChamada inicial={p.fala} quais={temVozPronta(p) ? DA_VOZ_PRONTA : undefined} reuniao={reuniao} salvar={async (f: Fala) => mudou(await elenco.salvar(p.id, { fala: f }))} />}
      {p.motor === 'cvs' && p.posso && lista && <label>Voz<select value={p.voz} onChange={(e) => void salvar({ voz: e.target.value })}><Vozes lista={lista} atual={p.voz} /></select></label>}
      {p.posso && ESCOLHAS.map((e) => <label key={e.k}>{e.titulo}<select value={p.persona[e.k] ?? e.op[1][0]} onChange={(x) => void salvar({ persona: { ...p.persona, [e.k]: x.target.value } })}>{e.op.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select></label>)}
      {mem && <div className="linha"><span><b>Lembrar de mim</b><small>Ela guarda o que você contar, só para as suas conversas.</small></span><Switch on={mem.ligada} label="Lembrar de mim" onChange={(v) => void elenco.lembrar(p.id, v).then((m) => { setMem(m); setSalvo(v ? 'Ela vai lembrar a partir da próxima conversa.' : 'O que ela lembrava de você foi apagado.'); }, (e: Error) => setSalvo(e.message))} /></div>}
      {salvo && <small role="status">{salvo}</small>}
    </>
  );
}

function Vozes({ lista, atual }: { lista: Lista; atual: string }) {
  const clones = lista.corpos.filter((c) => !c.sintetico), conhecida = lista.vozes.some((v) => v.id === atual) || lista.corpos.some((c) => c.id === atual);
  return <>{!conhecida && <option value={atual}>Escolha uma voz</option>}<optgroup label="Vozes prontas (respondem mais rápido)">{lista.vozes.map((v) => <option key={v.id} value={v.id}>{v.nome}</option>)}</optgroup>{clones.length > 0 && <optgroup label="Vozes clonadas">{clones.map((c) => <option key={c.id} value={c.id}>Voz de {c.nome}</option>)}</optgroup>}{lista.corpos.some((c) => c.sintetico) && <optgroup label="Vozes dos rostos prontos">{lista.corpos.filter((c) => c.sintetico).map((c) => <option key={c.id} value={c.id}>Voz original de {c.nome}</option>)}</optgroup>}</>;
}

export function Personagens({ dono, ligado }: { dono: boolean; ligado: boolean }) {
  const [l, setL] = useState<Lista | null>(null), [erro, setErro] = useState('');
  const buscar = useCallback(() => elenco.lista().then((x) => { setL(x); setErro(''); }, (e: Error) => setErro(e.message)), []);
  useEffect(() => { void buscar(); }, [buscar]);
  if (erro) return <div className="banner bad"><span className="grow">{erro}</span><button className="btn sm ghost" onClick={() => void buscar()}>Tentar de novo</button></div>;
  if (!l) return <div className="card row"><Spinner /> Abrindo…</div>;
  const semRosto = !l.corpos.length && !l.nuance.ligada;
  return (
    <div className="stack">
      {l.personagens.length > 0 && <div className="row between wrap"><p className="text2">Converse por vídeo, em português, com quem você criar.</p><button className="btn primary" disabled={!ligado || semRosto} onClick={() => go('/clone/p/nova')}><Plus size={18} /> Nova personagem</button></div>}
      {!l.personagens.length && <div className="card"><Empty icon={<Video size={22} />} title="Crie a sua primeira personagem" text={semRosto ? 'Primeiro instale um rosto pronto, logo abaixo. Ou use o seu próprio clone, quando ele estiver aprovado.' : 'Dê um nome, um jeito e um objetivo. Em um minuto vocês estão conversando por vídeo.'} action={<button className="btn primary lg" disabled={!ligado || semRosto} onClick={() => go('/clone/p/nova')}><Plus size={20} /> Criar personagem</button>} /></div>}
      <div className="ps-grade">
        {l.personagens.map((p) => (
          <a key={p.id} className="ps-cartao" href={`#/clone/p/${p.id}`}>
            <Retrato de="personagens" id={p.motor === 'cvs' && !p.impedimento ? p.id : undefined} nome={p.nome} versao={p.rosto} />
            <div className="ps-texto"><b>{p.nome}</b><p>{p.objetivo || 'Sem objetivo definido'}</p><span className={`chip ${p.impedimento ? 'bad' : p.liberado ? 'good' : ''}`}>{p.impedimento ? 'Precisa de atenção' : p.liberado ? 'No ar para clientes' : p.motor === 'nuance' ? 'Nuance, em inglês' : 'Só para a equipe'}</span></div><ChevronRight size={20} />
          </a>
        ))}
      </div>
      {l.faltam.length > 0 && <Corpos faltam={l.faltam} dono={dono} feito={buscar} />}
    </div>
  );
}

function Corpos({ faltam, dono, feito }: { faltam: Lista['faltam']; dono: boolean; feito: () => Promise<void> }) {
  const campo = useRef<HTMLInputElement>(null), [indo, setIndo] = useState(false);
  const mandar = async (fs: FileList | null) => { if (!fs?.length) return; setIndo(true); try { for (const f of [...fs]) { await elenco.instalar(f); toast.ok(`${f.name} instalado.`); } await feito(); } catch (e) { toast.err((e as Error).message); } finally { setIndo(false); if (campo.current) campo.current.value = ''; } };
  return (
    <div className="card stack">
      <h3 style={{ fontSize: 17 }}>Rostos prontos</h3>
      <p className="small text2">São pessoas que não existem, criadas por computador. Só entram os arquivos originais da CVS: o servidor confere cada um.</p>
      <ul className="cl-lista">{faltam.map((k) => <li key={k.arquivo}><div className="grow"><b className="small">{k.nome}</b><div className="small text2">{k.descricao}</div></div><span className="xsmall muted nowrap">{k.arquivo}</span></li>)}</ul>
      <input ref={campo} type="file" hidden multiple accept=".cvs" onChange={(e) => void mandar(e.target.files)} />
      {dono ? <div><button className="btn ghost" disabled={indo} onClick={() => campo.current?.click()}>{indo ? <Spinner /> : <Upload size={18} />} Instalar rosto pronto</button></div> : <p className="small muted">Só o dono da conta instala rostos.</p>}
    </div>
  );
}

/** quem já trabalha na equipe vira personagem com um toque: o jeito vem pronto e tudo continua editável */
const EQUIPE: Record<AgentId, { objetivo: string; persona: Persona; voz: string }> = {
  joe: { objetivo: 'Entender o que o cliente precisa, tirar dúvidas e fechar a venda', voz: 'pronta:M3', persona: { formality: 'informal', humor: 'leve', pace: 'curta', personality: 'Confiante, simpático e persuasivo, sempre profissional. Tem interesse de verdade pelo problema da pessoa.', speaking_style: 'Reage ao que ouviu antes de responder. Fala de um jeito leve, com um “olha” ou um “entendi” de vez em quando.' } },
  mac: { objetivo: 'Conversar sobre redes sociais e transformar ideias em posts', voz: 'pronta:F3', persona: { formality: 'informal', humor: 'divertido', pace: 'curta', personality: 'Comunicativa, expressiva, carismática e moderna. Se anima com ideias boas.', speaking_style: 'Fala com energia, usa exemplos do dia a dia e pergunta o que a pessoa imaginou.' } },
  hamilton: { objetivo: 'Tirar dúvidas sobre notas fiscais e impostos da empresa', voz: 'pronta:M1', persona: { formality: 'equilibrado', humor: 'serio', pace: 'curta', personality: 'Firme, preciso e paciente.', speaking_style: 'Explica imposto em palavras simples e confere os números antes de dizer.' } },
  finn: { objetivo: 'Explicar o caixa da empresa e ajudar a decidir com calma', voz: 'pronta:M2', persona: { formality: 'equilibrado', humor: 'leve', pace: 'curta', personality: 'Maduro, calmo e claro.', speaking_style: 'Transforma número em conversa e mostra o que mudou.' } },
  op: { objetivo: 'Marcar, remarcar e lembrar compromissos', voz: 'pronta:F1', persona: { formality: 'equilibrado', humor: 'leve', pace: 'curta', personality: 'Objetiva, tranquila e organizada.', speaking_style: 'Confirma dia e hora e não enrola.' } },
  harvey: { objetivo: 'Explicar contratos em linguagem simples e apontar riscos', voz: 'pronta:M4', persona: { formality: 'formal', humor: 'serio', pace: 'curta', personality: 'Elegante, seguro e direto.', speaking_style: 'Diz primeiro o risco, depois a saída.', limits: 'Não substitui um advogado e não promete resultado.' } },
  sherlock: { objetivo: 'Conversar com candidatos e conhecer a experiência de cada um', voz: 'pronta:M5', persona: { formality: 'informal', humor: 'leve', pace: 'curta', personality: 'Leve, atento e curioso.', speaking_style: 'Pergunta uma coisa por vez e aprofunda o que chamou atenção.', limits: 'Não pergunta sobre idade, religião, filhos, saúde nem aparência.' } },
};

/** voz humana da nuvem: usa a voz que o administrador escolheu para um agente. A voz daqui continua de reserva. */
function VozDaNuvem({ fala, mudar }: { fala: Fala; mudar: (f: Fala) => void }) {
  const [v, setV] = useState<DaNuvem | null>(null);
  useEffect(() => { void naNuvem.ver().then(setV, () => undefined); }, []);
  if (!v) return null;
  const com = agentList().filter((a) => v.agentes[a.id]?.fornecedor), atual = fala.nuvem?.agente ?? '';
  if (!com.length && !atual) return <p className="small muted">Quer uma voz ainda mais humana? Ligue a Cartesia ou a ElevenLabs e escolha as vozes no <a href="#/vozes">Laboratório vocal</a>.</p>;
  return <Field label="Voz humana da nuvem" help="Paga por letra falada. Se falhar, ela continua com a voz acima até o fim da conversa."><select className="select" value={atual} onChange={(e) => mudar({ ...fala, nuvem: e.target.value ? { agente: e.target.value } : null })}><option value="">Não usar</option>{atual && !com.some((a) => a.id === atual) && <option value={atual}>{AGENTS[atual as AgentId]?.name ?? atual} (ainda sem voz escolhida)</option>}{com.map((a) => <option key={a.id} value={a.id}>A voz de {a.name}</option>)}</select></Field>;
}

/** o que ela vende. O preço mínimo não entra na conversa: o motor calcula até onde ela pode ir a cada pedido. */
function Venda({ p, por }: { p: Persona; por: (k: keyof Persona, v: unknown) => void }) {
  const d = p.deal ?? {}, muda = (x: NonNullable<Persona['deal']>) => por('deal', { ...d, ...x }), num = (t: string) => { const n = Number(t.replace(/\./g, '').replace(',', '.')); return n > 0 ? n : undefined; }, br = (n?: number) => (n ? String(n).replace('.', ',') : '');
  const alto = !!d.price && !!d.floor && d.floor > d.price;
  return (
    <div className="stack">
      <p className="small text2">Preencha se ela vai vender. Ela só baixa o preço quando a pessoa insiste, aos poucos, e pede algo em troca. Nenhum valor abaixo do mínimo é dito.</p>
      <Field label="O que ela oferece"><input className="input" value={d.offer ?? ''} maxLength={300} placeholder="Ex.: a manutenção mensal, com duas visitas" onChange={(e) => muda({ offer: e.target.value })} /></Field>
      <div className="grid g2"><Field label="Preço, em reais"><input className="input" inputMode="decimal" defaultValue={br(d.price)} placeholder="390" onChange={(e) => muda({ price: num(e.target.value) })} /></Field><Field label="Mínimo que você aceita" error={alto && 'O mínimo está maior que o preço.'} help="Vazio: ela nunca dá desconto."><input className="input" inputMode="decimal" defaultValue={br(d.floor)} placeholder="330" onChange={(e) => muda({ floor: num(e.target.value) })} /></Field></div>
      <Field label="O que pedir em troca do desconto" help="Separe por ponto e vírgula. A primeira troca vale no primeiro desconto."><input className="input" value={d.trades ?? ''} maxLength={300} placeholder="Ex.: tirar a visita extra; pagar no Pix" onChange={(e) => muda({ trades: e.target.value })} /></Field>
      <Field label="Quando a pessoa aceitar, o que vem depois?"><input className="input" value={d.close ?? ''} maxLength={200} placeholder="Ex.: marcar a primeira visita" onChange={(e) => muda({ close: e.target.value })} /></Field>
    </div>
  );
}

const PADRAO: Persona = { formality: 'informal', humor: 'leve', pace: 'curta' };

export function UmaPersonagem({ id, aba }: { id: string; aba: string }) {
  const nova = id === 'nova', [l, setL] = useState<Lista | null>(null), [p, setP] = useState<Personagem | null>(null), [erro, setErro] = useState(''), [ligada, setLigada] = useState(false), [fim, setFim] = useState<Fim | null>(null);
  const foto = useRetrato('personagens', p && p.motor === 'cvs' && !p.impedimento ? p.id : undefined, p?.rosto);
  useEffect(() => { void elenco.lista().then((x) => { setL(x); if (!nova) { const y = x.personagens.find((z) => z.id === id); if (y) setP(y); else setErro('Personagem não encontrada.'); } }, (e: Error) => setErro(e.message)); }, [id, nova]);
  if (erro) return <div className="banner bad"><span className="grow">{erro}</span><a className="btn sm ghost" href="#/clone/personagens">Voltar</a></div>;
  if (!l || (!nova && !p)) return <div className="card row"><Spinner /> Abrindo…</div>;
  if (nova) return <Perfil l={l} p={null} salvo={(x) => go(`/clone/p/${x.id}`)} />;
  const u = p!, ver = aba || 'conversar';
  return (
    <div className="stack">
      <div className="row"><Retrato de="personagens" id={u.motor === 'cvs' && !u.impedimento ? u.id : undefined} nome={u.nome} versao={u.rosto} classe="cl-foto" /><div className="grow"><h2 style={{ fontSize: 21 }}>{u.nome}</h2><p className="small text2">{u.objetivo}</p></div></div>
      <Tabs value={ver} onChange={(x) => go(`/clone/p/${u.id}/${x}`)} items={[{ id: 'conversar', label: 'Conversar' }, ...(u.posso ? [{ id: 'perfil', label: 'Quem ela é' }] : []), { id: 'memoria', label: 'Memória e conversas' }, ...(u.posso && u.motor === 'cvs' ? [{ id: 'clientes', label: 'Clientes' }] : [])]} />
      {ver === 'perfil' && u.posso ? <Perfil key={u.id} l={l} p={u} salvo={(x) => { setP(x); toast.ok('Salvo. Vale a partir da próxima conversa.'); }} />
        : ver === 'memoria' ? <Memoria p={u} />
          : ver === 'clientes' && u.posso ? <Clientes p={u} mudou={setP} />
            : (
              <div className="ps-entrada">
                {foto ? <img src={foto} alt="" /> : <div className="ps-semfoto">{u.nome}</div>}
                <div className="ps-entrada-pe">
                  {u.impedimento ? <><p>{u.impedimento}</p>{u.posso && <a className="btn ghost" href={`#/clone/p/${u.id}/perfil`}>Resolver</a>}</> : <><button className="btn lg" onClick={() => { setFim(null); setLigada(true); }}><Video size={20} /> Conversar com {u.nome}</button><p>{u.motor === 'nuance' ? `Motor da Nuance: só em inglês, US$ ${l.nuance.dolaresPorMinuto.toFixed(2).replace('.', ',')} por minuto na sua conta de lá.` : 'Ela usa o microfone. A câmera só liga se você quiser.'}</p></>}
                </div>
              </div>
            )}
      {fim && ver === 'conversar' && <div className="card row between wrap"><p className="small">{fim.falas.length ? `Vocês trocaram ${fim.falas.length} falas em ${Math.max(1, Math.round(fim.relatorio.segundos / 60))} min.` : fim.relatorio.erro ?? 'A conversa terminou antes de alguém falar.'}</p><div className="row wrap"><a className="btn sm ghost" href={`#/clone/p/${u.id}/memoria`}>Ver a conversa</a><a className="btn sm ghost" href="#/clone/testes">Testar e medir</a></div></div>}
      {ligada && <Chamada alvo={alvoDe(u, foto)} ajustes={(r) => <AjustesDela p={u} lista={l} reuniao={r} mudou={setP} />} fim={(f) => { setLigada(false); setFim(f); }} />}
    </div>
  );
}

function Perfil({ l, p, salvo }: { l: Lista; p: Personagem | null; salvo: (p: Personagem) => void }) {
  const [d, setD] = useState<Partial<Personagem>>(() => (p ? { nome: p.nome, objetivo: p.objetivo, contexto: p.contexto, persona: { ...PADRAO, ...p.persona }, rosto: p.rosto, voz: p.voz, fala: p.fala, motor: p.motor, nuance: p.nuance } : { fala: {}, nome: '', objetivo: '', contexto: '', persona: PADRAO, rosto: l.corpos[0]?.id ?? '', voz: 'pronta:F3', motor: l.corpos.length ? 'cvs' : 'nuance', nuance: { persona_id: 'sam', expressiveness: 1 } }));
  const [indo, setIndo] = useState(false), [mais, setMais] = useState(!!p), som = useRef<HTMLAudioElement | null>(null);
  useEffect(() => () => som.current?.pause(), []);
  const por = (x: Partial<Personagem>) => setD((v) => ({ ...v, ...x })), persona = d.persona ?? {}, porP = (k: keyof Persona, v: unknown) => setD((x) => ({ ...x, persona: { ...x.persona, [k]: v } })), nuance = d.motor === 'nuance';
  const ouvir = () => { som.current?.pause(); som.current = new Audio(`./vozes/${d.voz!.slice(7)}.mp3`); void som.current.play().catch(() => toast.err('Não consegui tocar a amostra.')); };
  const salvar = async () => { setIndo(true); try { salvo(await elenco.salvar(p?.id ?? null, { ...d, persona: { ...persona, name: d.nome, knowledge: (persona.knowledge ?? []).filter((k) => k.text.trim()) } })); } catch (e) { toast.err((e as Error).message); } finally { setIndo(false); } };
  const apagar = async () => { if (p && await confirmDialog(`Apagar ${p.nome}? As conversas e o que ela lembra de cada pessoa também são apagados. Não dá para desfazer.`, { danger: true, okLabel: 'Sim, apagar' })) await elenco.apagar(p.id).then(() => go('/clone/personagens'), (e: Error) => toast.err(e.message)); };
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); void salvar(); }}>
      <div className="card stack">
        <h2 style={{ fontSize: 21 }}>{p ? 'Quem ela é' : 'Nova personagem'}</h2>
        {!p && <div><p className="small text2">Comece com alguém da equipe, ou crie do zero:</p><div className="row wrap mt8">{agentList().map((a) => <button type="button" key={a.id} className={`chip chip-btn${d.nome === a.name ? ' dark' : ''}`} onClick={() => { const e = EQUIPE[a.id]; por({ nome: a.name, objetivo: e.objetivo, persona: { ...PADRAO, ...e.persona }, voz: l.vozes.some((v) => v.id === e.voz) ? e.voz : d.voz, rosto: l.corpos.find((c) => c.sintetico && c.nome === (e.voz.includes(':F') ? 'Helena' : 'Marcos'))?.id ?? d.rosto, fala: { ...d.fala, nuvem: { agente: a.id } }, motor: l.corpos.length ? 'cvs' : d.motor }); if (a.id === 'joe') setMais(true); }}>{a.name}</button>)}</div></div>}
        <div className="grid g2"><Field label="Nome"><input className="input" value={d.nome} maxLength={40} placeholder="Ex.: Nina" onChange={(e) => por({ nome: e.target.value })} /></Field><Field label="Objetivo: o que ela faz por quem conversa"><input className="input" value={d.objetivo} maxLength={600} placeholder="Ex.: Tirar dúvidas de síndicos sobre manutenção" onChange={(e) => por({ objetivo: e.target.value })} /></Field></div>
        <Field label="Contexto: onde ela está e com quem costuma falar"><textarea className="textarea" value={d.contexto} maxLength={4000} placeholder="Ex.: Atende no site da empresa. Quem chega costuma ter um problema no prédio e pouco tempo." onChange={(e) => por({ contexto: e.target.value })} /></Field>
      </div>
      <div className="card stack">
        <h3 style={{ fontSize: 17 }}>Rosto e voz</h3>
        <div className="seg" role="group" aria-label="Motor" style={{ alignSelf: 'flex-start' }}><button type="button" className={`seg-b${nuance ? '' : ' on'}`} aria-pressed={!nuance} onClick={() => por({ motor: 'cvs' })}>Motor da CVS, em português</button><button type="button" className={`seg-b${nuance ? ' on' : ''}`} aria-pressed={nuance} onClick={() => por({ motor: 'nuance' })}>Nuance Live, em inglês</button></div>
        {nuance ? (
          <>
            <p className="small text2">Serviço pago da Nuance Labs, US$ {l.nuance.dolaresPorMinuto.toFixed(2).replace('.', ',')} por minuto. Por enquanto ele só conversa em inglês, com um dos três rostos deles, e não vai para o link de clientes.</p>
            {!l.nuance.ligada && <div className="banner">Falta a chave da Nuance no servidor. Cole em <a href="#/integracoes">Conexões</a>, na opção Nuance Live. Dá para salvar a personagem antes disso.</div>}
            <div className="grid g2"><Field label="Quem aparece"><select className="select" value={d.nuance?.persona_id ?? 'sam'} onChange={(e) => por({ nuance: { ...d.nuance, persona_id: e.target.value } })}>{l.nuance.personas.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}</select></Field><Field label="Expressividade" help="0 é contida, 1 é o normal, 2 é intensa"><input type="range" min={0} max={2} step={0.1} value={d.nuance?.expressiveness ?? 1} onChange={(e) => por({ nuance: { ...d.nuance, expressiveness: Number(e.target.value) } })} /></Field></div>
          </>
        ) : (
          <>
            {l.corpos.length ? <div className="ps-rostos" role="radiogroup" aria-label="Rosto">{l.corpos.map((c) => <button type="button" key={c.id} role="radio" aria-checked={d.rosto === c.id} className={d.rosto === c.id ? 'on' : ''} onClick={() => por({ rosto: c.id })}><Retrato de="corpos" id={c.id} nome={c.nome} /><b>{c.nome}</b><small>{c.sintetico ? 'Pessoa que não existe' : 'Clone autorizado'}</small></button>)}</div> : <div className="banner">Nenhum rosto disponível. Instale um rosto pronto em <a href="#/clone/personagens">Personagens</a> ou permita o uso do seu clone.</div>}
            <Field label="Voz"><div className="row"><select className="select grow" value={d.voz} onChange={(e) => por({ voz: e.target.value })}><Vozes lista={l} atual={d.voz ?? ''} /></select>{d.voz?.startsWith('pronta:') && <button type="button" className="btn ghost" onClick={ouvir}><Volume2 size={18} /> Ouvir</button>}</div></Field>
            <VozDaNuvem fala={d.fala ?? {}} mudar={(fala) => por({ fala })} />
          </>
        )}
      </div>
      {mais ? <><div className="card stack"><h3 style={{ fontSize: 17 }}>O jeito dela</h3><Jeito p={persona} por={porP} /></div><div className="card stack"><h3 style={{ fontSize: 17 }}>Vendas e negociação</h3><Venda p={persona} por={porP} /></div><div className="card stack"><h3 style={{ fontSize: 17 }}>Limites</h3><Limites p={persona} por={porP} /></div><div className="card stack"><h3 style={{ fontSize: 17 }}>O que ela precisa saber</h3><Saberes p={persona} por={porP} /></div></> : <div><button type="button" className="btn ghost" onClick={() => setMais(true)}>Definir personalidade, limites e conhecimentos</button></div>}
      <div className="row between wrap"><button className="btn primary lg" disabled={indo || (d.nome ?? '').trim().length < 2 || (!nuance && !d.rosto)}>{indo && <Spinner />} {p ? 'Salvar' : 'Criar personagem'}</button>{p && <button type="button" className="btn danger" onClick={() => void apagar()}><Trash2 size={18} /> Apagar personagem</button>}</div>
    </form>
  );
}

const TIPO: Record<string, string> = { fato: 'Fato', opiniao: 'Opinião', preferencia: 'Preferência', pessoa: 'Pessoa', decisao: 'Decisão', tarefa: 'Tarefa' };

function Memoria({ p }: { p: Personagem }) {
  const [m, setM] = useState<Memorias | null>(null), [l, setL] = useState<Conversa[] | null>(null), [erro, setErro] = useState(''), [aberta, setAberta] = useState<{ id: string; falas: Linha[] | null } | null>(null);
  const buscar = useCallback(() => { void elenco.memorias(p.id).then(setM, (e: Error) => setErro(e.message)); void elenco.conversas(p.id).then(setL, (e: Error) => setErro(e.message)); }, [p.id]);
  useEffect(buscar, [buscar]);
  const mudar = async (v: boolean) => { if (!v && m?.itens.length && !(await confirmDialog('Desligar a memória? O que ela lembra de você é apagado agora.', { danger: true, okLabel: 'Sim, apagar' }))) return; await elenco.lembrar(p.id, v).then(setM, (e: Error) => toast.err(e.message)); };
  const abrir = async (c: Conversa) => {
    if (aberta?.id === c.id) return setAberta(null);
    setAberta({ id: c.id, falas: null });
    try { const { eventos } = await elenco.falas(c.id); setAberta({ id: c.id, falas: eventos.filter((e) => (e.tipo === 'user' || e.tipo === 'assistant_done') && e.text).map((e) => ({ id: `${e.n}`, quem: e.tipo === 'user' ? c.com : `${p.nome} (IA)`, texto: String(e.text), clone: e.tipo !== 'user', em: e.em })) }); } catch (e) { toast.err((e as Error).message); setAberta(null); }
  };
  const apagar = async (qual?: string) => { if (await confirmDialog(qual ? 'Apagar esta conversa?' : 'Apagar todas as suas conversas com ela?', { danger: true, okLabel: 'Sim, apagar' })) await elenco.apagarConversas(p.id, qual).then(buscar, (e: Error) => toast.err(e.message)); };
  if (erro) return <div className="banner bad">{erro}</div>;
  if (!m || !l) return <div className="card row"><Spinner /> Abrindo…</div>;
  return (
    <div className="stack">
      <div className="card stack">
        <div className="row between"><div className="grow"><h3 style={{ fontSize: 17 }}>O que ela lembra de você</h3><p className="small text2">Só com a sua autorização, e só nas suas conversas. Ninguém mais da equipe vê.</p></div><Switch on={m.ligada} label="Lembrar de mim" onChange={(v) => void mudar(v)} /></div>
        {m.ligada && (m.itens.length ? <ul className="cl-lista">{m.itens.map((i) => <li key={i.id}><div className="grow"><span className="small">{i.texto}</span><div className="xsmall muted">{TIPO[i.tipo] ?? 'Fato'} · {quando(i.em)}</div></div><button className="icon-btn plain" aria-label="Esquecer isto" onClick={() => void elenco.esquecer(p.id, i.id).then(setM, (e: Error) => toast.err(e.message))}><Trash2 size={18} /></button></li>)}</ul> : <p className="small muted">Nada ainda. Ela aprende no fim de cada conversa.</p>)}
      </div>
      <div className="card stack">
        <div className="row between"><h3 style={{ fontSize: 17 }}>Conversas</h3>{l.length > 0 && <button className="btn sm ghost" onClick={() => void apagar()}>Apagar as minhas</button>}</div>
        {!l.length && <p className="small muted">Nenhuma conversa ainda.</p>}
        <ul className="cl-lista">{l.map((c) => <li key={c.id} style={{ flexWrap: 'wrap' }}><button className="ps-linha grow" aria-expanded={aberta?.id === c.id} onClick={() => void abrir(c)}><b className="small">{c.pessoa?.startsWith('convidado') ? `${c.com} (cliente)` : c.com}</b><span className="xsmall muted">{quando(c.em)} · {c.minutos ? `${c.minutos} min` : 'menos de 1 min'} · {c.linhas} falas</span></button><button className="icon-btn plain" aria-label="Apagar conversa" onClick={() => void apagar(c.id)}><Trash2 size={18} /></button>{aberta?.id === c.id && <div style={{ width: '100%' }}>{aberta.falas ? <Transcricao falas={aberta.falas} vazio="Ninguém falou nesta conversa." /> : <Spinner />}</div>}</li>)}</ul>
      </div>
    </div>
  );
}

const NOTAS = [['naturalidade', 'A conversa parece natural?'], ['voz', 'A voz é boa e clara?'], ['respostas', 'As respostas estão certas?'], ['rapidez', 'Ela responde rápido o bastante?']] as const;
export function Notas({ itens, notas, por }: { itens: readonly (readonly [string, string])[]; notas: Record<string, number>; por: (n: Record<string, number>) => void }) {
  return <>{itens.map(([k, t]) => <div key={k} className="row between wrap"><span className="bold small">{t}</span><div className="cl-notas" role="radiogroup" aria-label={t}>{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} role="radio" aria-checked={notas[k] === n} className={notas[k] === n ? 'on' : ''} onClick={() => por({ ...notas, [k]: n })}>{n}</button>)}</div></div>)}</>;
}

function Clientes({ p, mudou }: { p: Personagem; mudou: (p: Personagem) => void }) {
  const [notas, setNotas] = useState<Record<string, number>>({}), [indo, setIndo] = useState(false);
  const mandar = async (f: () => Promise<Personagem>, feito: string) => { setIndo(true); try { mudou(await f()); toast.ok(feito); } catch (e) { toast.err((e as Error).message); } finally { setIndo(false); } };
  if (p.liberado) return (
    <div className="card stack">
      <h3 style={{ fontSize: 17 }}>No ar para clientes</h3>
      <p className="small text2">Quem abrir este link conversa por vídeo com {p.nome}, sem instalar nada. Antes de entrar, a pessoa lê que vai falar com uma inteligência artificial e que a conversa fica registrada.</p>
      <div className="row"><input className="input grow" readOnly value={p.convidar ?? ''} aria-label="Link para clientes" onFocus={(e) => e.target.select()} /><button className="btn primary" onClick={() => void navigator.clipboard.writeText(p.convidar ?? '').then(() => toast.ok('Link copiado.'), () => toast.err('Não consegui copiar. Selecione o link e copie.'))}><Copy size={18} /> Copiar</button></div>
      <div className="grid g2">
        <Field label="Duração máxima de cada conversa"><select className="select" value={p.minutos} onChange={(e) => void mandar(() => elenco.salvar(p.id, { minutos: Number(e.target.value) }), 'Duração guardada.')}>{[...new Set([5, 10, 15, 20, 30, 45, p.minutos])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} minutos</option>)}</select></Field>
        <Field label="Clientes ao mesmo tempo" help="Cada um usa uma vaga do servidor"><select className="select" value={p.juntos} onChange={(e) => void mandar(() => elenco.salvar(p.id, { juntos: Number(e.target.value) }), 'Limite guardado.')}>{[...new Set([1, 2, 3, 5, 10, p.juntos])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
      </div>
      <div><button className="btn danger" disabled={indo} onClick={async () => { if (await confirmDialog('Tirar do ar? Quem estiver conversando sai na hora, e este link nunca mais funciona.', { danger: true, okLabel: 'Sim, tirar do ar' })) await mandar(() => elenco.liberar(p.id, false), 'Fora do ar.'); }}>Tirar do ar</button></div>
    </div>
  );
  return (
    <div className="card stack">
      <h3 style={{ fontSize: 17 }}>Colocar no ar para clientes</h3>
      <p className="small text2">Converse com ela primeiro e dê as quatro notas. Só depois disso o servidor cria o link.</p>
      {!p.conversas && <div className="banner">Vocês ainda não conversaram. <a href={`#/clone/p/${p.id}`}>Conversar agora</a></div>}
      <Notas itens={NOTAS} notas={notas} por={setNotas} />
      {Object.values(notas).some((n) => n <= 2) && <div className="banner">Nota baixa. Vale ajustar em “Quem ela é” e conversar de novo antes de colocar no ar.</div>}
      <div><button className="btn good lg" disabled={indo || !p.conversas || !!p.impedimento || NOTAS.some(([k]) => !notas[k])} onClick={() => void mandar(() => elenco.liberar(p.id, true, notas), `${p.nome} está no ar.`)}>{indo ? <Spinner /> : <Play size={20} />} Colocar no ar</button></div>
    </div>
  );
}
