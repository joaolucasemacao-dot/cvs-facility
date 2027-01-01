// O vídeo aprovado vira anúncio: cidade, Página, valor e pronto. O total aparece antes, e nada vai ao ar sem ele.
import { erroClaro } from '../../lib/erroClaro.ts';
import { useEffect, useState } from 'react';
import { Megaphone } from 'lucide-react';
import { EscolherVerba } from '../../components/Anuncio';
import { LigarAnuncios } from '../../components/Carrossel';
import { Espera } from '../../components/Espera';
import { Field, Modal, toast } from '../../components/ui';
import { erroDaVerba, lerCidade, tetoCentavos } from '../../lib/anuncios';
import { money } from '../../lib/util';
import { paginasDaConta, useAnuncios, type Escolha } from '../../services/anuncios';
import { emBase64 } from '../../services/carrossel';
import { cApi } from '../../services/connector';
import { quadroDoVideo } from '../../services/videos';
import type { Pedido } from './Pedidos';

const msg = (e: unknown) => erroClaro(e);
const inteira = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, '')}`);
export function AnunciarVideo({ v, url, onClose, onNoAr }: { v: Pedido; url: string; onClose: () => void; onNoAr: () => void }) {
  const an = useAnuncios(), t = v.trabalho, quem = t.empresa || v.nome;
  const [conta, setConta] = useState(false), [paginas, setPaginas] = useState<Escolha[] | null>(null), [pagina, setPagina] = useState(''), [cidade, setCidade] = useState(t.cidade), [verba, setVerba] = useState({ porDia: 10, dias: 7 }), [busy, setBusy] = useState(false), [erro, setErro] = useState('');
  const [titulo, setTitulo] = useState(inteira(v.tema, 40)), [texto, setTexto] = useState(`${v.roteiro[0]?.fala || v.tema}\n${quem}${t.cidade ? `, em ${t.cidade.split(',')[0]}` : ''}.\nToque no botão e chame no WhatsApp.`);
  useEffect(() => { if (!an.ligado) return; void Promise.all([paginasDaConta(), cApi<{ clientes: { id: string; perfil: { pagina: string; cidade: string; uf: string } }[] }>('/api/clientes')]).then(([l, c]) => { const p = c.clientes.find((x) => x.id === v.cliente)?.perfil; setPaginas(l); setPagina(p?.pagina || l.find((x) => x.nome.toLowerCase() === quem.toLowerCase())?.id || ''); if (p?.cidade) setCidade([p.cidade, p.uf].filter(Boolean).join(', ')); }).catch((e) => { setErro(msg(e)); setPaginas([]); }); }, [an.ligado]); // eslint-disable-line react-hooks/exhaustive-deps
  const l = lerCidade(cidade), falta = !pagina ? 'Escolha a Página do Facebook.' : !l.uf ? 'Escreva a cidade com o estado.' : !titulo.trim() || !texto.trim() ? 'Escreva o título e o texto.' : erroDaVerba(verba);
  const enviar = async () => {
    setBusy(true); setErro('');
    try {
      const capa = await quadroDoVideo(url, 1080); if (!capa.capa) throw new Error('Não consegui tirar a capa do vídeo. Baixe, salve em MP4 e use Enviar editado.');
      await cApi(`/api/clientes/${v.cliente}`, { method: 'PUT', body: JSON.stringify({ perfil: { ...l, pagina } }) });
      await cApi('/api/anuncios', { method: 'POST', body: JSON.stringify({ cliente: v.cliente, video: v.id, nome: v.nome, ...l, ...verba, confirmo: tetoCentavos(verba), titulo: titulo.trim(), texto: texto.trim(), imagens: [await emBase64(await (await fetch(capa.capa)).blob())], ligar: true }) });
      toast.ok('No ar. A Meta confere antes de mostrar.'); onNoAr();
    } catch (e) { setErro(msg(e)); } finally { setBusy(false); }
  };
  if (conta) return <LigarAnuncios revenda onClose={() => setConta(false)} onPronto={() => { setConta(false); void an.ver(); }} />;
  return (
    <Modal open onClose={busy ? () => undefined : onClose} title="Anunciar este vídeo" footer={!an.ligado ? undefined : <button className="btn primary verde grande" disabled={busy || !!falta || !paginas} onClick={() => void enviar()}><Megaphone size={18} /> Pôr no ar · até {money(verba.porDia * verba.dias)}</button>}>
      <div className="col" style={{ gap: 16 }}>
        {!an.lido ? <Espera id="conta-anuncios" segundos={2} texto="Abrindo" curto /> : !an.ligado ? <><p>Para anunciar daqui, ligue a sua conta de anúncios da Meta. É uma vez só.</p><button className="btn primary verde grande" onClick={() => setConta(true)}>Ligar a conta</button><button className="btn ghost grande" onClick={onNoAr}>Já coloquei no ar pelo Gerenciador</button></>
        : busy ? <Espera id="anuncio-video" segundos={75} texto="A Meta está preparando o vídeo" /> : !paginas ? <Espera id="paginas-meta" segundos={3} texto="Buscando as Páginas" /> : <>
          <Field label={`Página do Facebook de ${quem}`}>{paginas.length ? <select className="select" value={pagina} onChange={(e) => setPagina(e.target.value)}><option value="">Escolher…</option>{paginas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select> : <p className="fe-nota">A sua conta ainda não tem acesso a nenhuma Página. Peça o acesso no Gerenciador de Negócios.</p>}</Field>
          <Field label="Cidade e estado"><input className="input grande" maxLength={60} value={cidade} onChange={(e) => setCidade(e.target.value)} placeholder="Ex.: Santos, SP" /></Field>
          <Field label="Título"><input className="input grande" maxLength={60} value={titulo} onChange={(e) => setTitulo(e.target.value)} /></Field>
          <Field label="Texto"><textarea className="textarea" rows={4} maxLength={600} value={texto} onChange={(e) => setTexto(e.target.value)} /></Field>
          <EscolherVerba v={verba} set={setVerba} />
          <p className="fe-nota">O valor sai do <b>seu</b> cartão na Meta e nunca passa do total. Quem tocar cai no WhatsApp ligado à Página.</p>
          {falta && <p className="fe-nota">{falta}</p>}</>}
        {erro && <p className="fe-erro" role="alert">{erro}</p>}
      </div>
    </Modal>
  );
}
