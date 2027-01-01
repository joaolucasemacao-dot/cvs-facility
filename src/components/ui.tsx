import { misturar } from '../lib/contraste';
import { erroClaro } from '../lib/erroClaro';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { AGENTS, type AgentId } from '../agents/registry';
import { cls, uid, plural } from '../lib/util';
import { useVoltar } from './voltar';

// ---------- escopo de cor do agente ----------
export function agentVars(id?: AgentId | null): CSSProperties {
  if (!id) return {};
  const a = AGENTS[id];
  return { ['--agent' as string]: a.tom ?? misturar(a.color, '#0b1524', 0.64), ['--agent-soft' as string]: a.soft } as CSSProperties;
}

export function AgentScope({ agent, children, className }: { agent?: AgentId | null; children: ReactNode; className?: string }) {
  return <div style={agentVars(agent)} className={className}>{children}</div>;
}

// ---------- logo ----------
/** logo oficial (vetor, fundo transparente). simbolo: versão curta, para espaço pequeno. claro: letras brancas, para fundo escuro. */
export function Logo({ altura = 36, simbolo, claro }: { altura?: number; simbolo?: boolean; claro?: boolean }) {
  const nome = simbolo ? (claro ? 'simbolo-branco' : 'simbolo') : claro ? 'logo-branca' : 'logo';
  return <img src={`./brand/${nome}.svg`} width={Math.round(altura * (simbolo ? 872 / 446 : 872 / 624))} height={altura} alt="CVS Facility" className="brand-logo" style={{ flex: 'none' }} />;
}

// ---------- toasts ----------
type ToastKind = 'good' | 'bad' | 'info';
interface ToastItem { id: string; text: string; kind: ToastKind }
const useToasts = create<{ items: ToastItem[]; push: (t: string, k: ToastKind) => void; drop: (id: string) => void }>((set) => ({
  items: [],
  push: (text, kind) => {
    const id = uid();
    set({ items: [{ id, text: plural(text), kind }] });
    setTimeout(() => set((s) => ({ items: s.items.filter((x) => x.id !== id) })), Math.min(6500, (kind === 'bad' ? 2600 : 1600) + text.length * 45));
  },
  drop: (id) => set((s) => ({ items: s.items.filter((x) => x.id !== id) })),
}));

export const toast = { // o vermelho passa pelo erroClaro: nada técnico na tela
  ok: (t: string) => useToasts.getState().push(t, 'good'),
  err: (t: string) => useToasts.getState().push(erroClaro(t), 'bad'),
  info: (t: string) => useToasts.getState().push(t, 'info'),
};

export function Toasts() {
  const { items, drop } = useToasts();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={cls('toast', t.kind)} onClick={() => drop(t.id)}>
          {t.kind === 'good' ? <CheckCircle2 size={18} /> : t.kind === 'bad' ? <AlertCircle size={18} /> : <Info size={18} />}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}

// ---------- modal / drawer ----------
export function Modal({ open, onClose, title, children, footer, wide, agent }: {
  open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean; agent?: AgentId | null;
}) {
  const mexeu = useRef(false), avisou = useRef(0);
  useEffect(() => { mexeu.current = false; }, [open]);
  // quem já digitou não perde tudo por um toque fora ou por um voltar sem querer
  useVoltar(open, onClose, () => { if (!mexeu.current || Date.now() - avisou.current < 4000) return true; avisou.current = Date.now(); toast.info('Volte de novo para fechar sem salvar.'); return false; });
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [open, onClose]);
  if (!open) return null;
  // sempre por cima de tudo (fora de cabeçalhos coloridos e de áreas com overflow/transform)
  return createPortal(
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !mexeu.current) onClose(); }} style={agentVars(agent)}>
      <div className={cls('modal', wide && 'wide')} onInput={() => { mexeu.current = true; }} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn plain" onClick={onClose} aria-label="Fechar"><X size={20} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Drawer({ open, onClose, children, agent }: { open: boolean; onClose: () => void; children: ReactNode; agent?: AgentId | null }) {
  useVoltar(open, onClose);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <>
      <div className="drawer-overlay" onClick={onClose} />
      <aside className="drawer" style={agentVars(agent)}>{children}</aside>
    </>,
    document.body,
  );
}

