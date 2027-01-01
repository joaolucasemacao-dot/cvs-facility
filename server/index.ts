// CVS Connector — servidor da CVS Facility (fase 2).
// Rode com: npm run server   (veja o README para as variáveis de ambiente)
import { createServer } from 'node:http';
import { loadConfig, validateConfig, features } from './config.ts';
import { openDb, writeLog } from './db.ts';
import { createApp } from './app.ts';

const config = loadConfig();
process.env.TZ = config.timezone; // horários da agenda e das notas no fuso da empresa

const problems = validateConfig(config);
if (problems.length) {
  console.error('Configuração incompleta:\n- ' + problems.join('\n- '));
  process.exit(1);
}

const db = openDb(config.dataDir);
// rede de segurança: um erro inesperado numa tarefa em segundo plano fica registrado e o servidor continua de pé
process.on('unhandledRejection', (e) => {
  const msg = e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e);
  console.error('[erro] promessa sem tratamento:', msg);
  try { writeLog(db, 'erro', `Promessa sem tratamento: ${msg}`); } catch { /* banco indisponível */ }
});
const app = createApp(config, db);

const server = createServer((req, res) => { void app.handle(req, res); });
server.requestTimeout = 20 * 60_000; // um vídeo de 150 MB em internet de celular passa de 2 minutos
server.headersTimeout = 30_000; server.maxRequestsPerSocket = 2000;
server.listen(config.port, () => {
  console.log(`CVS Connector no ar na porta ${config.port} (fuso ${config.timezone}).`);
  console.log('Ligado:', JSON.stringify(features(config)));
  if (!config.publicUrl) console.log('Aviso: defina PUBLIC_URL (endereço https do servidor) para o Instagram e o link da agenda.');
});

app.clientes?.abrirTodos(); // espaços dos clientes já ligados (publicações agendadas rodam mesmo sem acesso)
setTimeout(() => app.tarefas(), 1500).unref(); // o que ficou pela metade (notas, mensagens, posts) continua logo
const timer = setInterval(() => { app.tarefas(); }, 30_000);

function shutdown() {
  clearInterval(timer);
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
