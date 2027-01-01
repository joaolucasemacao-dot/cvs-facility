// Confere um pedido de mensagem contra as regras do manual oficial do Claude (modelos 5.5): o que aqui reclama, lá daria erro 400.
type J = Record<string, unknown>;
const esquema = (s: unknown, onde: string, e: string[]): void => {
  if (Array.isArray(s)) return s.forEach((x, i) => esquema(x, `${onde}[${i}]`, e));
  if (!s || typeof s !== 'object') return;
  const o = s as J;
  for (const k of ['minimum', 'maximum', 'multipleOf', 'minLength', 'maxLength', 'maxItems', 'uniqueItems', 'pattern', 'oneOf']) if (k in o && typeof o[k] !== 'object') e.push(`${onde}: "${k}" não é aceito em resposta com formato`);
  if (o.type === 'object') {
    if (o.additionalProperties !== false) e.push(`${onde}: falta additionalProperties: false`);
    for (const r of (o.required ?? []) as string[]) if (!(r in ((o.properties ?? {}) as J))) e.push(`${onde}: "${r}" é obrigatório e não existe`);
  }
  for (const [k, v] of Object.entries((o.properties ?? {}) as J)) esquema(v, `${onde}.${k}`, e);
  esquema(o.items, `${onde}[]`, e); esquema(o.anyOf, `${onde}|`, e);
};
export function conferirPedido(p: J): string[] {
  const e: string[] = [], m = (p.messages ?? []) as { role: string; content: unknown }[], haiku = /haiku/.test(String(p.model));
  if (!/^claude-(haiku|sonnet|opus)-5-5$/.test(String(p.model))) e.push(`modelo desconhecido: ${p.model}`);
  if (!(Number(p.max_tokens) >= 1)) e.push('falta max_tokens');
  for (const k of ['temperature', 'top_p', 'top_k']) if (k in p) e.push(`${k} não é aceito`);
  if ((p.thinking as J | undefined)?.type === 'enabled') e.push('thinking com orçamento não é aceito');
  if (haiku && 'fallbacks' in p) e.push('o Haiku não aceita fallbacks');
  if (!m.length) e.push('sem mensagens');
  if (m[0] && m[0].role !== 'user') e.push('a primeira mensagem tem de ser do usuário');
  if (m.at(-1)?.role === 'assistant') e.push('a última mensagem não pode ser do agente');
  let marcas = JSON.stringify(p).split('"cache_control"').length - 1; if (marcas > 4) e.push(`${marcas} marcas de cache (máximo 4)`); marcas = 0;
  m.forEach((x, i) => {
    const b = (typeof x.content === 'string' ? [{ type: 'text', text: x.content }] : x.content) as J[];
    if (!Array.isArray(b) || !b.length) { e.push(`mensagem ${i} vazia`); return; }
    for (const c of b) if (c.type === 'text' && !String(c.text ?? '').trim()) e.push(`mensagem ${i}: texto em branco`);
    const usos = b.filter((c) => c.type === 'tool_use').map((c) => c.id), seguinte = m[i + 1]?.content;
    if (usos.length) { const r = (Array.isArray(seguinte) ? seguinte as J[] : []).filter((c) => c.type === 'tool_result').map((c) => c.tool_use_id); for (const u of usos) if (!r.includes(u)) e.push(`mensagem ${i}: ferramenta sem resultado`); }
    for (const c of b.filter((c) => c.type === 'tool_result')) { const antes = m[i - 1]?.content; if (!Array.isArray(antes) || !(antes as J[]).some((a) => a.id === c.tool_use_id)) e.push(`mensagem ${i}: resultado sem ferramenta`); }
    if (b.some((c) => c.type === 'tool_result') && b.findIndex((c) => c.type !== 'tool_result') >= 0 && b.findIndex((c) => c.type !== 'tool_result') < b.findLastIndex((c) => c.type === 'tool_result')) e.push(`mensagem ${i}: resultado de ferramenta tem de vir antes do texto`);
  });
  for (const s of (Array.isArray(p.system) ? p.system : []) as J[]) if (!String(s.text ?? '').trim()) e.push('instrução em branco');
  const nomes = ((p.tools ?? []) as J[]).map((t) => String(t.name));
  if (new Set(nomes).size !== nomes.length) e.push('ferramenta repetida');
  for (const t of (p.tools ?? []) as J[]) if (!/^[a-zA-Z0-9_-]{1,128}$/.test(String(t.name)) || (!t.type && (t.input_schema as J | undefined)?.type !== 'object')) e.push(`ferramenta ${t.name} malformada`);
  const f = (p.output_config as J | undefined)?.format as J | undefined;
  if (f) esquema(f.schema, 'formato', e);
  return e;
}
