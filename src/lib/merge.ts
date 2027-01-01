// Mesclagem de três vias para a sincronização entre aparelhos (pura e testada).
// base = última versão que os dois lados tinham em comum; local = este aparelho; remote = servidor.
// Regras: o que só um lado mudou, vale a mudança; o que um lado apagou e o outro não mexeu, fica apagado;
// listas com "id" são mescladas item a item; conversas juntam as mensagens dos dois lados.

type Json = unknown;
type Rec = Record<string, Json>;
type Item = Rec & { id: string };

const same = (a: Json, b: Json) => JSON.stringify(a) === JSON.stringify(b);
const isRec = (v: Json): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const isIdList = (v: Json): v is Item[] => Array.isArray(v) && v.length > 0 && v.every((x) => isRec(x) && typeof x.id === 'string');

/** Mesmo item editado nos dois lados. */
function resolveItem(key: string, l: Item, r: Item, b: Item | undefined): Item {
  // conversas: junta as mensagens (nenhuma mensagem de cliente pode sumir)
  if (Array.isArray(l.messages) && Array.isArray(r.messages)) {
    const byId = new Map<string, Rec>();
    // com base em comum, o que o servidor guardou no arquivo (e ninguém mexeu) não volta; sem base, junta tudo
    const juntas = b && Array.isArray(b.messages) ? mergeList('messages', l.messages, r.messages, b.messages) as Rec[] : [...(r.messages as Rec[]), ...(l.messages as Rec[])];
    for (const m of juntas) if (isRec(m) && typeof m.id === 'string') byId.set(m.id, m);
    const messages = [...byId.values()].sort((x, y) => String(x.at ?? '').localeCompare(String(y.at ?? '')));
    const merged = b ? (mergeValue(key, l, r, b) as Item) : { ...r, ...l };
    const newer = String(l.updatedAt ?? '') >= String(r.updatedAt ?? '') ? l : r;
    return { ...merged, messages, updatedAt: newer.updatedAt ?? merged.updatedAt };
  }
  if (b) return mergeValue(key, l, r, b) as Item; // campo a campo
  // sem base: o mais recente (updatedAt/decidedAt) vence; empate fica com este aparelho
  const t = (x: Item) => String(x.updatedAt ?? x.decidedAt ?? '');
  return t(r) > t(l) ? r : l;
}

function mergeList(key: string, local: Json[], remote: Json[], base: Json[]): Json[] {
  const map = (arr: Json[]) => new Map((arr.filter((x) => isRec(x) && typeof x.id === 'string') as Item[]).map((x) => [x.id, x]));
  const L = map(local);
  const R = map(remote);
  const B = map(base);
  const out: Item[] = [];
  const seen = new Set<string>();
  const decide = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const l = L.get(id), r = R.get(id), b = B.get(id);
    if (l && r) out.push(same(l, r) ? l : b && same(l, b) ? r : b && same(r, b) ? l : resolveItem(key, l, r, b));
    else if (l && !r) { if (!b || !same(l, b)) out.push(l); } // novo aqui, ou apagado lá mas editado aqui
    else if (r && !l) { if (!b || !same(r, b)) out.push(r); } // novo lá, ou apagado aqui mas editado lá
  };
  for (const x of local) if (isRec(x) && typeof x.id === 'string') decide(x.id);
  for (const x of remote) if (isRec(x) && typeof x.id === 'string') decide(x.id);
  return out;
}

export function mergeValue(key: string, local: Json, remote: Json, base: Json): Json {
  if (same(local, remote)) return local;
  if (base !== undefined && same(local, base)) return remote; // só o servidor mudou
  if (base !== undefined && same(remote, base)) return local; // só este aparelho mudou
  if ((isIdList(local) || isIdList(remote) || isIdList(base)) && Array.isArray(local) && Array.isArray(remote)) {
    return mergeList(key, local, remote, Array.isArray(base) ? base : []);
  }
  if (isRec(local) && isRec(remote)) {
    const b = isRec(base) ? base : {};
    const out: Rec = {};
    for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      if (!(k in local) && k in b && same(remote[k], b[k])) continue; // apagado aqui
      if (!(k in remote) && k in b && same(local[k], b[k])) continue; // apagado lá
      const v = mergeValue(k, local[k], remote[k], b[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return local === undefined ? remote : local; // conflito em valor simples: vale este aparelho
}

/** Ordenações que o app espera depois de mesclar. */
const SORTS: Record<string, (a: Rec, b: Rec) => number> = {
  events: (a, b) => String(a.start).localeCompare(String(b.start)),
  conversations: (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)),
  activity: (a, b) => String(b.at).localeCompare(String(a.at)),
};

export function mergeDocs(local: Rec, remote: Rec, base: Rec | null): Rec {
  const out = mergeValue('', local, remote, base ?? {}) as Rec;
  for (const [k, sort] of Object.entries(SORTS)) if (Array.isArray(out[k])) out[k] = [...(out[k] as Rec[])].sort(sort);
  return out;
}
