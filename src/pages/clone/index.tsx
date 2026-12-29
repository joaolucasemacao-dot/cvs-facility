// CVS Digital Twin: a seção do clone digital dentro do app.
import { useCallback, useEffect, useState } from 'react';
import { CalendarPlus, ChevronRight, Plus, Sparkles, UserRound } from 'lucide-react';
import { Empty, Field, Spinner, Switch, Tabs, confirmDialog, toast } from '../../components/ui';
import { go } from '../../components/router';
import { connectorConf } from '../../services/connector';
import { arquivoDoClone, gemeo, quando, viva, type Clone, type CloneResumo, type Painel, type Reuniao } from '../../services/clone';
import { ROSTO, Rosto } from './Rosto';
import { Voz } from './Voz';
import { Personalidade } from './Personalidade';
import { Teste } from './Teste';
import { Agendar, Reunioes } from './Reunioes';
import { AoVivo } from './AoVivo';
import { Atividade, Privacidade, WhatsDoDono } from './Conta';
import { Demo } from './Demo';
import { Validacao } from './Validacao';
import { Personagens, UmaPersonagem } from './Personagens';
import { Testes } from './Testes';
import './clone.css';

const ESTADO: Record<CloneResumo['estado'], [string, string]> = { rascunho: ['Falta terminar', 'warn'], criando: ['Sendo criado', 'warn'], falhou: ['Precisa de atenção', 'bad'], pronto: ['Falta testar e aprovar', 'warn'], aprovado: ['Aprovado', 'good'] };

function Foto({ id, nome, versao, grande }: { id: string; nome: string; versao: number; grande?: boolean }) {
  const [u, setU] = useState<string | null>(null);
  useEffect(() => { if (versao === 0) return; let x: string | null = null, vivo = true; void arquivoDoClone(id, 'retrato').then((v) => { x = v; if (vivo) setU(v); else if (v) URL.revokeObjectURL(v); }); return () => { vivo = false; if (x) URL.revokeObjectURL(x); }; }, [id, versao]);
  return u ? <img src={u} alt="" className={`cl-foto${grande ? ' grande' : ''}`} /> : <span className={`cl-foto${grande ? ' grande' : ''}`} aria-hidden>{nome[0]?.toUpperCase()}</span>;
}

function usePainel() {
  const [p, setP] = useState<Painel | null>(null), [erro, setErro] = useState('');
  const recarregar = useCallback(() => { void gemeo.painel().then((x) => { setP(x); setErro(''); }, (e: Error) => setErro(e.message)); }, []);
  const espera = p && !p.ligado ? 3000 : 15_000; // o motor pode estar só abrindo
  useEffect(() => { recarregar(); }, [recarregar]);
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) recarregar(); }, espera); return () => clearInterval(t); }, [recarregar, espera]);
  return { p, erro, recarregar };
}

export function ClonePage({ route }: { route: string }) {
  const [, , a = '', b = '', c = ''] = route.split('/'), { p, erro, recarregar } = usePainel();
  if (a === 'demonstracao') return <div className="page cl-tela"><Topo /><Demo /></div>;
  if (a === 'validacao') return <div className="page cl-tela"><Topo /><Validacao /></div>;
  if (!connectorConf()) return <div className="page cl-tela"><Topo /><div className="card"><Empty icon={<Sparkles size={22} />} title="Conecte o servidor da empresa" text="O clone é criado e fala a partir do servidor da CVS, para funcionar até em celular antigo. Conecte o servidor uma vez e volte aqui." action={<div className="row wrap" style={{ justifyContent: 'center' }}><a className="btn primary" href="#/integracoes">Conectar</a><a className="btn ghost" href="#/clone/demonstracao">Ver demonstração</a></div>} /></div></div>;
  if (!p) return <div className="page cl-tela"><Topo />{erro ? <div className="banner bad"><span className="grow">{erro}</span><button className="btn sm ghost" onClick={recarregar}>Tentar de novo</button></div> : <div className="card row"><Spinner /> Abrindo…</div>}</div>;
  if (a === 'novo') return <div className="page cl-tela"><Topo /><Novo recarregar={recarregar} /></div>;
  if (a === 'reuniao' && b) return <div className="page cl-tela"><Topo /><AoVivo key={b} id={b} /></div>;
  if (a === 'c' && b) return <div className="page cl-tela"><Topo /><UmClone key={b} id={b} aba={c} recarregar={recarregar} /></div>;
  if (a === 'p' && b) return <div className="page cl-tela"><Topo /><UmaPersonagem key={b} id={b} aba={c} /></div>;
  const aba = a === 'reunioes' || a === 'atividade' || a === 'personagens' || a === 'testes' ? a : 'clones';
  return (
    <div className="page cl-tela">
      <Topo />
      {!p.ligado && <div className="banner bad" role="status"><div><b>O servidor das reuniões está fora do ar.</b> O resto da CVS e o Joe continuam funcionando. Pedidos feitos agora ficam guardados e só são confirmados quando ele voltar.</div></div>}
      {p.ligado && p.capacidade?.situacao === 'sem_servidor' && <div className="banner bad" role="status">{p.capacidade.mensagem} Para criar um clone também é preciso ligá-lo.</div>}
      <div className="mt16"><Tabs value={aba} onChange={(x) => go(x === 'clones' ? '/clone' : `/clone/${x}`)} items={[{ id: 'clones', label: 'Clones' }, ...(p.eu.papel !== 'consulta' ? [{ id: 'personagens' as const, label: 'Personagens' }, { id: 'testes' as const, label: 'Testes' }] : []), { id: 'reunioes', label: 'Reuniões', count: p.pendentes.length }, ...(p.eu.papel === 'dono' ? [{ id: 'atividade' as const, label: 'Atividades' }] : [])]} /></div>
      <div className="mt16">{aba === 'reunioes' ? <Reunioes painel={p} recarregar={recarregar} /> : aba === 'atividade' ? <Atividade /> : aba === 'personagens' ? <Personagens dono={p.eu.papel === 'dono'} ligado={p.ligado} /> : aba === 'testes' ? <Testes painel={p} /> : <Inicio p={p} recarregar={recarregar} />}</div>
    </div>
  );
}

