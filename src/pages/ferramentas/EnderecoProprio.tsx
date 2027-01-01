// O endereço próprio do site (exemplo.com.br): escolher, pagar por Pix e acompanhar. Quem compra e liga é a revenda, pelo painel dela.
import { erroClaro } from '../../lib/erroClaro.ts';
import { Ic } from '../../components/Ic';
import { copiarTexto } from '../../lib/copiar';
import { useEffect, useState } from 'react';
import { Copy, Search } from 'lucide-react';
import QRCode from 'qrcode';
import { Espera } from '../../components/Espera';
import { Field, Modal, toast } from '../../components/ui';
import { cls, money } from '../../lib/util';
import { site as api, type BuscaDominio, type DominioCliente, type SituacaoSite } from '../../services/site';

export const falaDominio = (d: DominioCliente | null | undefined, preco: number) => (!d ? `Ex.: suaempresa.com.br, ${money(preco)} por ano` : d.estado === 'pedido' ? `${d.nome}: falta pagar` : d.estado === 'noar' ? `${d.nome} está no ar` : `${d.nome}: estamos cuidando`);
const sugerir = (n: string) => n.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 26);

export function EnderecoProprio({ sit, nome, noAr, onSit, onClose }: { sit: SituacaoSite; nome: string; noAr: boolean; onSit: (s: SituacaoSite) => void; onClose: () => void }) {
  const d = sit.dominio, [q, setQ] = useState(sugerir(nome)), [r, setR] = useState<BuscaDominio | null>(null), [busy, setBusy] = useState<'' | 'procura' | 'pede'>(''), [qr, setQr] = useState('');
  useEffect(() => { if (d?.pix) void QRCode.toDataURL(d.pix, { margin: 1, width: 460 }).then(setQr); }, [d?.pix]);
  const fazer = async (o: 'procura' | 'pede', f: () => Promise<void>) => { setBusy(o); try { await f(); } catch (e) { toast.err(erroClaro(e)); } finally { setBusy(''); } };
  const procurar = (n = q) => fazer('procura', async () => { setQ(n.replace(/\.com\.br$/, '')); setR(null); setR(await api.procurar(n)); });
  const pedir = (n: string) => fazer('pede', async () => { onSit(await api.pedir(n)); setR(null); });
  if (d) {
    const passo = d.estado === 'pedido' ? 0 : d.estado === 'avisou' ? 1 : d.estado === 'pago' ? 2 : 3;
    return (
      <Modal open onClose={onClose} title={d.nome} footer={d.estado === 'pedido' ? <button className="btn primary verde grande" disabled={!!busy} onClick={() => void fazer('pede', async () => { onSit(await api.paguei()); toast.ok('Aviso enviado!'); })}>Já paguei</button> : <button className="btn primary verde grande" onClick={onClose}>Entendi</button>}>
        <div className="col" style={{ gap: 16 }}>
          {d.estado === 'pedido' ? <>
            <p className="fe-grande">Pague <b>{money(d.preco)}</b> por Pix. Vale por 1 ano.</p>
            {qr && <img className="fe-qr" src={qr} alt="QR Code do Pix" />}
            <button type="button" className="btn soft grande" onClick={async () => { try { await copiarTexto(d.pix); toast.ok('Pix copiado. Cole no app do seu banco.'); } catch { toast.err('Não consegui copiar.'); } }}><Copy size={18} /> Copiar o Pix</button>
            {api.exemplo() && <p className="fe-nota">Aqui é a demonstração: nada é cobrado.</p>}
            <button type="button" className="pr-link" onClick={() => void fazer('pede', async () => { onSit(await api.desistir()); })}>Quero outro endereço</button>
          </> : <>
            <ol className="st-andar">{['Endereço escolhido', d.semPix ? 'Combinar o pagamento' : 'Conferir o pagamento', 'Comprar e ligar', 'No ar'].map((t, i) => <li key={t} className={cls(i < passo || passo === 3 ? 'feito' : i === passo && 'agora')}><span aria-hidden>{i < passo || passo === 3 ? <Ic e="✓" s={15} /> : i + 1}</span>{t}</li>)}</ol>
            <p className="fe-grande">{passo === 3 ? `Seu site abre em ${d.nome}. Já pode colocar no cartão e no Instagram.` : d.semPix && passo === 1 ? 'Seu pedido chegou. Quem te atende vai combinar o pagamento com você.' : passo === 1 ? 'Seu aviso chegou. Assim que o Pix for conferido, o endereço é comprado.' : 'Pagamento recebido. Depois de ligado, o endereço pode levar até 24 horas para abrir.'}</p>
            {passo < 3 && noAr && <p className="fe-nota">Enquanto isso, o seu link atual continua funcionando.</p>}
          </>}
        </div>
      </Modal>
    );
  }
  return (
    <Modal open onClose={onClose} title="Endereço próprio" footer={busy ? <Espera id={busy === 'procura' ? 'dominio-procura' : 'dominio-pede'} segundos={busy === 'procura' ? 4 : 2} texto={busy === 'procura' ? 'Vendo se está livre' : 'Guardando'} /> : r && r.livre !== false ? <button className="btn primary verde grande" onClick={() => void pedir(r.nome)}>Quero este por {money(r.preco)}</button> : <button className="btn primary verde grande" disabled={q.trim().length < 2} onClick={() => void procurar()}><Search size={18} /> Ver se está livre</button>}>
      <div className="col" style={{ gap: 16 }}>
        <p className="fe-grande">É o nome que a pessoa digita para achar você. Custa {money(sit.preco)} por ano.</p>
        <Field label="Como você quer?"><span className="st-dominio"><input className="input grande" value={q} maxLength={40} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => { setQ(e.target.value); setR(null); }} onKeyDown={(e) => { if (e.key === 'Enter' && q.trim().length > 1) void procurar(); }} /><b>.com.br</b></span></Field>
        {r && <div className={cls('st-livre', r.livre === false && 'nao')} role="status"><span aria-hidden><Ic e={r.livre === false ? '🚫' : r.livre ? '✅' : '🔎'} s={26} /></span><span><b>{r.nome}</b><small>{r.livre === false ? 'Já tem dono.' : r.livre ? 'Está livre!' : 'Não consegui conferir agora. Se já tiver dono, você escolhe outro sem pagar de novo.'}</small></span></div>}
        {!!r?.sugestoes.length && <div className="field"><span>Estes parecem livres</span><div className="fe-chips coluna">{r.sugestoes.map((x) => <button type="button" key={x} onClick={() => void procurar(x)}>{x}</button>)}</div></div>}
      </div>
    </Modal>
  );
}
