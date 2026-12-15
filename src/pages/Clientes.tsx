// Painel da revenda: cada cliente recebe um link para instalar o app com só os agentes contratados.
// O cliente usa a chave do Claude do SEU servidor (o gasto aparece aqui) e conecta o WhatsApp/Instagram dele.
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Link2, MessageCircle, Plus, QrCode, RefreshCw, Power, Users } from 'lucide-react';
import { AGENTS, AGENT_ORDER, type AgentId } from '../agents/registry';
import { AgentAvatar } from '../components/AgentAvatar';
import { Empty, Field, Modal, toast, confirmDialog } from '../components/ui';
import { cApi, connectorConf } from '../services/connector';
import { cls } from '../lib/util';
import { custoUS } from '../lib/consumo';

interface Cliente {
  id: string; nome: string; agentes: AgentId[]; ativo: boolean; criadoEm: string; link: string | null; empresa: string; conversas: number;
  instalar: string; usuario: string; senha: string; limiteReais: number; gastoReais: number;
  canais: { whatsapp: boolean; instagram: boolean };
  consumo: { chamadas: number; porModelo: { modelo: string; entrada: number; saida: number; cache_lido: number; cache_criado: number }[] };
}

const cotacao = () => Number(localStorage.getItem('cvs-cotacao-dolar') || '5.5') || 5.5;
const gastoMes = (c: Cliente) => c.consumo.porModelo.reduce((a, r) => a + custoUS(r), 0);
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const mensagem = (c: Cliente) => `Olá! Aqui está o seu acesso ao ${c.agentes.map((a) => AGENTS[a].name).join(', ')} (CVS Facility).\n\n1) Abra este link no celular ou no computador:\n${c.instalar}\n\n2) Entre com:\nUsuário: ${c.usuario}\nSenha: ${c.senha}\n\n3) Toque em "Instalar" (no iPhone: Safari › Compartilhar › Adicionar à Tela de Início) e permita as notificações.\n4) Siga os passos: explique a sua empresa (pode ser por áudio) e conecte o seu WhatsApp e Instagram em Conexões.`;

function EscolherAgentes({ valor, onChange }: { valor: AgentId[]; onChange: (v: AgentId[]) => void }) {
  return (
    <div className="grid g2" style={{ gap: 8 }}>
      {AGENT_ORDER.map((a) => {
        const on = valor.includes(a);
        return (
          <label key={a} className={cls('card tight row', on && 'sel')} style={{ gap: 10, cursor: 'pointer', borderColor: on ? AGENTS[a].color : undefined }}>
            <input type="checkbox" checked={on} onChange={() => onChange(on ? valor.filter((x) => x !== a) : [...valor, a])} style={{ width: 18, height: 18 }} aria-label={AGENTS[a].name} />
            <AgentAvatar id={a} size={32} />
            <div style={{ minWidth: 0 }}><b className="small">{AGENTS[a].name}</b><div className="xsmall text2 ellipsis">{AGENTS[a].role}</div></div>
          </label>
        );
      })}
    </div>
  );
}

function Qr({ texto }: { texto: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => { void QRCode.toDataURL(texto, { margin: 1, width: 240 }).then(setSrc); }, [texto]);
  return src ? <img src={src} alt="QR code do link de instalação" width={240} height={240} style={{ display: 'block', margin: '0 auto' }} /> : null;
}

