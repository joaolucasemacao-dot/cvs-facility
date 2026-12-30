// Minha página: o site da empresa em um toque. Mostra os produtos, o horário e o botão do WhatsApp.
import { useState } from 'react';
import { ChevronRight, Copy, Eye, Plus, Share2 } from 'lucide-react';
import { HeroiFerramenta } from '../../components/Ferramentas';
import { soltarConfete } from '../../components/Confete';
import { Field, Switch, toast } from '../../components/ui';
import { cls, money } from '../../lib/util';
import { novoProduto } from '../../services/catalogo';
import { connectorConf } from '../../services/connector';
import { EditarProduto, Foto } from '../agents/JoeCatalogo';
import { useApp } from '../../store/store';
import type { Produto } from '../../store/types';

export const linkDaPagina = () => { const c = connectorConf(); return c ? `${c.url}/loja` : ''; };

export function VitrinePage() {
  const v = useApp((s) => s.ferramentas.vitrine) ?? { ligada: false, frase: '' }, company = useApp((s) => s.company), produtos = useApp((s) => s.produtos).filter((p) => p.ativo !== false);
  const [edita, setEdita] = useState<Produto | null>(null);
  const { setFerramentas, setCompany } = useApp.getState();
  const link = linkDaPagina(), nome = company.tradeName || company.name, temZap = company.phone.replace(/\D/g, '').length >= 10;
  const mudar = (p: Partial<typeof v>) => setFerramentas({ vitrine: { ...v, ...p } });
  const ligar = (on: boolean) => {
    if (on && !nome) return toast.err('Escreva o nome da empresa primeiro.');
    if (on && !temZap) return toast.err('Escreva o seu WhatsApp, com DDD. É para lá que a página leva as pessoas.');
    mudar({ ligada: on });
    if (on) { soltarConfete(50); toast.ok('Sua página está no ar!'); } else toast.info('Página desligada.');
  };
  const mandar = async () => {
    const texto = `${nome}: veja o que temos e chame no WhatsApp.`;
    if (navigator.share) { try { await navigator.share({ title: nome, text: texto, url: link }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(link); toast.ok('Link copiado.'); } catch { toast.err('Não consegui copiar.'); }
  };
  return (
    <div className="page fe">
      <HeroiFerramenta id="vitrine" titulo={v.ligada ? 'Sua página está no ar' : 'Um site só seu, sem trabalho'} texto={v.ligada ? 'Coloque o link no Instagram e no Google.' : 'Eu monto com os seus produtos e o botão do WhatsApp.'} />
      {v.ligada && (link
        ? <div className="fe-cartao"><p className="fe-link">{link.replace(/^https?:\/\//, '')}</p><div className="pr-decide"><a className="btn ghost grande" href={link} target="_blank" rel="noreferrer"><Eye size={18} /> Abrir</a><button className="btn primary verde grande" onClick={() => void mandar()}>{typeof navigator.share === 'function' ? <><Share2 size={18} /> Enviar</> : <><Copy size={18} /> Copiar</>}</button></div></div>
        : <p className="fe-nota">Aqui é a demonstração. No seu aplicativo, o link aparece neste lugar.</p>)}
      <div className="fe-cartao">
        {!nome && <Field label="Nome da empresa"><input className="input grande" maxLength={60} defaultValue="" onBlur={(e) => setCompany({ tradeName: e.target.value.trim() })} /></Field>}
        <Field label="Seu WhatsApp"><input className="input grande" type="tel" inputMode="tel" maxLength={20} value={company.phone} onChange={(e) => setCompany({ phone: e.target.value })} placeholder="DDD + número" /></Field>
        <Field label="Frase da página (se quiser)"><input className="input grande" maxLength={90} value={v.frase} onChange={(e) => mudar({ frase: e.target.value })} placeholder={company.segment ? `Ex.: ${company.segment}${company.city ? ` em ${company.city}` : ''}` : 'Ex.: Bolos caseiros em Santos'} /></Field>
      </div>
      <section>
        <h2 className="fe-titulo">O que aparece</h2>
        {produtos.length > 0 && <div className="fe-lista">{produtos.slice(0, 60).map((p) => <button type="button" key={p.id} className="fe-linha" onClick={() => setEdita(p)}>{p.fotos[0] ? <Foto k={p.fotos[0].key} alt="" className="fe-mini" /> : <span className="fe-mini" aria-hidden>📦</span>}<span className="grow"><b>{p.nome}</b><small>{p.preco ? money(p.preco) : 'preço a combinar'}</small></span><ChevronRight size={18} /></button>)}</div>}
        <button type="button" className={cls('btn soft grande', produtos.length > 0 && 'mt12')} onClick={() => setEdita(novoProduto())}><Plus size={18} /> {produtos.length ? 'Colocar outro' : 'Colocar o primeiro produto ou serviço'}</button>
      </section>
      <div className="fe-extra"><span aria-hidden>🌐</span><span className="grow"><b>Página no ar</b><small>{v.ligada ? 'Qualquer pessoa com o link vê' : 'Só você vê por enquanto'}</small></span><Switch on={v.ligada} onChange={ligar} label="Página no ar" /></div>
      {!v.ligada && <div className="pr-pe fixo"><button className="btn primary verde grande" onClick={() => ligar(true)}>Colocar no ar</button></div>}
      {edita && <EditarProduto inicial={edita} onClose={() => setEdita(null)} />}
    </div>
  );
}
