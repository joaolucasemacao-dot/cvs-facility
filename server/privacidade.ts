// Páginas públicas que a Meta pede para aprovar o app (WhatsApp/Instagram): política de privacidade,
// termos de uso e instruções de exclusão de dados. Cada cliente tem as suas, com o nome da empresa dele
// (/c/<id>/privacidade), e o servidor principal tem as da revenda (/privacidade).
import type { Deps } from './app.ts';
import { send, type Router } from './http.ts';
import { readState } from './state.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function empresa(deps: Deps) {
  const c = ((readState(deps.db).data ?? {}).company ?? {}) as { tradeName?: string; name?: string; email?: string; phone?: string; cnpj?: string; city?: string; uf?: string };
  const nome = c.tradeName || c.name || deps.config.cliente?.nome || 'a empresa';
  const contato = [c.email, c.phone].filter(Boolean).join(' · ') || 'pelo próprio WhatsApp ou Instagram da empresa';
  return { nome, contato, cnpj: c.cnpj ?? '', local: [c.city, c.uf].filter(Boolean).join('/') };
}

function pagina(titulo: string, e: ReturnType<typeof empresa>, corpo: string) {
  const hoje = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titulo)} · ${esc(e.nome)}</title>
<style>body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:760px;margin:0 auto;padding:32px 20px 64px;color:#1b2420;line-height:1.65;background:#fbfbf8}h1{font-size:28px;margin:0 0 4px}h2{font-size:19px;margin:28px 0 6px}p,li{font-size:16px}small{color:#6b7570}a{color:#1f7a4a}nav a{margin-right:14px}</style></head><body>
<nav><a href="privacidade">Privacidade</a><a href="termos">Termos de uso</a><a href="exclusao-de-dados">Exclusão de dados</a></nav>
<h1>${esc(titulo)}</h1><small>${esc(e.nome)}${e.cnpj ? ` · CNPJ ${esc(e.cnpj)}` : ''}${e.local ? ` · ${esc(e.local)}` : ''} · atualizada em ${hoje}</small>
${corpo}
<p style="margin-top:40px"><small>Atendimento operado com a plataforma CVS Facility.</small></p></body></html>`;
}

export function registerPrivacidade(router: Router, deps: Deps) {
  const html = (res: Parameters<typeof send>[0], s: string) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' }); res.end(s); };

  router.add('GET', '/privacidade', ({ res }) => {
    const e = empresa(deps);
    html(res, pagina('Política de privacidade', e, `
<p>Esta política explica como <b>${esc(e.nome)}</b> trata os dados pessoais de quem fala com a empresa pelo WhatsApp, pelo Instagram (Direct e comentários) e pelo aplicativo, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018).</p>
<h2>Quem é o responsável</h2><p><b>${esc(e.nome)}</b> é a controladora dos dados. A plataforma CVS Facility trata os dados em nome dela, somente para as finalidades abaixo.</p>
<h2>Quais dados</h2><ul><li>Nome e número de WhatsApp, ou nome de usuário do Instagram.</li><li>As mensagens, fotos e comentários que você envia.</li><li>Dados de agendamento ou pedido que você informar (data, horário, serviço ou produto).</li></ul>
<h2>Para que usamos</h2><ul><li>Responder suas mensagens e comentários, inclusive com a ajuda de um <b>assistente virtual com inteligência artificial</b>.</li><li>Agendar horários, enviar fotos de produtos e dar andamento ao seu pedido.</li><li>Avisar a equipe da empresa quando for preciso um atendimento humano.</li></ul>
<p>Base legal: execução de contrato e procedimentos preliminares a pedido do titular, e legítimo interesse no atendimento (art. 7º, V e IX).</p>
<h2>Com quem compartilhamos</h2><ul><li><b>Meta</b> (WhatsApp e Instagram), por onde as mensagens passam.</li><li><b>Anthropic</b> (Claude), que gera as respostas do assistente. Pela política comercial da Anthropic, os dados enviados pela API não são usados para treinar modelos.</li><li><b>Mercado Pago</b>, só se você pagar por um link dele: recebe o valor e a descrição da cobrança.</li><li>Servidor de hospedagem da plataforma, onde as conversas ficam guardadas com acesso protegido.</li></ul>
<p>Alguns desses serviços ficam fora do Brasil (transferência internacional, art. 33). Não vendemos dados e não usamos para publicidade de terceiros.</p>
<h2>Por quanto tempo</h2><p>Pelo tempo necessário para o atendimento e as obrigações legais da empresa. Você pode pedir a exclusão a qualquer momento.</p>
<h2>Seus direitos</h2><p>Você pode pedir acesso, correção, exclusão, portabilidade e informações sobre o uso dos seus dados (art. 18). Veja <a href="exclusao-de-dados">como pedir a exclusão</a>.</p>
<h2>Contato</h2><p>${esc(e.contato)}</p><p>Autoridade Nacional de Proteção de Dados: <a href="https://www.gov.br/anpd">gov.br/anpd</a>.</p>`));
  }, { auth: false });

  router.add('GET', '/termos', ({ res }) => {
    const e = empresa(deps);
    html(res, pagina('Termos de uso do atendimento', e, `
<p>Ao falar com <b>${esc(e.nome)}</b> pelo WhatsApp ou pelo Instagram, você concorda com estes termos.</p>
<h2>Assistente virtual</h2><p>O atendimento pode ser feito por um assistente virtual com inteligência artificial, 24 horas por dia. Ele responde dúvidas, envia fotos de produtos e marca horários. Pedidos de desconto, reclamações e casos especiais são passados para uma pessoa da equipe.</p>
<h2>Informações</h2><p>Preços, prazos e condições valem como informados pela empresa. Se houver qualquer divergência, prevalece a confirmação feita pela equipe de ${esc(e.nome)}.</p>
<h2>Uso adequado</h2><p>Não envie dados sensíveis desnecessários (como senhas ou dados de cartão) pelas mensagens.</p>
<h2>Privacidade</h2><p>O tratamento dos seus dados segue a <a href="privacidade">política de privacidade</a>.</p>
<h2>Contato</h2><p>${esc(e.contato)}</p>`));
  }, { auth: false });

  router.add('GET', '/exclusao-de-dados', ({ res }) => {
    const e = empresa(deps);
    html(res, pagina('Como pedir a exclusão dos seus dados', e, `
<p>Você pode pedir a exclusão das suas conversas e dados de contato a qualquer momento.</p>
<h2>Como pedir</h2><ol><li>Mande uma mensagem para ${esc(e.nome)} pelo mesmo WhatsApp ou Instagram dizendo: <b>"Quero excluir meus dados"</b>.</li><li>Ou use o contato: ${esc(e.contato)}.</li></ol>
<h2>O que acontece</h2><p>A equipe confirma o pedido e apaga a conversa e os dados de contato em até 15 dias. Dados que a lei obriga a guardar (por exemplo, de notas fiscais) são mantidos pelo prazo legal e depois apagados.</p>
<p>Para apagar também o histórico na Meta, use as opções do próprio WhatsApp ou Instagram.</p>`));
  }, { auth: false });
}
