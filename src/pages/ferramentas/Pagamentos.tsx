// Mercado Pago (opcional): o link de pagamento aceita Pix e cartão, e o servidor avisa sozinho quando a pessoa pagou.
import { useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Field, Modal, toast } from '../../components/ui';
import { cApi, connectorConf } from '../../services/connector';
import { useApp } from '../../store/store';
import type { Charge } from '../../store/types';

export function usePagamentos() {
  const [ligado, setLigado] = useState(false), servidor = !!connectorConf();
  const ver = useCallback(async () => {
    if (!servidor) return;
    try {
      const r = await cApi<{ ligado: boolean; pagas: string[] }>('/api/cobrar');
      setLigado(r.ligado);
      const s = useApp.getState();
      for (const id of r.pagas) if (s.charges.some((c) => c.id === id && c.status !== 'paga')) s.updateCharge(id, { status: 'paga' });
    } catch { /* sem internet: o Pix comum continua funcionando */ }
  }, [servidor]);
  useEffect(() => { void ver(); }, [ver]);
  const criarLink = async (c: Charge) => {
    try { const r = await cApi<{ link: string }>('/api/cobrar/link', { method: 'POST', body: JSON.stringify({ id: c.id, nome: c.customer, valor: c.amount, descricao: c.description }) }); useApp.getState().updateCharge(c.id, { link: r.link }); }
    catch (e) { toast.err(`${e instanceof Error ? e.message : e} Use o código Pix por enquanto.`); }
  };
  return { ligado, servidor, ver, criarLink };
}

export function ConectorPagamento({ mp }: { mp: ReturnType<typeof usePagamentos> }) {
  const [abre, setAbre] = useState(false), [token, setToken] = useState(''), [busy, setBusy] = useState(false);
  if (!mp.servidor) return null;
  const salvar = async (v: string) => {
    setBusy(true);
    try { await cApi('/api/cobrar/ligar', { method: 'POST', body: JSON.stringify({ token: v.trim() }) }); await mp.ver(); toast.ok(v ? 'Mercado Pago ligado!' : 'Mercado Pago desligado.'); setAbre(false); setToken(''); }
    catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (<>
    <button type="button" className="fe-extra" onClick={() => setAbre(true)}><span aria-hidden>{mp.ligado ? '✅' : '🔔'}</span><span className="grow"><b>{mp.ligado ? 'Mercado Pago ligado' : 'Saber na hora quem pagou'}</b><small>{mp.ligado ? 'Aviso você quando cair' : 'Opcional: ligue o seu Mercado Pago'}</small></span></button>
    <Modal open={abre} onClose={() => setAbre(false)} title="Mercado Pago" footer={mp.ligado ? <button className="btn ghost grande" disabled={busy} onClick={() => void salvar('')}>Desligar</button> : <button className="btn primary verde grande" disabled={busy || token.trim().length < 20} onClick={() => void salvar(token)}>{busy ? 'Conferindo…' : 'Ligar'}</button>}>
      {mp.ligado ? <p className="fe-grande">Suas cobranças vão com um link que aceita Pix e cartão. Quando a pessoa paga, eu marco sozinho e aviso você.</p> : <>
        <p className="text2">Com ele, a cobrança vai com um link que aceita Pix e cartão, e eu aviso quando cair. O Mercado Pago cobra a taxa dele por venda.</p>
        <ol className="pr-guia mt12"><li><span>1</span><div>Abra <a href="https://www.mercadopago.com.br/developers/panel/app" target="_blank" rel="noreferrer">Suas integrações <ExternalLink size={13} /></a> e entre na sua conta.</div></li><li><span>2</span><div>Toque em <b>Criar aplicação</b>. No nome, escreva "Cobranças".</div></li><li><span>3</span><div>Entre em <b>Credenciais de produção</b> e copie o <b>Access Token</b>.</div></li><li><span>4</span><div>Cole aqui embaixo.</div></li></ol>
        <div className="mt12"><Field label="Access Token"><input className="input grande" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="APP_USR-…" /></Field></div></>}
    </Modal>
  </>);
}
