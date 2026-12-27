import { useState } from 'react';
import { ArrowLeft, Hand, Pause, Play, Share2, Square, UserRound } from 'lucide-react';
import { Field, Spinner, Stat, confirmDialog, toast } from '../../components/ui';
import { ESTADOS, PLATAFORMAS, gemeo, quando, viva } from '../../services/clone';
import { ComoEntra, levar } from './Reunioes';
import { Palco, Resumo, Transcricao, useReuniao, type Controle } from './Palco';

const dura = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function AoVivo({ id }: { id: string }) {
  const { r, falas, avisos, estado, proposta, ata, metricas, erro } = useReuniao(id), [c, setC] = useState<Controle | null>(null), [instrucao, setInstrucao] = useState(''), [dizer, setDizer] = useState(''), [papel, setPapel] = useState<'observador' | 'dono'>('observador');
  if (!r) return <div className="card row">{erro ? <span>{erro}</span> : <><Spinner /> Abrindo…</>}</div>;
  const encerrando = r.estado === 'ao_vivo' && !!r.motivo, ligada = (r.estado === 'ao_vivo' && !encerrando) || r.estado === 'reconectando', m = r.medidas, resumo = r.ata ?? ata.ata;
  const mandar = (x: { type: string; [k: string]: unknown }, feito?: string) => gemeo.comando(id, x).then(() => { if (feito) toast.ok(feito); }, (e: Error) => toast.err(e.message));
  const assumir = async () => { await mandar({ type: 'take', on: !r.assumida }, r.assumida ? 'O clone voltou a responder.' : 'Você assumiu. O clone ficou em silêncio.'); setPapel(r.assumida ? 'observador' : 'dono'); };
  const encerrar = async () => { if (await confirmDialog(viva(r) ? 'Encerrar a participação do clone nesta reunião?' : 'Cancelar esta reunião?', { danger: true, okLabel: viva(r) ? 'Sim, encerrar' : 'Sim, cancelar' })) await (viva(r) ? gemeo.encerrar(id) : gemeo.cancelar(id)).catch((e: Error) => toast.err(e.message)); };
  const desligar = async () => { if (await confirmDialog(`Desativar o clone ${r.cloneNome}? Ele sai de todas as reuniões e as próximas são canceladas.`, { danger: true, okLabel: 'Sim, desativar' })) await gemeo.ativar(r.clone, false).then(() => toast.ok('Clone desativado.'), (e: Error) => toast.err(e.message)); };
  return (
    <div className="stack">
      <div><a href="#/clone/reunioes" className="small bold row" style={{ textDecoration: 'none' }}><ArrowLeft size={16} /> Reuniões</a></div>
      <div className="row between wrap"><div><h2 style={{ fontSize: 21 }}>{r.titulo}</h2><p className="small muted">{quando(r.inicio, r.fuso)} · {r.cloneNome} · {PLATAFORMAS[r.plataforma] ?? r.plataforma}</p></div><span className={`chip ${ESTADOS[r.estado].tom}`} role="status">{encerrando ? 'Encerrando' : ESTADOS[r.estado].nome}{ligada && r.pausada ? ' · pausado' : ''}{ligada && r.assumida ? ' · você assumiu' : ''}</span></div>
      {erro && <div className="banner"><Spinner /> {erro} Tentando de novo…</div>}
      {r.motivo && <div className={`banner ${r.estado === 'falhou' ? 'bad' : 'info'}`}>{r.motivo}</div>}
      {avisos.slice(-3).map((a) => <div key={a.n} className={`banner ${a.tipo === 'alerta' || a.ok === false ? 'bad' : ''}`}>{a.tipo === 'attention' ? (a.reason === 'aprovacao' ? `Precisa da sua decisão (${String(a.topic)}): “${String(a.question)}”` : a.reason === 'nao_sabe' ? `Ele não soube responder: “${String(a.question)}”` : `Chamaram o clone: “${String(a.question)}”`) : a.tipo === 'ponte' && a.ok !== false ? 'A ponte está levando o clone para a reunião.' : String(a.mensagem ?? a.message ?? 'Atenção na reunião.')}</div>)}
      {proposta && ligada && <div className="card stack"><b>O clone quer dizer:</b><p className="cl-texto">{proposta}</p><div className="row wrap"><button className="btn good" onClick={() => void mandar({ type: 'approve' })}>Pode falar</button><button className="btn ghost" onClick={() => void mandar({ type: 'reject' })}>Não dizer</button></div></div>}
      {!ligada && viva(r) && <div className="card row"><Spinner /> <span>{encerrando ? 'O clone saiu da sala e está escrevendo o resumo.' : r.estado === 'fila' ? 'Na fila: o clone entra assim que houver lugar no servidor.' : 'O clone está entrando na sala…'}</span></div>}
      {((viva(r) && !encerrando) || r.estado === 'agendada') && <div className="card stack"><ComoEntra r={r} />{r.entrada === 'assistida' && viva(r) && <div><button className="btn primary" onClick={() => void levar(r)}><Share2 size={18} /> Levar para a reunião</button></div>}{r.estado === 'agendada' && <div><button className="btn danger" onClick={() => void encerrar()}>Cancelar reunião</button></div>}</div>}
      {ligada && (
        <div className="cl-dupla">
          <div className="card stack">
            <Palco key={papel} entrada={() => gemeo.entrada(id, papel)} microfone={papel === 'dono'} aoMudar={setC} />
            <div className="row wrap">
              <button className="btn ghost" onClick={() => void mandar({ type: 'pause', on: !r.pausada })}>{r.pausada ? <Play size={18} /> : <Pause size={18} />} {r.pausada ? 'Continuar' : 'Pausar'}</button>
              <button className="btn ghost" onClick={() => void mandar({ type: 'interrupt' })}><Hand size={18} /> Interromper fala</button>
              <button className={`btn ${r.assumida ? 'primary' : 'ghost'}`} onClick={() => void assumir()}><UserRound size={18} /> {r.assumida ? 'Devolver ao clone' : 'Assumir a conversa'}</button>
              <button className="btn danger" onClick={() => void encerrar()}><Square size={18} /> Encerrar</button>
            </div>
            {r.assumida && <p className="small text2">Seu microfone está ligado: quem está na sala ouve você.</p>}
            <form className="row" onSubmit={(e) => { e.preventDefault(); if (instrucao.trim()) void mandar({ type: 'instruction', text: instrucao.trim() }, 'Recado entregue ao clone.').then(() => setInstrucao('')); }}><input className="input grow" value={instrucao} maxLength={500} onChange={(e) => setInstrucao(e.target.value)} placeholder="Recado só para o clone. Ex.: não feche preço hoje" /><button className="btn ghost" disabled={!instrucao.trim()}>Avisar</button></form>
            <form className="row" onSubmit={(e) => { e.preventDefault(); if (dizer.trim()) void mandar({ type: 'say', text: dizer.trim() }).then(() => setDizer('')); }}><input className="input grow" value={dizer} maxLength={500} onChange={(e) => setDizer(e.target.value)} placeholder="Fazer o clone falar esta frase" /><button className="btn ghost" disabled={!dizer.trim()}>Falar</button></form>
            <Field label="O que ele faz"><select className="select" value={r.modo} onChange={(e) => void mandar({ type: 'mode', mode: e.target.value })}><option value="autonomo">Conduz sozinho</option><option value="participar">Participa e pede sua aprovação</option><option value="ouvir">Só escuta e resume</option></select></Field>
            <div><button className="btn sm danger" onClick={() => void desligar()}>Desativar o clone agora</button></div>
          </div>
          <div className="stack">
            <div className="card stack"><div className="row between"><h3 style={{ fontSize: 17 }}>Conversa</h3><span className="xsmall muted">{estado}</span></div><Transcricao falas={falas} vazio="Ninguém falou ainda." /></div>
            <div className="card"><h3 style={{ fontSize: 17 }}>Na sala</h3><ul className="cl-lista">{r.pessoas.length ? r.pessoas.map((p) => <li key={p.id}><span className="small">{p.nome}{p.papel === 'ponte' ? ' (reunião externa)' : p.papel === 'dono' ? ' (você)' : ''}</span></li>) : <li className="small muted">Só o clone, esperando os participantes.</li>}</ul></div>
          </div>
        </div>
      )}
      {ligada && <div className="grid g4"><Stat label="Duração" value={dura(m.duracao ?? 0)} /><Stat label="Vídeo gerado" value={`${Math.round(m.fps ?? 0)} qps`} tone={(m.fps ?? 25) < 18 ? 'bad' : 'good'} delta={(m.fps ?? 25) < 18 ? 'Servidor sobrecarregado' : 'Fluido'} /><Stat label="Tempo da última resposta" value={metricas.content_ms ? `${(metricas.content_ms / 1000).toFixed(1)} s` : '—'} /><Stat label="Conexão" value={m.conectado === false ? 'Caiu' : c?.ligada === 'voltando' ? 'Oscilando' : 'Boa'} delta={c?.medidas ? `${c.medidas.kbps} kbps · ${c.medidas.atraso} ms` : undefined} /></div>}
      {(resumo || ligada) && <div className="card stack"><div className="row between wrap"><h3 style={{ fontSize: 17 }}>Resumo, decisões e tarefas</h3>{ligada && <button className="btn sm ghost" disabled={ata.fazendo} onClick={() => void mandar({ type: 'minutes' })}>{ata.fazendo && <Spinner />} Resumir até agora</button>}</div>{resumo ? <Resumo ata={resumo} /> : <p className="small muted">Fica pronto sozinho no fim da reunião.</p>}</div>}
      {!ligada && falas.length > 0 && <div className="card stack"><h3 style={{ fontSize: 17 }}>Transcrição</h3><Transcricao falas={falas} vazio="" /></div>}
    </div>
  );
}