export function ClientesPage() {
  const [lista, setLista] = useState<Cliente[] | null>(null);
  const [info, setInfo] = useState<{ ia: boolean; publico: boolean } | null>(null);
  const [erro, setErro] = useState('');
  const [novo, setNovo] = useState(false);
  const [nome, setNome] = useState('');
  const [agentes, setAgentes] = useState<AgentId[]>(['joe']);
  const [editar, setEditar] = useState<Cliente | null>(null);
  const [qr, setQr] = useState<Cliente | null>(null);
  const [busy, setBusy] = useState(false);

  const carregar = async () => {
    try { const r = await cApi<{ clientes: Cliente[]; ia: boolean; publico: boolean }>('/api/clientes'); setLista(r.clientes); setInfo({ ia: r.ia, publico: r.publico }); setErro(''); }
    catch (e) { setErro(e instanceof Error ? e.message : String(e)); setLista([]); }
  };
  useEffect(() => { if (connectorConf()) void carregar(); }, []);

  if (!connectorConf()) return (
    <div className="page"><div className="topbar"><div><h1>Clientes</h1></div></div>
      <Empty icon={<Users size={24} />} title="Conecte o seu servidor primeiro" text="Os clientes ficam no seu servidor (CVS Connector) e usam a sua chave do Claude. Conecte em Conexões › Servidor da empresa." action={<a className="btn primary" href="#/integracoes">Ir para Conexões</a>} />
    </div>
  );

  const criar = async () => {
    if (!nome.trim()) return toast.err('Dê um nome ao cliente.');
    if (!agentes.length) return toast.err('Escolha pelo menos um agente.');
    setBusy(true);
    try {
      const c = await cApi<Cliente>('/api/clientes', { method: 'POST', body: JSON.stringify({ nome: nome.trim(), agentes }) });
      setNovo(false); setNome(''); setAgentes(['joe']);
      await carregar();
      setQr(c);
      toast.ok('Cliente criado. Envie o link para ele.');
    } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const salvar = async (c: Cliente, p: Partial<Pick<Cliente, 'agentes' | 'ativo' | 'nome'>>) => {
    try { await cApi(`/api/clientes/${c.id}`, { method: 'PUT', body: JSON.stringify(p) }); await carregar(); toast.ok('Salvo. Vale na hora no app do cliente.'); }
    catch (e) { toast.err(e instanceof Error ? e.message : String(e)); }
  };
  const copiar = async (t: string, ok = 'Link copiado.') => { try { await navigator.clipboard.writeText(t); toast.ok(ok); } catch { toast.err('Não consegui copiar: selecione e copie à mão.'); } };

  return (
    <div className="page">
      <div className="topbar"><div><h1>Clientes</h1><div className="sub">Escolha os agentes de cada cliente e envie o link: ele instala no celular ou no computador e usa a <b>sua</b> chave do Claude.</div></div>
        <button className="btn primary" onClick={() => setNovo(true)}><Plus size={16} /> Novo cliente</button></div>
      <div className="como-funciona">
        <div><span className="n">1</span><div><b className="small">Crie o cliente</b><div className="xsmall muted">Nome e os agentes que ele comprou.</div></div></div>
        <div><span className="n">2</span><div><b className="small">Envie o acesso</b><div className="xsmall muted">Link, usuário e senha, num toque pelo WhatsApp.</div></div></div>
        <div><span className="n">3</span><div><b className="small">Acompanhe</b><div className="xsmall muted">Gasto do mês, canais ligados e suspender se não pagar.</div></div></div>
      </div>
      {info && !info.ia && <div className="banner bad">O seu servidor ainda não tem a chave do Claude: sem ela, o Joe dos clientes não responde. Cole em Conexões › Chave API do cérebro.</div>}
      {info && !info.publico && <div className="banner mt8">O servidor não sabe o próprio endereço público (PUBLIC_URL). No Render isso é automático; aqui o link usa o endereço que você está acessando.</div>}
      {erro && <div className="banner bad mt8">{erro}</div>}
      {lista === null ? <div className="row mt24" style={{ justifyContent: 'center' }}><span className="spinner" /></div> : !lista.length ? (
        <Empty icon={<Users size={24} />} title="Nenhum cliente ainda" text="Crie o primeiro: escolha os agentes (ex.: só o Joe) e o app gera o link de instalação." action={<button className="btn primary" onClick={() => setNovo(true)}>Criar cliente</button>} />
      ) : (
        <div className="col mt16" style={{ gap: 12 }}>
          {lista.map((c) => (
            <div key={c.id} className={cls('card', !c.ativo && 'pausado')}>
              <div className="row between" style={{ gap: 10, flexWrap: 'wrap' }}>
                <div className="grow" style={{ minWidth: 0 }}>
                  <b>{c.nome}</b>{c.empresa && c.empresa !== c.nome && <span className="xsmall muted"> · {c.empresa}</span>} {!c.ativo && <span className="chip bad">suspenso</span>}
                  <div className="row mt8" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {c.agentes.map((a) => <span key={a} className="chip agent row" style={{ gap: 4 }}><AgentAvatar id={a} size={16} /> {AGENTS[a].name}</span>)}
                    <span className={cls('chip', c.canais.whatsapp && 'good')}>WhatsApp {c.canais.whatsapp ? 'ligado' : 'não conectado'}</span>
                    <span className={cls('chip', c.canais.instagram && 'good')}>Instagram {c.canais.instagram ? 'ligado' : 'não conectado'}</span>
                  </div>
                </div>
                <div className="col" style={{ alignItems: 'flex-end', gap: 2 }}>
                  <b>{brl(gastoMes(c) * cotacao())}</b>
                  <span className="xsmall muted">gasto de IA no mês{c.limiteReais > 0 ? ` (limite ${brl(c.limiteReais)})` : ''} · {c.consumo.chamadas} respostas · {c.conversas} conversas</span>
                  {c.limiteReais > 0 && <div className="manual-barra" style={{ width: 220, margin: '6px 0 0' }} aria-label={`${Math.round((c.gastoReais / c.limiteReais) * 100)}% do limite`}><span style={{ width: `${Math.min(100, (c.gastoReais / c.limiteReais) * 100)}%`, background: c.gastoReais >= c.limiteReais ? 'var(--bad, #c2410c)' : c.gastoReais >= c.limiteReais * 0.8 ? '#e3a008' : 'var(--good)' }} /></div>}
                </div>
              </div>
              {c.ativo && (
                <div className="acesso mt12">
                  <div><span className="xsmall muted">Link para baixar</span><b className="small" style={{ wordBreak: 'break-all' }}>{c.instalar}</b></div>
                  <div><span className="xsmall muted">Usuário</span><b>{c.usuario}</b></div>
                  <div><span className="xsmall muted">Senha</span><b>{c.senha || '(gere uma senha nova)'}</b></div>
                </div>
              )}
              {c.ativo && (
                <div className="row mt12" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <button className="btn soft sm" onClick={() => copiar(mensagem(c), 'Mensagem com link, usuário e senha copiada.')}><Copy size={14} /> Copiar acesso</button>
                  <a className="btn soft sm" href={`https://wa.me/?text=${encodeURIComponent(mensagem(c))}`} target="_blank" rel="noreferrer"><MessageCircle size={14} /> Enviar pelo WhatsApp</a>
                  <button className="btn soft sm" onClick={() => setQr(c)}><QrCode size={14} /> QR code</button>
                </div>
              )}
              <div className="row mt12" style={{ gap: 6, flexWrap: 'wrap' }}>
                <button className="btn ghost sm" onClick={() => setEditar({ ...c })}><Users size={14} /> Agentes e limite</button>
                {c.ativo && <button className="btn ghost sm" onClick={async () => { if (await confirmDialog('Gerar uma senha nova? A senha antiga para de funcionar e os aparelhos do cliente pedem para entrar de novo (os dados dele continuam).')) { await cApi(`/api/clientes/${c.id}/nova-senha`, { method: 'POST' }); await carregar(); toast.ok('Senha nova gerada. Envie para o cliente.'); } }}><RefreshCw size={14} /> Senha nova</button>}
                <button className="btn ghost sm" onClick={async () => { if (c.ativo ? await confirmDialog(`Suspender ${c.nome}? O app dele para de funcionar até você reativar (os dados ficam guardados).`) : true) await salvar(c, { ativo: !c.ativo }); }}><Power size={14} /> {c.ativo ? 'Suspender' : 'Reativar'}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={novo} onClose={() => setNovo(false)} title="Novo cliente"
        footer={<><button className="btn ghost" onClick={() => setNovo(false)}>Cancelar</button><button className="btn primary" disabled={busy} onClick={criar}>{busy ? <span className="spinner" /> : <Link2 size={16} />} Criar e gerar link</button></>}>
        <Field label="Nome do cliente"><input className="input" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Pizzaria do Zé" /></Field>
        <b className="small mt16" style={{ display: 'block' }}>Agentes que ele vai ter</b>
        <div className="mt8"><EscolherAgentes valor={agentes} onChange={setAgentes} /></div>
        <p className="xsmall muted mt12">O cliente usa a sua chave do Claude (o gasto aparece aqui). Ele conecta o próprio WhatsApp e Instagram. Os dados dele ficam separados dos seus.</p>
      </Modal>

      <Modal open={!!editar} onClose={() => setEditar(null)} title={`Agentes e limite de ${editar?.nome ?? ''}`}
        footer={<><button className="btn ghost" onClick={() => setEditar(null)}>Cancelar</button><button className="btn primary" onClick={async () => { if (!editar) return; if (!editar.agentes.length) return toast.err('Escolha pelo menos um agente.'); if (!(editar.limiteReais >= 0)) return toast.err('Limite inválido.'); await salvar(editar, { agentes: editar.agentes, limiteReais: editar.limiteReais, cotacao: cotacao() } as never); setEditar(null); }}>Salvar</button></>}>
        {editar && <EscolherAgentes valor={editar.agentes} onChange={(v) => setEditar({ ...editar, agentes: v })} />}
        {editar && <Field label="Limite de gasto de IA por mês (R$) — 0 = sem limite"><input className="input" inputMode="decimal" value={String(editar.limiteReais || '')} placeholder="Ex.: 80" onChange={(e) => setEditar({ ...editar, limiteReais: Number(e.target.value.replace(',', '.')) || 0 })} /></Field>}
        {editar && <p className="xsmall muted">Você recebe um aviso no celular quando ele chegar a 80% e a 100%. O Joe nunca para de atender por causa do limite.</p>}
      </Modal>

      <Modal open={!!qr} onClose={() => setQr(null)} title={`Link de ${qr?.nome ?? ''}`}
        footer={<><button className="btn ghost" onClick={() => qr && copiar(mensagem(qr), 'Mensagem copiada.')}><Copy size={14} /> Copiar acesso</button>{qr && <a className="btn primary" href={`https://wa.me/?text=${encodeURIComponent(mensagem(qr))}`} target="_blank" rel="noreferrer"><MessageCircle size={16} /> Enviar pelo WhatsApp</a>}</>}>
        {qr && <><Qr texto={qr.instalar} /><p className="small text2 mt12" style={{ textAlign: 'center' }}>Aponte a câmera do celular para o código, ou envie o link. O cliente entra com o usuário e a senha abaixo e instala o app.</p>
          <div className="acesso mt12"><div><span className="xsmall muted">Link para baixar</span><b className="small" style={{ wordBreak: 'break-all' }}>{qr.instalar}</b></div><div><span className="xsmall muted">Usuário</span><b>{qr.usuario}</b></div><div><span className="xsmall muted">Senha</span><b>{qr.senha}</b></div></div></>}
      </Modal>
    </div>
  );
}
