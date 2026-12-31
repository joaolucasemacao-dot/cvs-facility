// Google Maps no app: busca pelo servidor. Nada do que o Google devolve fica guardado no aparelho.
import type { BuscaMapa } from '../lib/mapa';
import { mensagemPadraoMapa } from '../lib/mapa';
import { ideiaPadrao, quemDe } from '../lib/prospeccao';
import { aiReady, obj, str, structured } from '../lib/ai';
import { semNumeroInventado } from '../lib/espiao';
import { getApp } from '../store/store';
import { cApi, connectorConf } from './connector';

const demo = () => { const c = connectorConf(); return !c || /\.invalid$/.test(c.url); };
const quem = () => { const a = getApp(); return quemDe(a.company, a.atendimento?.ficha, 'nossa empresa'); };
export const mensagemPronta = () => mensagemPadraoMapa(quem());
export const publicos = () => ideiaPadrao(quem(), getApp().company.sobre ?? '').alvos.map((a) => a.nome).slice(0, 5);
export const minhaCidade = () => { const c = getApp().company; return c.city ? `${c.city}${c.uf ? `, ${c.uf}` : ''}` : ''; };

export async function buscarNoMapa(q: string, cidade: string, proxima?: string): Promise<BuscaMapa> {
  if (demo()) {
    await new Promise((ok) => setTimeout(ok, 1800));
    const l = (n: number, nome: string, tel: string, zap: boolean, nota: number, av: number) => ({ id: `ex${n}`, nome, endereco: `Rua Exemplo, ${n}00`, telefone: tel, zap, site: '', nota, avaliacoes: av, mapa: '', tipo: q });
    return { quem: q, cidade, fonte: 'google', lugares: [l(1, 'Empresa Exemplo A', '(00) 90000-0001', true, 4.8, 212), l(2, 'Empresa Exemplo B', '(00) 90000-0002', true, 4.5, 87), l(3, 'Empresa Exemplo C', '(00) 3000-0003', false, 4.2, 40)] };
  }
  return cApi<BuscaMapa>('/api/mapa/buscar', { method: 'POST', body: JSON.stringify({ quem: q, cidade, proxima }) });
}
export const marcarChamado = async (id: string, desfazer = false) => { if (!demo()) await cApi('/api/mapa/chamado', { method: 'POST', body: JSON.stringify({ id, desfazer }) }); };
export const verMapa = async () => (demo() ? { ligado: true, chamados: 0, exemplo: true } : { ...(await cApi<{ ligado: boolean; chamados: number }>('/api/mapa')), exemplo: false });

export async function melhorarMensagem(atual: string, publico: string): Promise<string> {
  if (!aiReady()) throw new Error('A inteligência ainda não foi ligada.');
  const a = getApp(), q = quem(), sabe = [a.company.sobre, ...Object.values(a.atendimento?.ficha ?? {}), atual].filter(Boolean).join('\n');
  const r = await structured<{ mensagem: string }>({ agent: 'joe', effort: 'low', schema: obj({ mensagem: str('A mensagem pronta, com {empresa} no lugar do nome de quem recebe') }), master: 'Você escreve a primeira mensagem de WhatsApp de uma empresa para outra que ainda não a conhece. No máximo 3 frases curtas: quem é, uma ajuda concreta para aquele tipo de empresa, e uma pergunta fácil de responder. Educada e honesta, sem emoji, sem exagero, sem preço, sem prometer resultado e sem fingir que já se conhecem. Use {empresa} uma vez no lugar do nome de quem recebe.', content: `Empresa que envia: ${q.empresa}${q.cidade ? `, de ${q.cidade}` : ''}. Oferece: ${q.oferta || 'não informado'}.${q.diferencial ? ` Diferencial: ${q.diferencial}.` : ''}\nQuem vai receber: ${publico || 'empresas locais'}.\nMensagem atual: ${atual}` });
  const t = semNumeroInventado(r.mensagem ?? '', sabe);
  if (t.length < 20) throw new Error('Não ficou bom desta vez. Tente de novo.');
  return t.slice(0, 600);
}
