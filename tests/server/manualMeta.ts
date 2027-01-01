// Confere o que sai para o WhatsApp e o Instagram contra os limites do manual da Meta.
type J = Record<string, unknown>;
const soDigitos = (v: unknown) => /^\d{8,15}$/.test(String(v ?? ''));
export function conferirMeta(url: string, p: J): string[] {
  const e: string[] = [];
  if (!/graph\.(facebook\.com|instagram\.com|test)\//.test(url)) e.push(`endereço estranho: ${url.slice(0, 60)}`);
  if (p.messaging_product === 'whatsapp') {
    if (p.status === 'read') { if (!p.message_id) e.push('marcar como lida sem message_id'); return e; }
    if (!(p.recipient && !p.to) && !soDigitos(p.to)) e.push(`telefone malformado: ${p.to}`);
    if (p.type === 'text') { const b = (p.text as J)?.body; if (typeof b !== 'string' || !b.trim()) e.push('texto vazio'); else if (b.length > 4096) e.push('texto passa de 4096'); }
    else if (p.type === 'image') { const i = p.image as J; if (!i?.id === !i?.link) e.push('imagem precisa de id OU link'); if (String(i?.caption ?? '').length > 1024) e.push('legenda passa de 1024'); }
    else if (p.type === 'template') {
      const t = p.template as J; if (!/^[a-z0-9_]{1,512}$/.test(String(t?.name)) || !(t?.language as J)?.code) e.push('modelo malformado');
      for (const c of (t?.components ?? []) as J[]) for (const x of (c.parameters ?? []) as J[]) if (x.type === 'text' && (!String(x.text ?? '').trim() || /[\n\t]| {5,}/.test(String(x.text)))) e.push('campo de modelo vazio ou com quebra de linha');
    } else e.push(`tipo desconhecido: ${p.type}`);
  } else if (p.recipient) {
    const t = ((p.message ?? {}) as J).text; if (typeof t === 'string' && (!t.trim() || Buffer.byteLength(t) > 1000)) e.push('texto do Instagram vazio ou acima de 1000 bytes');
  }
  return e;
}
