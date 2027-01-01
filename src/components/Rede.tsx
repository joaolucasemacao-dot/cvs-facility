import { Component, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { RotateCw, WifiOff } from 'lucide-react';
import { lazy } from 'react';

const MARCA = 'cvs-recarregou', ehArquivo = (e: unknown) => /dynamically imported|importing a module|module script|Loading chunk|preload CSS/i.test(String((e as Error)?.message ?? e));
const semNet = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** recarrega na mesma tela, no máximo uma vez a cada 30 s (para nunca ficar girando) */
function recarregar(e: unknown): boolean {
  if (semNet() || !ehArquivo(e)) return false;
  try { if (Date.now() - +(sessionStorage.getItem(MARCA) ?? 0) < 30_000) return false; sessionStorage.setItem(MARCA, String(Date.now())); } catch { return false; }
  location.reload(); return true;
}

/** Uma tela que é baixada na hora de abrir. Se o app foi atualizado enquanto estava aberto, o arquivo antigo já não existe: recarrega uma vez, sozinho, na mesma tela. */
export function tela<T, K extends keyof T>(baixar: () => Promise<T>, nome: K) {
  type Tela = T[K] extends ComponentType<infer P> ? ComponentType<P> : never;
  const pegar = async () => ({ default: (await baixar())[nome] as Tela });
  return lazy(async () => {
    try { return await pegar(); } catch (e) {
      await new Promise((ok) => setTimeout(ok, 700));
      try { return await pegar(); } catch { /* segue */ }
      if (recarregar(e)) return await new Promise<never>(() => {});
      throw e;
    }
  });
}

/** Se uma tela falhar, só ela mostra um aviso: o resto do aplicativo continua de pé. */
export class Seguro extends Component<{ children: ReactNode; onde: string; tudo?: boolean }, { erro: unknown; onde: string }> {
  state = { erro: null as unknown, onde: this.props.onde };
  static getDerivedStateFromError(erro: unknown) { return { erro: erro ?? new Error('falhou') }; }
  static getDerivedStateFromProps(p: { onde: string }, s: { erro: unknown; onde: string }) { return p.onde === s.onde ? null : { erro: null, onde: p.onde }; }
  componentDidCatch(e: unknown) { recarregar(e); } // falhou sem internet e a pessoa voltou à tela já conectada: abre de novo
  render() {
    if (!this.state.erro) return this.props.children;
    const net = semNet();
    return (
      <div className="page"><div className="fe-vazio rd-falha" role="alert">
        {net ? <WifiOff size={30} /> : <RotateCw size={30} />}
        <h2>{net ? 'Sem internet para abrir esta tela' : 'Esta tela não abriu'}</h2>
        <p>{net ? 'O que você já fez está guardado. Quando a internet voltar, toque em tentar de novo.' : 'O que você já fez está guardado. Tente de novo.'}</p>
        <button className="btn primary" onClick={() => location.reload()}><RotateCw size={17} /> Tentar de novo</button>
        {!this.props.tudo && <a className="btn ghost" href="#/">Voltar ao início</a>}
      </div></div>
    );
  }
}

/** faixa fina no alto enquanto o celular está sem internet */
export function SemInternet() {
  const [fora, setFora] = useState(semNet);
  useEffect(() => { const v = () => setFora(semNet()); addEventListener('online', v); addEventListener('offline', v); return () => { removeEventListener('online', v); removeEventListener('offline', v); }; }, []);
  const [cheio, setCheio] = useState(false);
  useEffect(() => { const v = () => setCheio(true); addEventListener('cvs-sem-espaco', v); return () => removeEventListener('cvs-sem-espaco', v); }, []);
  if (cheio) return <div className="rd-faixa" role="alert">O celular está sem espaço. Apague fotos ou vídeos para o aplicativo continuar guardando.</div>;
  return fora ? <div className="rd-faixa" role="status"><WifiOff size={15} /> Sem internet. O que você fizer fica guardado aqui.</div> : null;
}