const Topo = () => <div className="topbar"><div><h1><a href="#/clone" style={{ textDecoration: 'none' }}>CVS Digital Twin</a></h1><div className="sub">Pessoas digitais que conversam por vídeo: o seu clone e as personagens da empresa</div></div></div>;

function Inicio({ p, recarregar }: { p: Painel; recarregar: () => void }) {
  const [agendar, setAgendar] = useState(false), [prox, setProx] = useState<Reuniao[]>([]), podeCriar = p.eu.papel !== 'consulta';
  useEffect(() => { if (p.ligado) void gemeo.reunioes(Date.now() - 3600_000, Date.now() + 30 * 86400_000).then((l) => setProx(l.filter((r) => viva(r) || r.estado === 'agendada').sort((x, y) => x.inicio - y.inicio).slice(0, 4)), () => undefined); }, [p]);
  if (!p.clones.length) return (
    <div className="stack">
      <div className="card"><h2 style={{ fontSize: 24 }}>Crie o seu clone em poucos minutos</h2>
        <ol className="text2" style={{ lineHeight: 1.9, paddingLeft: 20 }}><li>Mostre o seu rosto para a câmera e siga as setas.</li><li>Leia alguns textos curtos em voz alta.</li><li>Conte como você trabalha e o que ele pode dizer.</li><li>Espere a criação. Pode fechar o app: a gente avisa.</li><li>Converse com ele, aprove e ligue.</li></ol>
        <div className="row wrap mt16">{podeCriar && <button className="btn primary lg" disabled={!p.ligado || p.capacidade?.situacao === 'sem_servidor'} onClick={() => go('/clone/novo')}><Plus size={20} /> Criar meu clone</button>}<a className="btn ghost lg" href="#/clone/demonstracao">Ver demonstração</a></div></div>
    </div>
  );
  return (
    <div className="stack">
      <div className="row between wrap"><button className="btn primary" onClick={() => setAgendar(true)}><CalendarPlus size={18} /> Mandar para uma reunião</button>{podeCriar && <button className="btn ghost" disabled={!p.ligado || p.capacidade?.situacao === 'sem_servidor'} onClick={() => go('/clone/novo')}><Plus size={18} /> Novo clone</button>}</div>
      <div className="grid g2">
        {p.clones.map((c) => (
          <div key={c.id} className="card row">
            <a href={`#/clone/c/${c.id}`} className="cl-cartao grow"><Foto id={c.id} nome={c.nome} versao={c.estado === 'rascunho' ? 0 : 1} /><div className="grow"><b style={{ fontSize: 17 }}>{c.nome}</b><div><span className={`chip ${c.revogadoEm ? '' : ESTADO[c.estado][1]}`}>{c.revogadoEm ? 'Autorização retirada' : c.estado === 'aprovado' ? (c.ativo ? 'Ativo' : 'Desligado') : ESTADO[c.estado][0]}</span></div></div><ChevronRight size={20} /></a>
            {c.estado === 'aprovado' && !c.revogadoEm && c.posso && <Ligar id={c.id} nome={c.nome} on={c.ativo} feito={recarregar} />}
          </div>
        ))}
      </div>
      <div className="grid g2">
        <div className="card"><div className="card-title"><h3 style={{ fontSize: 17 }}>Próximas reuniões</h3><a href="#/clone/reunioes" className="small bold" style={{ textDecoration: 'none' }}>Ver todas</a></div>
          {(p.ligado ? prox.map((r) => ({ id: r.id, titulo: r.titulo, inicio: r.inicio, clone: r.cloneNome, agora: viva(r) })) : (p.agenda ?? []).map((r) => ({ ...r, agora: false }))).map((r) => <a key={r.id} className="list-item" href={`#/clone/reuniao/${r.id}`} style={{ textDecoration: 'none' }}><div className="grow"><div className="small bold ellipsis">{r.titulo}</div><div className="xsmall muted">{quando(r.inicio, p.fuso)} · {r.clone}</div></div>{r.agora && <span className="chip good">Agora</span>}</a>)}
          {!(p.ligado ? prox : p.agenda ?? []).length && <p className="small muted">Nada marcado.</p>}</div>
        {p.capacidade && <div className="card"><h3 style={{ fontSize: 17 }}>Lugares para reuniões</h3><p className="mt8"><b style={{ fontSize: 24 }}>{p.capacidade.livres}</b> de {p.capacidade.vagas} livres agora</p><p className="small text2">{p.capacidade.mensagem}</p>{p.capacidade.rosto?.tipo && <p className="small text2 mt8">{p.capacidade.rosto.texto}</p>}<ul className="cl-lista">{p.capacidade.plataformas.map((x) => <li key={x.plataforma} className="small"><span className="grow">{x.nome}</span><span className="muted">{x.forma === 'sala' ? 'Entra sozinho' : x.forma === 'ponte' ? 'Entra pelo link (serviço de ponte)' : 'Alguém leva o clone'}</span></li>)}</ul></div>}
      </div>
      {p.eu.papel !== 'consulta' && <WhatsDoDono painel={p} recarregar={recarregar} />}
      <p className="small muted"><a href="#/clone/demonstracao">Ver demonstração</a>{p.eu.papel === 'dono' && <> · <a href="#/clone/validacao">Validação técnica</a></>}</p>
      <Agendar painel={p} aberto={agendar} fechar={() => setAgendar(false)} feito={recarregar} />
    </div>
  );
}

