import { CalendarCheck, Camera, Coins, Eye, MessageCircle, Receipt, Scale, Search, type LucideIcon } from 'lucide-react';
import { AGENTS, type AgentId } from '../agents/registry';

export const AGENT_ICONS: Record<AgentId, LucideIcon> = {
  hamilton: Receipt,
  joe: MessageCircle,
  mac: Camera,
  finn: Coins,
  op: CalendarCheck,
  harvey: Scale,
  sherlock: Search,
  espiao: Eye,
};

/** Avatar do agente. Quando a arte do personagem existir (registry.image), ela substitui o monograma. */
export function AgentAvatar({ id, size = 44, light }: { id: AgentId; size?: number; light?: boolean }) {
  const a = AGENTS[id];
  const Icon = AGENT_ICONS[id];
  if (a.image) {
    // retrato do personagem, com o anel na cor do agente
    return (
      <span className="avatar foto" style={{ width: size, height: size, background: a.color, boxShadow: light ? '0 0 0 2px rgba(255,255,255,0.85)' : `0 0 0 2px #fff, 0 0 0 ${size >= 40 ? 4 : 3}px ${a.color}, 0 6px 14px color-mix(in srgb, ${a.color} 30%, transparent)` }}>
        <img src={a.image} alt={a.name} loading="lazy" />
      </span>
    );
  }
  return (
    <span
      className="avatar"
      style={{
        width: size, height: size,
        background: light ? 'rgba(255,255,255,0.18)' : `linear-gradient(145deg, color-mix(in srgb, ${a.color} 70%, #fff), ${a.color} 60%, color-mix(in srgb, ${a.color} 75%, #000))`,
        boxShadow: light ? 'inset 0 0 0 1px rgba(255,255,255,0.35)' : `0 6px 14px color-mix(in srgb, ${a.color} 30%, transparent)`,
      }}
      aria-label={a.name}
    >
      <Icon size={size * 0.46} strokeWidth={2.2} />
      <span className="ring" />
    </span>
  );
}