// ---------- form bits ----------
export function Field({ label, help, error, children, className }: { label: ReactNode; help?: ReactNode; error?: string | false | null; children: ReactNode; className?: string }) {
  return (
    <label className={cls('field', className)}>
      <span>{label}</span>
      {children}
      {error ? <em className="error">{error}</em> : help ? <em className="help">{help}</em> : null}
    </label>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return <button type="button" className={cls('switch', on && 'on')} onClick={() => onChange(!on)} role="switch" aria-checked={on} aria-label={label} />;
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: ReactNode; count?: number }[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [fim, setFim] = useState({ esq: false, dir: false });
  // no celular as abas rolam para o lado: mostra que há mais (sombra na borda) e leva a aba escolhida para a vista
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => setFim({ esq: el.scrollLeft > 4, dir: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
    medir();
    el.addEventListener('scroll', medir, { passive: true });
    window.addEventListener('resize', medir);
    return () => { el.removeEventListener('scroll', medir); window.removeEventListener('resize', medir); };
  }, [items.length]);
  useEffect(() => { const el = ref.current, a = el?.querySelector<HTMLElement>('.tab.active'); if (el && a) el.scrollLeft = a.offsetLeft - el.offsetLeft - (el.clientWidth - a.offsetWidth) / 2; }, [value]);
  return (
    <div ref={ref} className={cls('tabs', fim.dir && 'mais-dir', fim.esq && 'mais-esq')} role="tablist">
      {items.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} className={cls('tab', value === t.id && 'active')} onClick={() => onChange(t.id)}>
          {t.label}
          {t.count ? <span className="count">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="ico">{icon}</div>
      <h4>{title}</h4>
      {text && <p className="small">{text}</p>}
      {action && <div className="mt12">{action}</div>}
    </div>
  );
}

export const Spinner = () => <span className="spinner" aria-hidden />;

export function Stat({ label, value, icon, delta, tone }: { label: ReactNode; value: ReactNode; icon?: ReactNode; delta?: ReactNode; tone?: 'good' | 'bad' }) {
  return (
    <div className="card tight stat">
      <div className="label">{icon}{label}</div>
      <div className="value">{value}</div>
      {delta && <div className="delta" style={{ color: tone === 'bad' ? 'var(--bad)' : tone === 'good' ? 'var(--good)' : 'var(--muted)' }}>{delta}</div>}
    </div>
  );
}

export function Person({ name, size = 38 }: { name: string; size?: number }) {
  const ini = name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
  return <span className="person" style={{ width: size, height: size, fontSize: size * 0.34 }}>{ini}</span>;
}

/** Confirmação simples (substitui window.confirm, que é feio no celular). */
// ---------- confirmação (substitui window.confirm: bonita no celular e funciona em qualquer navegador) ----------
interface AskState { text: string; danger: boolean; okLabel: string; resolve: ((v: boolean) => void) | null }
const useAsk = create<AskState>(() => ({ text: '', danger: false, okLabel: 'Confirmar', resolve: null }));

/** Pergunta de sim/não. Ex.: `if (await confirmDialog('Excluir?')) ...` */
export function confirmDialog(text: string, opts: { danger?: boolean; okLabel?: string } = {}): Promise<boolean> {
  useAsk.getState().resolve?.(false);
  const verb = text.match(/^(Excluir|Apagar|Remover|Cancelar|Desconectar|Limpar)\b/i)?.[1];
  const danger = opts.danger ?? !!verb;
  return new Promise((resolve) => useAsk.setState({ text, danger, okLabel: opts.okLabel ?? (verb ? `Sim, ${verb.toLowerCase()}` : 'Confirmar'), resolve }));
}

export function ConfirmHost() {
  const { text, danger, okLabel, resolve } = useAsk();
  const done = (v: boolean) => { resolve?.(v); useAsk.setState({ resolve: null }); };
  return (
    <Modal open={!!resolve} onClose={() => done(false)} title="Confirmar"
      footer={<><button className="btn ghost" onClick={() => done(false)}>Voltar</button><button className={cls('btn', danger ? 'danger solid' : 'primary')} autoFocus onClick={() => done(true)}>{okLabel}</button></>}>
      <p className="text2">{text}</p>
    </Modal>
  );
}

export function useConfirm() {
  return confirmDialog;
}

/** lista comprida aparece aos poucos: milhares de linhas de uma vez travam o celular */
export function Aos<T>({ itens, de = 40, children }: { itens: T[]; de?: number; children: (x: T, i: number) => ReactNode }) {
  const [n, setN] = useState(de), falta = itens.length - n;
  return <>{itens.slice(0, n).map(children)}{falta > 0 && <button type="button" className="btn ghost aos-mais" onClick={() => setN(n + de * 2)}>Mostrar mais ({falta})</button>}</>;
}
