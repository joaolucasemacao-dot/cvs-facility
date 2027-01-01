// "Baixar o app no celular" (PWA). Android e computador: janela de instalação do navegador.
// iPhone/iPad: não existe botão de instalar, então mostramos o caminho. Em navegadores que não instalam, o link vai para o Safari/Chrome.
import { copiarTexto } from '../lib/copiar';
import { useEffect, useState } from 'react';
import { Download, Share, Check, Copy } from 'lucide-react';
import { linkDoApp } from '../lib/espaco';
import { useHost } from '../lib/host';
import { toast } from './ui';

type PromptEvt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let guardado: PromptEvt | null = null;
if (typeof window !== 'undefined') window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); guardado = e as PromptEvt; });

export const instalado = () => typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);
export const ios = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/** Safari de verdade (Chrome, Edge, Copilot, Instagram etc. no iPhone se identificam de outro jeito) */
const safari = () => /version\/[\d.]+.*safari/i.test(navigator.userAgent) && !/crios|fxios|edgios|copilot|opt\/|gsa\/|duckduckgo|instagram|fban|fbav|whatsapp/i.test(navigator.userAgent);

export function InstalarApp() {
  const [pode, setPode] = useState(!!guardado);
  const [feito, setFeito] = useState(instalado());
  const dentroDoClaude = useHost((h) => !!h.sample);
  useEffect(() => {
    const on = (e: Event) => { e.preventDefault(); guardado = e as PromptEvt; setPode(true); };
    const ok = () => setFeito(true);
    window.addEventListener('beforeinstallprompt', on);
    window.addEventListener('appinstalled', ok);
    return () => { window.removeEventListener('beforeinstallprompt', on); window.removeEventListener('appinstalled', ok); };
  }, []);
  if (feito || dentroDoClaude) return null; // na demonstração dentro do Claude não há o que instalar
  const link = linkDoApp();
  const copiar = async () => { try { await copiarTexto(link); toast.ok('Link copiado. Agora abra o navegador e cole.'); } catch { toast.info('Segure o dedo no link para copiar.'); } };
  const noSafari = ios() && !safari();
  return (
    <section className="baixar" aria-label="Baixar o app">
      <h3><Download size={18} /> Baixe o app no seu celular</h3>
      {pode ? (
        <button className="btn primary" style={{ justifyContent: 'center' }} onClick={async () => { const e = guardado; if (!e) return; await e.prompt(); const r = await e.userChoice; if (r.outcome === 'accepted') setFeito(true); guardado = null; setPode(false); }}>
          <Download size={16} /> Baixar agora
        </button>
      ) : ios() ? (
        <ol>
          {noSafari && <li><i>1</i><span>Copie o link aqui embaixo e abra no <b>Safari</b> (o ícone de bússola azul). Este navegador pode não instalar.</span></li>}
          <li><i>{noSafari ? 2 : 1}</i><span>Toque em <Share size={15} style={{ verticalAlign: '-2px' }} /> <b>Compartilhar</b>.</span></li>
          <li><i>{noSafari ? 3 : 2}</i><span>Escolha <b>Adicionar à Tela de Início</b> e toque em <b>Adicionar</b>.</span></li>
          <li><i>{noSafari ? 4 : 3}</i><span>Abra pelo ícone novo e entre com o <b>mesmo usuário e senha</b>. O iPhone pede só na primeira vez.</span></li>
        </ol>
      ) : (
        <ol>
          <li><i>1</i><span>No <b>Chrome</b>, toque no menu <b>⋮</b> (no computador, no ícone de instalar ao lado do endereço).</span></li>
          <li><i>2</i><span>Escolha <b>Instalar app</b> ou <b>Adicionar à tela inicial</b>.</span></li>
        </ol>
      )}
      <button type="button" className="link" onClick={() => void copiar()}><Copy size={15} /><span>{link}</span><b>Copiar</b></button>
    </section>
  );
}
export const AppBaixado = () => (instalado() ? <div className="banner good"><Check size={18} /><span className="small">App instalado neste aparelho.</span></div> : null);