function Ligar({ id, nome, on, feito }: { id: string; nome: string; on: boolean; feito: () => void }) {
  const mudar = async (v: boolean) => { if (!v && !(await confirmDialog(`Desligar ${nome}? Ele sai das reuniões em andamento e as marcadas são canceladas.`, { danger: true, okLabel: 'Sim, desligar' }))) return; await gemeo.ativar(id, v).then(() => { toast.ok(v ? `${nome} está ativo.` : `${nome} foi desligado.`); feito(); }, (e: Error) => toast.err(e.message)); };
  return <Switch on={on} label={`${nome} ativo`} onChange={(v) => void mudar(v)} />;
}

function Novo({ recarregar }: { recarregar: () => void }) {
  const [nome, setNome] = useState(''), [ok, setOk] = useState([false, false, false]), [indo, setIndo] = useState(false);
  const criar = async () => { setIndo(true); try { const c = await gemeo.novo(nome.trim()); recarregar(); go(`/clone/c/${c.id}/rosto`); } catch (e) { toast.err((e as Error).message); } finally { setIndo(false); } };
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); void criar(); }}>
      <h2 style={{ fontSize: 21 }}>Quem vai virar clone?</h2>
      <p className="text2">Só dá para clonar a si mesmo. Se for de outra pessoa da equipe, é ela quem precisa estar aqui, na frente da câmera.</p>
      <Field label="Seu nome, como o clone vai se apresentar"><input className="input" value={nome} maxLength={60} autoComplete="name" onChange={(e) => setNome(e.target.value)} /></Field>
      <div>{['Sou eu mesmo na câmera e autorizo a CVS a criar um clone digital com o meu rosto e a minha voz.', 'Entendi que o clone sempre avisa que é uma inteligência artificial, e que posso retirar a autorização e apagar tudo quando quiser.', 'Sou responsável pelo uso do meu clone e pelas reuniões para onde eu o mandar.'].map((t, i) => <label key={t} className="cl-caixa"><input type="checkbox" checked={ok[i]} onChange={(e) => setOk(ok.map((x, n) => (n === i ? e.target.checked : x)))} /><span className="small">{t}</span></label>)}</div>
      <div><button className="btn primary lg" disabled={indo || nome.trim().length < 2 || ok.includes(false)}>{indo && <Spinner />} Começar</button></div>
    </form>
  );
}

