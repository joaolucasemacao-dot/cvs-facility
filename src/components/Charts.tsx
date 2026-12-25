import { useState } from 'react';
import { money, moneyShort } from '../lib/util';

export interface BarDatum { label: string; a: number; b: number; projected?: boolean }

/** Barras agrupadas (receitas x despesas) com eixo único, hover e projeção hachurada. */
export function CashflowChart({ data, aLabel = 'Receitas', bLabel = 'Despesas' }: { data: BarDatum[]; aLabel?: string; bLabel?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const cel = typeof matchMedia === 'function' && matchMedia('(max-width:640px)').matches; // no celular desenha menor, para a letra não encolher
  const W = cel ? 340 : 640, H = cel ? 210 : 240, padL = cel ? 48 : 52, padB = 28, padT = 12;
  const max = Math.max(1, ...data.flatMap((d) => [d.a, d.b])) * 1.1;
  const step = (W - padL) / data.length;
  const bw = Math.min(18, step / 3.2);
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const bar = (x: number, v: number, color: string, proj?: boolean) => {
    const top = y(v), h = Math.max(0, H - padB - top), r = Math.min(4, h);
    return (
      <path
        d={`M${x},${H - padB} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${H - padB} Z`}
        fill={proj ? `url(#hatch-${color.slice(1)})` : color}
        stroke={proj ? color : 'none'}
        strokeWidth={proj ? 1.5 : 0}
      />
    );
  };
  return (
    <div style={{ position: 'relative' }}>
      <div className="legend" style={{ marginBottom: 8 }}>
        <span><i style={{ background: 'var(--income)' }} />{aLabel}</span>
        <span><i style={{ background: 'var(--expense)' }} />{bLabel}</span>
        <span><i style={{ background: 'repeating-linear-gradient(45deg,#9aa3af 0 2px,transparent 2px 5px)', border: '1px solid #9aa3af' }} />Projeção</span>
      </div>
      {data.every((d) => !d.a && !d.b) && <p className="small muted" style={{ margin: '6px 0 0' }}>Assim que houver receitas ou despesas, o gráfico aparece aqui.</p>}
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Fluxo de caixa mensal" style={data.every((d) => !d.a && !d.b) ? { display: 'none' } : undefined}>
        <defs>
          {['#b7860b', '#4f6bd8'].map((c) => (
            <pattern key={c} id={`hatch-${c.slice(1)}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="#fff" /><line x1="0" y1="0" x2="0" y2="6" stroke={c} strokeWidth="2.5" />
            </pattern>
          ))}
        </defs>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={padL} x2={W} y1={y(t)} y2={y(t)} stroke="#eceef2" />
            <text x={padL - 8} y={y(t) + 4} textAnchor="end" fontSize="10.5" fill="#8a93a1">{moneyShort(t).replace(/R\$\s/, '').replace(',00', '')}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = padL + step * i + step / 2;
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(i)} style={{ cursor: 'pointer' }}>
              <rect x={padL + step * i} y={padT} width={step} height={H - padT - padB} fill={hover === i ? '#f5f6f8' : 'transparent'} />
              {bar(cx - bw - 1, d.a, '#b7860b', d.projected)}
              {bar(cx + 1, d.b, '#4f6bd8', d.projected)}
              <text x={cx} y={H - 9} textAnchor="middle" fontSize="11" fill={d.projected ? '#8a93a1' : '#4b5563'} fontWeight={600}>{d.label}{d.projected ? '*' : ''}</text>
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div className="tooltip-chart" style={{ left: `${((padL + (W - padL) / data.length * (hover + 0.5)) / W) * 100}%`, top: 40 }}>
          <b>{data[hover].label}{data[hover].projected ? ' (projeção)' : ''}</b><br />
          {aLabel}: {money(data[hover].a)}<br />
          {bLabel}: {money(data[hover].b)}<br />
          Resultado: {money(data[hover].a - data[hover].b)}
        </div>
      )}
    </div>
  );
}

/** Barras horizontais (uma série) — ex.: despesas por categoria. */
export function HBars({ data, color = 'var(--expense)' }: { data: { label: string; value: number }[]; color?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((a, d) => a + d.value, 0) || 1;
  return (
    <div className="col" style={{ gap: 12 }}>
      {data.map((d) => (
        <div key={d.label} title={`${d.label}: ${money(d.value)}`}>
          <div className="row between small"><span className="text2">{d.label}</span><b className="num">{money(d.value)} <span className="muted xsmall">{Math.round((d.value / total) * 100)}%</span></b></div>
          <div style={{ height: 8, background: 'var(--surface-2)', borderRadius: 99, marginTop: 6 }}>
            <div style={{ width: `${(d.value / max) * 100}%`, height: '100%', background: color, borderRadius: 99 }} />
          </div>
        </div>
      ))}
    </div>
  );
}
