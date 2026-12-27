// CVS Connector — servidor da CVS Facility (fase 2).
// Rode com: npm run server   (veja o README para as variáveis de ambiente)
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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
// Motor de Reuniões (clones digitais): sem MOTOR_URL, abre neste servidor no primeiro uso, sempre em outro processo.
// Se ele cair, a CVS e o Joe continuam; o próximo uso o abre de novo.
let filho: ChildProcess | null = null, abriuEm = 0;
if (config.motor && !config.motor.url) {
  const motor = config.motor, porta = process.env.MOTOR_PORTA || '8790';
  motor.ligar = () => {
    if (filho || Date.now() - abriuEm < 5000) return;
    abriuEm = Date.now();
    const p = spawn(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', fileURLToPath(new URL('./motor/index.ts', import.meta.url))], {
      env: { ...process.env, MOTOR_CHAVE: motor.chave, MOTOR_PORTA: porta, MOTOR_DADOS: process.env.MOTOR_DADOS || join(resolve(config.dataDir), 'motor'), PUBLIC_URL: config.publicUrl || `http://127.0.0.1:${config.port}` },
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'], // o canal fecha junto com a CVS: o motor não fica órfão
    });
    filho = p; motor.url = `http://127.0.0.1:${porta}`;
    const caiu = (motivo: string) => { if (filho !== p) return; filho = null; motor.url = ''; console.error(`Motor de reuniões fechado (${motivo}).`); };
    p.on('exit', (c) => caiu(`código ${c}`));
    p.on('error', (e) => caiu(e.message));
  };
}
// rede de segurança: um erro inesperado numa tarefa em segundo plano fica registrado e o servidor continua de pé
process.on('unhandledRejection', (e) => {
  const msg = e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e);
  console.error('[erro] promessa sem tratamento:', msg);
  try { writeLog(db, 'erro', `Promessa sem tratamento: ${msg}`); } catch { /* banco indisponível */ }
});
const app = createApp(config, db);

const server = createServer((req, res) => { void app.handle(req, res); });
server.requestTimeout = 120_000;
server.listen(config.port, () => {
  console.log(`CVS Connector no ar na porta ${config.port} (fuso ${config.timezone}).`);
  console.log('Ligado:', JSON.stringify(features(config)));
  if (!config.publicUrl) console.log('Aviso: defina PUBLIC_URL (endereço https do servidor) para o Instagram e o link da agenda.');
});

app.clientes?.abrirTodos(); // espaços dos clientes já ligados (publicações agendadas rodam mesmo sem acesso)
const timer = setInterval(() => { app.tarefas(); }, 30_000);

function shutdown() {
  clearInterval(timer);
  filho?.kill();
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