const ETAPAS = ['rosto', 'voz', 'personalidade', 'criacao', 'teste'] as const;
const NOME_ETAPA = { rosto: '1. Rosto', voz: '2. Voz', personalidade: '3. Personalidade', criacao: '4. Criação', teste: '5. Teste' };

function UmClone({ id, aba, recarregar }: { id: string; aba: string; recarregar: () => void }) {
  const [c, setC] = useState<Clone | null>(null), [erro, setErro] = useState('');
  const buscar = useCallback(() => gemeo.clone(id).then((x) => { setC(x); setErro(''); }, (e: Error) => setErro(e.message)), [id]);
  const lendo = c?.estado === 'criando' || c?.relatorio?.melhorando || c?.documentos.some((d) => d.estado === 'lendo');
  useEffect(() => { void buscar(); }, [buscar]);
  useEffect(() => { if (!lendo) return; const t = setInterval(() => { if (!document.hidden) void buscar(); }, 2500); return () => clearInterval(t); }, [lendo, buscar]);
  if (!c) return <div className="card row">{erro || <><Spinner /> Abrindo…</>}</div>;
  if (!c.posso) return <div className="card row"><Foto id={c.id} nome={c.nome} versao={c.versao} grande /><div><h2 style={{ fontSize: 21 }}>{c.nome}</h2><p className="text2">Você pode mandar este clone para reuniões. Só {c.nome} ou o dono da conta mudam as configurações.</p></div></div>;
  if (c.revogadoEm) return <div className="card"><Empty icon={<UserRound size={22} />} title="Autorização retirada" text="O rosto e a voz deste clone foram apagados." action={<button className="btn danger" onClick={async () => { if (await confirmDialog(`Apagar o histórico e as transcrições de ${c.nome}? Não dá para desfazer.`, { danger: true, okLabel: 'Sim, apagar' })) await gemeo.apagar(c.id, true).then(() => { recarregar(); go('/clone'); }, (e: Error) => toast.err(e.message)); }}>Apagar também o histórico</button>} /></div>;
  const rosto = ROSTO.every((x) => c.passos[x]?.pronto), voz = !!c.passos.autorizacao?.pronto && !!c.passos.natural?.pronto, criado = c.versao > 0;
  const feito = { rosto: rosto || criado, voz: voz || criado, personalidade: Object.keys(c.persona).length > 0, criacao: criado && c.estado !== 'criando', teste: c.estado === 'aprovado' };
  const natural = c.estado === 'criando' || c.estado === 'falhou' ? 'criacao' : ETAPAS.find((e) => !feito[e]) ?? 'teste', ver = aba || (c.estado === 'aprovado' ? 'personalidade' : natural);
  const ir = (x: string) => go(`/clone/c/${c.id}/${x}`), mudou = (n: Clone) => { setC((v) => ({ ...n, posso: v?.posso ?? true })); recarregar(); };
  const abre = (e: (typeof ETAPAS)[number]) => (e === 'criacao' ? rosto && voz : e === 'teste' ? feito.criacao : true);
  return (
    <div className="stack">
      <div className="row between wrap"><div className="row"><Foto id={c.id} nome={c.nome} versao={c.versao} /><div><h2 style={{ fontSize: 21 }}>{c.nome}</h2><span className={`chip ${ESTADO[c.estado][1]}`}>{c.estado === 'aprovado' ? (c.ativo ? 'Ativo' : 'Aprovado, desligado') : ESTADO[c.estado][0]}</span></div></div>
        {c.estado === 'aprovado' && <div className="row"><span className="small bold">{c.ativo ? 'Ativo' : 'Ligar o clone'}</span><Ligar id={c.id} nome={c.nome} on={c.ativo} feito={() => { void buscar(); recarregar(); }} /></div>}</div>
      {c.estado === 'aprovado'
        ? <Tabs value={ver as string} onChange={ir} items={[{ id: 'personalidade', label: 'Personalidade' }, { id: 'teste', label: 'Testar' }, { id: 'rosto', label: 'Rosto' }, { id: 'voz', label: 'Voz' }, { id: 'criacao', label: 'Criação' }, { id: 'privacidade', label: 'Segurança' }]} />
        : <ol className="cl-passos">{ETAPAS.map((e) => <li key={e} className={ver === e ? 'agora' : feito[e] ? 'feito' : ''}><button disabled={!abre(e)} aria-current={ver === e ? 'step' : undefined} onClick={() => ir(e)}>{NOME_ETAPA[e]}</button></li>)}</ol>}
      {ver === 'rosto' ? <Rosto clone={c} mudou={mudou} seguir={() => ir('voz')} />
        : ver === 'voz' ? <Voz clone={c} mudou={mudou} seguir={() => ir('personalidade')} />
          : ver === 'personalidade' ? <Personalidade key={c.id} clone={c} mudou={mudou} seguir={c.estado === 'aprovado' ? undefined : () => ir(rosto && voz ? 'criacao' : rosto ? 'voz' : 'rosto')} />
            : ver === 'criacao' ? <Criacao c={c} pode={rosto && voz} mudou={mudou} buscar={buscar} testar={() => ir('teste')} />
              : ver === 'privacidade' ? <Privacidade clone={c} mudou={mudou} recarregar={recarregar} />
                : <Teste clone={c} mudou={mudou} />}
      {c.estado !== 'aprovado' && ver !== 'privacidade' && <p className="small muted"><button className="btn sm ghost" onClick={() => ir('privacidade')}>Segurança e exclusão</button></p>}
    </div>
  );
}

