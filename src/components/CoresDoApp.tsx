// Pinta o aplicativo do cliente com a cor do ramo (ou da logo) e deixa trocar em Ajustes.
import { useEffect } from 'react';
import { Check } from 'lucide-react';
import { coresDoApp, PADRAO_APP, TEMAS_APP, temaDoRamo } from '../lib/temaApp';
import { cls } from '../lib/util';
import { ehRevenda } from '../services/connector';
import { useApp } from '../store/store';

export function PintarApp() {
  const ramo = useApp((s) => s.company.segment), nome = useApp((s) => s.company.tradeName), corApp = useApp((s) => s.brand.corApp), corLogo = useApp((s) => s.brand.corLogo), revenda = useApp(() => ehRevenda());
  useEffect(() => {
    const r = document.documentElement, cores = revenda ? {} : coresDoApp(ramo || nome, corApp, corLogo);
    for (const [k, v] of Object.entries(cores)) r.style.setProperty(k, v);
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]'), antes = meta?.content; if (meta && cores['--bg']) meta.content = '#ffffff';
    return () => { for (const k of Object.keys(cores)) r.style.removeProperty(k); if (meta && antes) meta.content = antes; };
  }, [ramo, nome, corApp, corLogo, revenda]);
  return null;
}
export function EscolherCores() {
  const ramo = useApp((s) => s.company.segment || s.company.tradeName), { corApp = '', corLogo } = useApp((s) => s.brand), auto = temaDoRamo(ramo);
  const por = (v: string) => useApp.setState((s) => ({ brand: { ...s.brand, corApp: v || undefined } }));
  const op = (v: string, nome: string, cor: string) => <button type="button" key={v || 'auto'} role="radio" aria-checked={corApp === v} className={cls(corApp === v && 'sim')} onClick={() => por(v)}><i style={{ background: cor }}>{corApp === v && <Check size={16} />}</i>{nome}</button>;
  return <div className="ca-cores" role="radiogroup" aria-label="Cor do aplicativo">{op('', 'Do meu ramo', auto.cor)}{corLogo && op('logo', 'Da minha logo', coresDoApp('', 'logo', corLogo)['--verde'])}{[...TEMAS_APP, PADRAO_APP].filter((t) => t.id !== auto.id).map((t) => op(t.id, t.nome, t.cor))}</div>;
}
