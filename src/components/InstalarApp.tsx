// Botão "Instalar no celular / computador" (PWA). Android e computador: janela de instalação do navegador.
// iPhone/iPad: o Safari não tem botão de instalar, então mostramos o passo a passo.
import { useEffect, useState } from 'react';
import { Download, Share, Check } from 'lucide-react';

type PromptEvt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let guardado: PromptEvt | null = null;
if (typeof window !== 'undefined') window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); guardado = e as PromptEvt; });

export const instalado = () => typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);
const ios = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function InstalarApp() {
  const [pode, setPode] = useState(!!guardado);
  const [feito, setFeito] = useState(instalado());
  useEffect(() => {
    const on = (e: Event) => { e.preventDefault(); guardado = e as PromptEvt; setPode(true); };
    const ok = () => setFeito(true);
    window.addEventListener('beforeinstallprompt', on);
    window.addEventListener('appinstalled', ok);
    return () => { window.removeEventListener('beforeinstallprompt', on); window.removeEventListener('appinstalled', ok); };
  }, []);
  if (feito) return <div className="banner good"><Check size={18} /><span className="small">App instalado neste aparelho.</span></div>;
  return (
    <div className="card tight col" style={{ gap: 8 }}>
      <b className="small row" style={{ gap: 8 }}><Download size={16} /> Instale o app neste aparelho</b>
      {pode ? (
        <button className="btn primary" onClick={async () => { const e = guardado; if (!e) return; await e.prompt(); const r = await e.userChoice; if (r.outcome === 'accepted') setFeito(true); guardado = null; setPode(false); }}>
          <Download size={16} /> Instalar agora
        </button>
      ) : ios() ? (
        <p className="small text2">No iPhone: abra este link no <b>Safari</b>, toque em <Share size={14} style={{ verticalAlign: 'middle' }} /> <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.</p>
      ) : (
        <p className="small text2">No Chrome ou Edge: toque no menu <b>⋮</b> e escolha <b>Instalar app</b> (ou <b>Adicionar à tela inicial</b>). No computador, aparece também um ícone de instalar na barra de endereço.</p>
      )}
    </div>
  );
}
