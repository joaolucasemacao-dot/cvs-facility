import { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { cApi, connectorConf } from '../services/connector';
import type { ChatMessage } from '../store/types';
import { Modal } from './ui';
import { Espera } from './Espera';

// Mensagens e conversas antigas ficam guardadas no servidor, para o celular continuar leve. Aqui a pessoa vê tudo quando quiser.
const dia = (at: string) => new Date(at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
const falhou = (e: unknown) => (e instanceof Error ? e.message : 'Não consegui abrir agora.');

function Lista({ id }: { id: string }) {
  const [l, setL] = useState<ChatMessage[] | null>(null), [erro, setErro] = useState('');
  useEffect(() => { let on = true; cApi<{ mensagens: ChatMessage[] }>(`/api/conversas/${id}/antigas`).then((r) => on && setL(r.mensagens)).catch((e) => on && setErro(falhou(e))); return () => { on = false; }; }, [id]);
  if (erro) return <p className="small text2">{erro}</p>;
  if (!l) return <Espera id="antigas" segundos={2} texto="Buscando" curto />;
  return <div className="chat" style={{ borderRadius: 12, maxHeight: 'none' }}>{l.map((m, i) => <div key={m.id} className="col" style={{ gap: 8 }}>{(!i || dia(l[i - 1].at) !== dia(m.at)) && <div className="xsmall muted" style={{ textAlign: 'center' }}>{dia(m.at)}</div>}<div className={`bubble ${m.from === 'cliente' ? 'in' : m.from === 'sistema' ? 'sys' : 'out'}`}>{m.text || 'Foto'}</div></div>)}</div>;
}

export function MensagensAntigas({ id, nome, quantas }: { id: string; nome: string; quantas?: number }) {
  const [abre, setAbre] = useState(false);
  if (!quantas || !connectorConf()) return null;
  return <><button type="button" className="btn ghost sm" style={{ alignSelf: 'center' }} onClick={() => setAbre(true)}><History size={16} /> Ver {quantas} {quantas === 1 ? 'mensagem antiga' : 'mensagens antigas'}</button>
    <Modal open={abre} onClose={() => setAbre(false)} title={nome} agent="joe">{abre && <Lista id={id} />}</Modal></>;
}

interface Guardada { id: string; nome: string; phone: string; at: string }
export function ConversasGuardadas() {
  const [abre, setAbre] = useState(false), [busca, setBusca] = useState(''), [r, setR] = useState<{ conversas: Guardada[]; total: number } | null>(null), [ver, setVer] = useState<Guardada | null>(null), [erro, setErro] = useState('');
  useEffect(() => { if (!connectorConf()) return; let on = true; const t = setTimeout(() => { cApi<{ conversas: Guardada[]; total: number }>(`/api/conversas-guardadas?busca=${encodeURIComponent(busca)}`).then((x) => { if (on) { setR(x); setErro(''); } }).catch((e) => on && setErro(falhou(e))); }, busca ? 350 : 0); return () => { on = false; clearTimeout(t); }; }, [busca]);
  if (!r?.total) return null;
  return <><button type="button" className="btn ghost sm" style={{ width: '100%', marginTop: 10 }} onClick={() => { setVer(null); setAbre(true); }}><History size={16} /> Conversas antigas ({r.total})</button>
    <Modal open={abre} onClose={() => { if (ver) setVer(null); else setAbre(false); }} title={ver ? ver.nome : 'Conversas antigas'} agent="joe">
      {ver ? <Lista id={ver.id} /> : <><input className="input" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome ou telefone" aria-label="Procurar conversa antiga" />
        {erro && <p className="small text2 mt8">{erro}</p>}
        <div className="fe-lista mt12">{r.conversas.map((c) => <button key={c.id} type="button" className="fe-linha" onClick={() => setVer(c)}><div><b>{c.nome}</b><small>Última conversa em {dia(c.at)}</small></div></button>)}</div>
        {!r.conversas.length && <p className="small text2 mt12">Ninguém com esse nome.</p>}</>}
    </Modal></>;
}