function Criacao({ c, pode, mudou, buscar, testar }: { c: Clone; pode: boolean; mudou: (c: Clone) => void; buscar: () => Promise<void>; testar: () => void }) {
  const [indo, setIndo] = useState(false), g = c.criacao?.progresso ?? {};
  const criar = async () => { setIndo(true); try { await gemeo.criar(c.id); await buscar(); } catch (e) { toast.err((e as Error).message); } finally { setIndo(false); } };
  const barra = (nome: string, x?: { valor: number; detalhe: string }) => <div><div className="row between"><b className="small">{nome}</b><span className="small muted">{Math.round((x?.valor ?? 0) * 100)}%</span></div><div className="progress" role="progressbar" aria-valuenow={Math.round((x?.valor ?? 0) * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={nome}><i style={{ width: `${Math.round((x?.valor ?? 0) * 100)}%` }} /></div><p className="xsmall muted">{x?.detalhe ?? 'Esperando'}</p></div>;
  void mudou;
  if (c.estado === 'criando') return <div className="card stack"><h2 style={{ fontSize: 21 }}>Criando o seu clone</h2><p className="text2">{c.criacao?.estado === 'fila' ? 'Na fila. Reuniões em andamento passam na frente.' : 'O servidor está trabalhando no seu rosto e na sua voz.'} Pode fechar o app: você recebe um aviso quando ficar pronto.</p>{barra('Rosto', g.rosto)}{barra('Voz', g.voz)}</div>;
  const ok = c.versao > 0 && c.estado !== 'falhou';
  return (
    <div className="card stack">
      <h2 style={{ fontSize: 21 }}>{ok ? 'Clone criado' : 'Criar o clone'}</h2>
      {c.relatorio && c.relatorio.ok !== false && ok && <div className="banner good"><div>Ficou pronto{c.relatorio.segundos ? ` em ${Math.max(1, Math.round(c.relatorio.segundos / 60))} min` : ''}.{c.relatorio.semelhanca_voz ? ` Semelhança da voz medida: ${Math.round(c.relatorio.semelhanca_voz * 100)} de 100.` : ''}{c.relatorio.melhorando ? ' O rosto ainda está ganhando detalhes; já dá para conversar.' : ''}</div></div>}
      {c.relatorio?.motivo && !ok && <div className="banner bad">{c.relatorio.motivo}</div>}
      {ok ? <div className="row wrap"><button className="btn primary lg" onClick={testar}>Testar o clone</button>{pode && <button className="btn ghost" disabled={indo} onClick={() => void confirmDialog('Criar de novo com as gravações atuais? Depois será preciso testar e aprovar outra vez.').then((s) => { if (s) void criar(); })}>Criar de novo</button>}</div>
        : <><p className="text2">{pode ? 'Está tudo gravado. O servidor monta o rosto e a voz; leva alguns minutos.' : 'Faltam gravações do rosto ou da voz.'}</p><div><button className="btn primary lg" disabled={!pode || indo} onClick={() => void criar()}>{indo && <Spinner />} Criar meu clone</button></div></>}
    </div>
  );
}
