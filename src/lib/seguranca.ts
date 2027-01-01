// Cibersegurança: lê o que um site mostra e diz, em português simples, o que está errado e como arrumar.
// Puro: recebe o que o servidor baixou e devolve os achados. Nunca devolve o segredo encontrado, só um pedacinho.
export type Peso = 'alta' | 'media' | 'baixa' | 'ok';
export interface Item { id: string; peso: Peso; titulo: string; risco: string; arrumar: string; prova?: string }
/** uma parte da nota: quantos testes passaram */
export interface Area { id: AreaId; nome: string; certos: number; feitos: number }
export type AreaId = 'cadeado' | 'dados' | 'programas' | 'navegador' | 'email' | 'acessos';
export interface Relatorio { /** o site bloqueia robôs: só o que dá para ver de fora foi testado */ parcial?: boolean; areas?: Area[]; id: string; site: string; quando: string; nota: number; dono: boolean; plataforma: string; itens: Item[]; /** páginas olhadas */ olhadas: number }
export interface Baixado { url: string; status: number; cabecalhos: Record<string, string>; cookies: string[]; corpo: string }
export interface Coleta {
  /** endereço final da página, e ela */ pagina: Baixado;
  /** abrindo por http:// vai para https? */ httpVaiParaHttps: boolean | null; https: boolean;
  /** problema do cadeado */ cadeado?: { ok: boolean; motivo?: string; dias?: number };
  /** arquivos do próprio site que qualquer visitante baixa */ scripts: { url: string; corpo: string }[];
  /** a página não abriu para nós: o site tem um porteiro */ bloqueou?: boolean;
  robots: string; spf: boolean | null; dmarc: boolean | null;
  /** só com prova de que é o dono */ portas?: { caminho: string; achou: Porta | null }[];
}
export type Porta = 'segredo' | 'codigo' | 'copia' | 'pasta' | 'admin' | 'usuarios' | 'tecnico';

export const NIVEL = (n: number) => (n >= 90 ? { nome: 'Está bem protegido', cor: 'ok' } : n >= 65 ? { nome: 'Dá para melhorar', cor: 'media' } : { nome: 'Precisa de atenção', cor: 'alta' }) as { nome: string; cor: Peso };
export const PESO_NOME: Record<Peso, string> = { alta: 'Urgente', media: 'Importante', baixa: 'Detalhes que deixam melhor', ok: 'Certo' };
/** falha é o que alguém consegue usar contra o site. Detalhe (baixa) é reforço: quase todo site grande tem algum, e ele quase não mexe na nota. */
export const falhas = (r: Pick<Relatorio, 'itens'>) => r.itens.filter((i) => i.peso === 'alta' || i.peso === 'media');
const CUSTO: Record<Peso, number> = { alta: 34, media: 12, baixa: 1, ok: 0 };
export const notaDe = (itens: Item[]) => { const s = (p: Peso, max = 100) => Math.min(max, itens.filter((i) => i.peso === p).length * CUSTO[p]); return Math.max(5, 100 - s('alta') - s('media', 48) - s('baixa', 5)); };

/** "www.loja.com.br/promo" → "https://www.loja.com.br/promo"; vazio quando não é endereço */
export function lerEndereco(t: string): string {
  const x = t.trim().replace(/\s+/g, ''); if (!x) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(x) ? x : `https://${x}`);
    if (!/^[a-z0-9.-]+\.[a-z]{2,24}$/i.test(u.hostname) || u.username || u.port && !['80', '443'].includes(u.port)) return '';
    return `${u.protocol}//${u.hostname.toLowerCase()}${u.pathname}`;
  } catch { return ''; }
}

const PLATAFORMAS: [string, RegExp][] = [['WordPress', /wp-content|wp-includes|content=["']wordpress/i], ['Wix', /static\.wixstatic\.com|x-wix-/i], ['Shopify', /cdn\.shopify\.com/i], ['Nuvemshop', /nuvemshop|tiendanube|lojavirtualnuvem/i], ['Loja Integrada', /lojaintegrada|awsli\.com\.br/i], ['Tray', /tray\.com\.br|traycdn/i], ['Squarespace', /squarespace\.com/i], ['Webflow', /webflow/i], ['Hotmart', /hotmart/i]];
/** nas plataformas prontas quem cuida disto é a empresa delas: o dono do site não consegue mudar */
const CUIDAM = new Set(['Wix', 'Shopify', 'Nuvemshop', 'Loja Integrada', 'Tray', 'Squarespace', 'Webflow', 'Hotmart']);

const cpfVale = (c: string) => { const d = c.replace(/\D/g, ''); if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false; for (const n of [9, 10]) { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); if (((s * 10) % 11) % 10 !== Number(d[n])) return false; } return true; };
const escondido = (t: string) => `${t.slice(0, 6)}…${t.length > 14 ? t.slice(-2) : ''}`;
/** chaves que nunca podem estar em um arquivo que o visitante baixa */
const SEGREDOS: { nome: string; re: RegExp; vale?: (m: string) => boolean }[] = [
  { nome: 'chave de pagamento (Stripe)', re: /\b[sr]k_live_[A-Za-z0-9]{16,}/ }, { nome: 'chave da Amazon (AWS)', re: /\bAKIA[0-9A-Z]{16}\b/ }, { nome: 'chave de inteligência artificial', re: /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/ },
  { nome: 'chave do Mercado Pago', re: /\bAPP_USR-\d{10,}-\d{4,}-[a-f0-9]{20,}-\d+/ }, { nome: 'chave do Asaas', re: /\$aact_[A-Za-z0-9+/=_:]{20,}/ }, { nome: 'chave particular de servidor', re: /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/ },
  { nome: 'chave do GitHub', re: /\bgh[pousr]_[A-Za-z0-9]{36}\b/ }, { nome: 'senha do banco de dados', re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^\s"'<>:@/]+:[^\s"'<>@]{3,}@[^\s"'<>]+/ },
  { nome: 'chave mestra do banco de dados (Supabase)', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/, vale: (m) => { try { return /"role"\s*:\s*"service_role"/.test(atob(m.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return false; } } },
];
const menor = (v: string, min: string) => { const a = v.split('.').map(Number), b = min.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) < (b[i] || 0); } return false; };

const AREAS: Record<AreaId, [string, string[]]> = {
  cadeado: ['Cadeado e conexão', ['https', 'http', 'hsts', 'misto']], dados: ['Dados dos clientes', ['segredo', 'cpf', 'emails', 'form', 'cors']], acessos: ['Portas de entrada', ['entrada', 'robots', 'porta']],
  programas: ['Programas em dia', ['jquery', 'wordpress', 'php', 'versao']], navegador: ['Proteção do visitante', ['moldura', 'csp', 'tipo', 'cookie', 'lgpd']], email: ['E-mail falso', ['spf', 'dmarc']],
};
/** quantos testes de cada parte passaram */
function contar(c: Coleta, itens: Item[], cuidam: boolean): Area[] {
  const ruim = (k: string) => itens.some((i) => i.peso !== 'ok' && (i.id === k || i.id.startsWith(`${k}-`))), fora: string[] = c.bloqueou ? ['misto', 'segredo', 'cpf', 'emails', 'form', 'cors', 'entrada', 'robots', 'jquery', 'wordpress', 'php', 'versao', 'moldura', 'csp', 'tipo', 'cookie', 'lgpd'] : cuidam ? ['hsts', 'moldura', 'csp', 'tipo'] : [];
  return (Object.keys(AREAS) as AreaId[]).map((id) => {
    const [nome, testes] = AREAS[id];
    if (id === 'email') { const l = [c.spf, c.dmarc].filter((x) => x !== null); return { id, nome, feitos: l.length, certos: l.filter(Boolean).length }; }
    const l = testes.filter((t) => !fora.includes(t) && t !== 'porta'), portas = id === 'acessos' ? c.portas ?? [] : [];
    return { id, nome, feitos: l.length + portas.length, certos: l.filter((t) => !ruim(t)).length + portas.filter((x) => !x.achou).length };
  }).filter((a) => a.feitos > 0);
}

export function analisar(c: Coleta): { itens: Item[]; plataforma: string; areas: Area[] } {
  const p = c.pagina, h = p.cabecalhos, html = p.corpo, itens: Item[] = [], host = new URL(p.url).hostname;
  const plataforma = PLATAFORMAS.find(([, re]) => re.test(html) || re.test(Object.keys(h).join(' ')))?.[0] ?? '';
  const cuidam = CUIDAM.has(plataforma);
  const por = (id: string, peso: Peso, titulo: string, risco = '', arrumar = '', prova?: string) => itens.push({ id, peso, titulo, risco, arrumar, ...(prova ? { prova: prova.slice(0, 160) } : {}) });
  const texto = html.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^<>]+>/g, ' ');
  const temSenha = /<input[^<>]+type=["']?password/i.test(html), temForm = /<form\b/i.test(html) || temSenha;

  // ---- cadeado ----
  if (!c.https) por('https', 'alta', 'O site abre sem cadeado', 'Tudo o que o cliente digita, como senha e cartão, pode ser lido no caminho. O navegador também avisa "não seguro".', 'Instalar um certificado SSL (o Let\'s Encrypt é grátis) e abrir o site sempre em https.');
  else if (c.cadeado && !c.cadeado.ok) por('https', 'alta', 'O cadeado do site está com defeito', 'O navegador mostra uma tela vermelha de perigo e o cliente vai embora.', 'Emitir de novo o certificado SSL para este endereço e ligar a renovação automática.', c.cadeado.motivo);
  else if (c.cadeado?.dias !== undefined && c.cadeado.dias < 15) por('https', c.cadeado.dias < 5 ? 'alta' : 'media', `O cadeado vence em ${c.cadeado.dias} ${c.cadeado.dias === 1 ? 'dia' : 'dias'}`, 'Quando vencer, o navegador vai dizer que o site é perigoso.', 'Renovar o certificado SSL e ligar a renovação automática.');
  else por('https', 'ok', 'O cadeado está funcionando');
  if (c.https && c.httpVaiParaHttps === false) por('http', 'media', 'Dá para abrir o site sem o cadeado', 'Quem entra pelo endereço antigo (http) fica sem proteção.', 'Mandar todo endereço http para https (redirecionamento 301).');
  if (c.https && !h['strict-transport-security'] && !cuidam) por('hsts', 'baixa', 'O navegador não é obrigado a usar o cadeado', 'Em um Wi-Fi público, alguém pode tentar abrir a versão sem proteção.', 'Enviar o cabeçalho Strict-Transport-Security: max-age=31536000.');

  if (c.bloqueou) por('porteiro', 'ok', 'Tem um porteiro: bloqueia robôs na entrada');
  if (!c.bloqueou) {
  // ---- dados vazando ----
  const arquivos = [{ url: p.url, corpo: html }, ...c.scripts], achados = new Map<string, { m: string; url: string }>();
  for (const a of arquivos) for (const s of SEGREDOS) { const m = a.corpo.match(s.re)?.[0]; if (m && (s.vale?.(m) ?? true) && !/x{6}|example|exemplo|your[_-]/i.test(m) && !achados.has(s.nome)) achados.set(s.nome, { m, url: a.url }); }
  for (const [nome, a] of achados) por(`segredo-${nome}`, 'alta', `Uma ${nome} está à mostra`, 'Qualquer visitante consegue copiar essa chave e usar a conta em seu nome: gastar, ver ou apagar dados.', 'Trocar essa chave hoje e guardar a nova só no servidor, nunca no código da página.', `${escondido(a.m)} em ${new URL(a.url).pathname}`);
  const cpfs = [...new Set(texto.match(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g) ?? [])].filter(cpfVale);
  if (cpfs.length) por('cpf', cpfs.length > 1 ? 'alta' : 'media', cpfs.length > 1 ? `${cpfs.length} CPFs aparecem na página` : 'Um CPF aparece na página', 'CPF de cliente à mostra é vazamento de dados. A LGPD prevê multa e obriga a avisar as pessoas.', 'Tirar os CPFs da página e mostrar só para quem entrou com senha.', `${cpfs[0].slice(0, 3)}.***.***-**`);
  const pessoais = [...new Set((texto.match(/[a-z0-9._%+-]{2,40}@(?:gmail|hotmail|outlook|yahoo|icloud)\.com(?:\.br)?/gi) ?? []).map((e) => e.toLowerCase()))];
  if (pessoais.length >= 5) por('emails', 'media', `${pessoais.length} e-mails de pessoas aparecem na página`, 'Pode ser uma lista de clientes à mostra. Golpistas recolhem esses endereços.', 'Conferir se são de clientes e tirar da página pública.', `${pessoais[0].slice(0, 3)}***@${pessoais[0].split('@')[1]}`);
  if (!achados.size && !cpfs.length && pessoais.length < 5) por('dados', 'ok', 'Não vi dados de clientes nem senhas à mostra nesta página');
  const formRuim = html.match(/<form[^<>]+action=["']http:\/\/[^"']+/i);
  if (formRuim || (!c.https && temSenha)) por('form', 'alta', temSenha ? 'A senha é enviada sem proteção' : 'Um formulário envia os dados sem proteção', 'Quem estiver na mesma rede consegue ler o que o cliente escreveu.', 'Fazer o formulário enviar para um endereço https.', formRuim?.[0].match(/http:.*/)?.[0]);
  const semCadeado = c.https ? [...html.matchAll(/<(?:script|iframe|link|img)[^<>]+(?:src|href)=["'](http:\/\/[^"']+\.(?:js|css|png|jpe?g|webp|gif)[^"']*)/gi)].map((m) => m[1]) : [];
  if (semCadeado.length) por('misto', semCadeado.some((u) => /\.js/i.test(u)) ? 'media' : 'baixa', 'Partes da página vêm de endereço sem cadeado', 'Essas partes podem ser trocadas no caminho, e o navegador pode bloquear.', 'Trocar http:// por https:// nesses endereços.', semCadeado[0]);

  // ---- entrada do administrador ----
  const portasNaPagina = [...new Set([...html.matchAll(/href=["']([^"'#]*\/(?:admin|administrator|wp-admin|wp-login\.php|painel|dashboard|gerenciador|phpmyadmin)\b[^"']*)["']/gi)].map((m) => m[1]))].filter((l) => { try { return new URL(l, p.url).hostname.replace(/^www\./, '') === host.replace(/^www\./, ''); } catch { return false; } });
  if (portasNaPagina.length) por('entrada', 'baixa', 'A página mostra o caminho da área do administrador', 'Facilita para quem fica tentando senhas. O perigo cresce se a senha for fraca.', 'Tirar o link da página, usar senha forte e ligar a confirmação em duas etapas.', portasNaPagina[0]);
  const robo = [...c.robots.matchAll(/^\s*disallow:\s*(\/\S*(?:admin|backup|bkp|private|privado|config|database|sql|painel|interno)\S*)/gim)].map((m) => m[1]).filter((x) => !/wp-admin/i.test(x));
  if (robo.length) por('robots', 'baixa', 'O site conta para todo mundo onde ficam as áreas reservadas', 'O arquivo robots.txt é público. Listar a pasta secreta nele é o mesmo que apontar para ela.', 'Tirar esses caminhos do robots.txt e proteger as pastas com senha.', robo.slice(0, 3).join(', '));

  // ---- biscoitos, programas velhos, etiquetas de proteção ----
  const sessao = p.cookies.filter((k) => /^(?:[^=]*(?:sess|sid|auth|token|login|user)[^=]*)=/i.test(k)), frouxo = sessao.filter((k) => !/;\s*httponly/i.test(k) || (c.https && !/;\s*secure/i.test(k)));
  if (frouxo.length) por('cookie', 'media', 'A "chave de entrada" do visitante está mal guardada', 'Um código malicioso na página consegue copiar o acesso de quem está conectado.', 'Criar os cookies de sessão com HttpOnly, Secure e SameSite=Lax.', frouxo[0].split('=')[0]);
  const jq = (html.match(/jquery[/@.-]v?(\d+\.\d+\.\d+)(?:\/|\.min|\.js|["'])/i) ?? c.scripts.map((s) => s.corpo.slice(0, 300).match(/jQuery v(\d+\.\d+\.\d+)/)).find(Boolean))?.[1];
  if (jq && menor(jq, '3.5.0')) por('jquery', 'media', `Usa uma peça antiga com falha conhecida (jQuery ${jq})`, 'As falhas dessa versão são públicas: permitem colocar código estranho na página.', 'Atualizar o jQuery para a versão 3.7 ou mais nova e testar o site.');
  const wp = html.match(/content=["']WordPress (\d+\.\d+(?:\.\d+)?)/i)?.[1];
  if (wp) por('wordpress', menor(wp, '6.4.0') ? 'media' : 'baixa', menor(wp, '6.4.0') ? `O WordPress está desatualizado (${wp})` : 'O site mostra a versão do WordPress', 'Robôs procuram sites com versão conhecida para usar as falhas dela.', 'Atualizar o WordPress, o tema e os plugins, e esconder a versão.', `WordPress ${wp}`);
  const php = `${h['x-powered-by'] ?? ''} ${h.server ?? ''}`.match(/PHP\/(\d+\.\d+(?:\.\d+)?)/i)?.[1];
  if (php && menor(php, '8.1.0')) por('php', 'media', `O servidor usa um PHP sem atualização (${php})`, 'Essa versão não recebe mais correções de segurança.', 'Mudar no painel da hospedagem para o PHP 8.2 ou mais novo.', `PHP ${php}`);
  else if (/\d+\.\d+/.test(`${h['x-powered-by'] ?? ''}${h.server ?? ''}`)) por('versao', 'baixa', 'O servidor conta qual programa e versão usa', 'Ajuda quem procura falhas daquela versão.', 'Esconder a versão nos cabeçalhos Server e X-Powered-By.', h['x-powered-by'] || h.server);
  if (!cuidam) {
    const csp = h['content-security-policy'] ?? '';
    if (!h['x-frame-options'] && !/frame-ancestors/i.test(csp)) por('moldura', temSenha ? 'media' : 'baixa', 'Outro site pode colocar o seu dentro dele', 'Golpistas usam isso para fazer a pessoa clicar sem perceber.', 'Enviar o cabeçalho X-Frame-Options: SAMEORIGIN.');
    if (!csp) por('csp', 'baixa', 'Falta a lista do que pode rodar na página', 'Se alguém conseguir colocar um código estranho, nada bloqueia.', 'Criar uma Content-Security-Policy, começando no modo de teste (Report-Only).');
    if (!/nosniff/i.test(h['x-content-type-options'] ?? '')) por('tipo', 'baixa', 'Falta uma proteção simples contra arquivos disfarçados', 'Um arquivo enviado como imagem pode ser aberto como programa.', 'Enviar o cabeçalho X-Content-Type-Options: nosniff.');
  }
  if (h['access-control-allow-credentials'] === 'true' && /^(\*|null)$/.test(h['access-control-allow-origin'] ?? '')) por('cors', 'media', 'Outros sites podem pedir dados em nome do visitante', 'Uma página mal-intencionada consegue ler informações de quem está conectado.', 'Liberar no CORS só os endereços do próprio negócio.');

  }
  // ---- e-mail falso e LGPD ----
  if (c.dmarc === false || c.spf === false) por('email', c.spf === false && c.dmarc === false ? 'media' : 'baixa', c.spf === false && c.dmarc === false ? 'Dá para mandar e-mail fingindo ser a empresa' : 'A proteção contra e-mail falso está pela metade', 'Golpistas conseguem enviar boleto falso com o endereço da empresa.', `Criar no DNS ${[c.spf === false && 'o registro SPF', c.dmarc === false && 'o registro DMARC (comece com p=none)'].filter(Boolean).join(' e ')}.`);
  else if (c.spf && c.dmarc) por('email', 'ok', 'O e-mail da empresa tem proteção contra falsificação');
  if (temForm && !c.bloqueou && !/privacidade|privacy/i.test(html)) por('lgpd', 'baixa', 'Pede dados, mas não achei a política de privacidade', 'A LGPD manda explicar para que os dados são usados.', 'Criar a página de política de privacidade e colocar o link perto do formulário.');

  // ---- só para o dono: o que abre sem senha ----
  if (c.portas) {
    const T: Record<Porta, [Peso, string, string, string]> = {
      admin: ['alta', 'A área do administrador abre sem pedir senha', 'Qualquer pessoa que digitar esse endereço vira administrador do site.', 'Exigir login no servidor para tudo dessa área, e não só esconder o botão.'],
      segredo: ['alta', 'O arquivo de senhas do site está aberto', 'Ele guarda as senhas do banco de dados e das contas.', 'Bloquear o arquivo no servidor hoje e trocar todas as senhas que estavam nele.'],
      codigo: ['alta', 'O código inteiro do site pode ser baixado', 'Quem baixa descobre como o site funciona e as senhas guardadas nele.', 'Bloquear a pasta .git no servidor e trocar as senhas que estavam no código.'],
      copia: ['alta', 'Uma cópia do banco de dados está aberta', 'Todos os clientes podem ser baixados de uma vez.', 'Apagar a cópia do site, guardar fora dele e avisar o responsável pela LGPD.'],
      usuarios: ['media', 'A lista de usuários do site está aberta', 'Mostra quem tem acesso, e aí só falta adivinhar a senha.', 'Pedir login para ver essa lista.'],
      pasta: ['media', 'Uma pasta do site mostra todos os arquivos', 'Dá para ver e baixar tudo o que foi guardado nela.', 'Desligar a listagem de pastas (Options -Indexes no Apache; autoindex off no Nginx).'],
      tecnico: ['media', 'Uma página de teste técnico está aberta', 'Mostra os detalhes do servidor para quem procura falhas.', 'Apagar essa página.'],
    };
    const abertas = c.portas.filter((x) => x.achou);
    for (const tipo of Object.keys(T) as Porta[]) { const l = abertas.filter((x) => x.achou === tipo); if (l.length) por(`porta-${tipo}`, ...T[tipo], l.map((x) => x.caminho).join(', ')); }
    if (!abertas.length) por('portas', 'ok', `Testei ${c.portas.length} portas dos fundos e nenhuma abriu`);
  }
  const ordem: Record<Peso, number> = { alta: 0, media: 1, baixa: 2, ok: 3 };
  return { itens: itens.sort((a, b) => ordem[a.peso] - ordem[b.peso]), plataforma, areas: contar(c, itens, cuidam) };
}

/** os endereços testados, só no site de quem provou ser dono */
export const PORTAS: { caminho: string; tipo: Porta }[] = [
  { caminho: '/admin', tipo: 'admin' }, { caminho: '/administrator', tipo: 'admin' }, { caminho: '/painel', tipo: 'admin' }, { caminho: '/dashboard', tipo: 'admin' },
  { caminho: '/.env', tipo: 'segredo' }, { caminho: '/wp-config.php.bak', tipo: 'segredo' }, { caminho: '/.git/HEAD', tipo: 'codigo' },
  { caminho: '/backup.sql', tipo: 'copia' }, { caminho: '/dump.sql', tipo: 'copia' }, { caminho: '/database.sql', tipo: 'copia' }, { caminho: '/backup.zip', tipo: 'copia' },
  { caminho: '/wp-json/wp/v2/users', tipo: 'usuarios' }, { caminho: '/api/users', tipo: 'usuarios' }, { caminho: '/uploads/', tipo: 'pasta' }, { caminho: '/backup/', tipo: 'pasta' }, { caminho: '/phpinfo.php', tipo: 'tecnico' }, { caminho: '/server-status', tipo: 'tecnico' },
];
/** a resposta é mesmo o que procuramos? (muitos sites devolvem a página inicial para qualquer endereço) */
export function abriu(tipo: Porta, r: Pick<Baixado, 'status' | 'corpo' | 'cabecalhos'>, iscas: string[]): boolean {
  if (r.status !== 200) return false;
  const t = r.corpo.slice(0, 20_000), html = /<(!doctype|html|head|body)\b/i.test(t.slice(0, 600)), limpo = (x: string) => x.replace(/<[^<>]+>/g, ' ').replace(/[\d\s]+/g, ' ').trim().slice(0, 1500);
  if (iscas.some((i) => i && limpo(i) === limpo(t))) return false;
  if (tipo === 'segredo') return !html && /^[A-Z][A-Z0-9_]{2,}\s*=|define\(\s*['"]DB_/m.test(t);
  if (tipo === 'codigo') return /^ref: refs\/|^[0-9a-f]{40}\s*$/.test(t.trim());
  if (tipo === 'copia') return !html && (/^(--|\/\*|CREATE |INSERT |DROP )/im.test(t.slice(0, 500)) || /^PK\u0003\u0004/.test(t) || /application\/(zip|x-gzip|sql)/i.test(r.cabecalhos['content-type'] ?? ''));
  if (tipo === 'usuarios') return /^\s*[[{]/.test(t) && /"(slug|email|username|user_login|nome|name)"\s*:/i.test(t);
  if (tipo === 'pasta') return /<title>\s*index of \//i.test(t) || /directory listing for/i.test(t);
  if (tipo === 'tecnico') return /phpinfo\(\)|PHP Version \d|Apache Server Status/i.test(t);
  // administrador: abriu, não pede senha e tem cara de painel
  return html && !/type=["']?password|\b(entrar|login|sign in|acesse sua conta)\b/i.test(t) && /\b(sair|logout|usu[aá]rios|pedidos|configura[cç][oõ]es|dashboard|painel|clientes|users|settings)\b/i.test(t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' '));
}

/** a mensagem pronta para mandar a quem cuida do site */
export function mensagemParaOTecnico(r: Pick<Relatorio, 'site' | 'itens'>): string {
  const l = r.itens.filter((i) => i.peso !== 'ok');
  return `Oi! Fiz uma verificação de segurança no site ${r.site} e preciso que você arrume estes pontos, do mais urgente para o menos:\n\n${l.map((i, n) => `${n + 1}. ${i.titulo}${i.prova ? ` (${i.prova})` : ''}\n   Como arrumar: ${i.arrumar}`).join('\n\n')}\n\nMe avisa quando terminar para eu verificar de novo?`;
}
