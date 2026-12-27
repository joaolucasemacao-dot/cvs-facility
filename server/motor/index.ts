// Motor de Reuniões — processo próprio, separado do servidor da CVS e do Joe.
// Rode com: npm run motor. Em um servidor só para isso, a CVS o encontra por MOTOR_URL.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { Motor } from './motor.ts';
import { Pontes, type Plataforma, type Provedor } from './pontes.ts';
import { criarRotas } from './rotas.ts';

const env = (k: string, d = '') => (process.env[k] ?? d).trim();
const log = (t: string) => console.log(`[motor] ${t}`);

const segredo = env('MOTOR_CHAVE'), porta = Number(env('MOTOR_PORTA', '8790'));
if (segredo.length < 24) { console.error('MOTOR_CHAVE ausente ou curta (mínimo 24 caracteres). Gere uma com: openssl rand -hex 24'); process.exit(1); }
const { createHmac } = await import('node:crypto');
const derivar = (n: string) => createHmac('sha256', segredo).update(n).digest('hex');

const livekit = {
  url: env('LIVEKIT_URL', 'ws://127.0.0.1:7880'), urlInterna: env('LIVEKIT_URL_INTERNA') || env('LIVEKIT_URL', 'ws://127.0.0.1:7880'),
  chave: env('LIVEKIT_API_KEY', 'cvs'), segredo: env('LIVEKIT_API_SECRET') || derivar('livekit'),
};
/** o servidor de vídeo pode ser aberto aqui mesmo (LIVEKIT_PROGRAMA) ou ser um serviço à parte */
let video: ChildProcess | null = null, saindo = false;
function abrirVideo() {
  const programa = env('LIVEKIT_PROGRAMA');
  if (!programa) return;
  if (!existsSync(programa)) { log(`LIVEKIT_PROGRAMA não encontrado: ${programa}`); return; }
  const ip = env('LIVEKIT_IP', '127.0.0.1');
  video = spawn(programa, ['--bind', env('LIVEKIT_ESCUTA', '127.0.0.1'), '--node-ip', ip, '--udp-port', env('LIVEKIT_UDP', '7882')], { env: { ...process.env, LIVEKIT_KEYS: `${livekit.chave}: ${livekit.segredo}` }, stdio: ['ignore', 'ignore', 'ignore'] });
  video.on('exit', (c) => { if (!saindo) { log(`o servidor de vídeo fechou (${c}); reabrindo`); setTimeout(abrirVideo, 1000); } });
}
abrirVideo();

const provedor: Provedor | null = env('PONTE_URL') && env('PONTE_CHAVE')
  ? { tipo: env('PONTE_TIPO') === 'recall' ? 'recall' : 'attendee', url: env('PONTE_URL'), chave: env('PONTE_CHAVE'), plataformas: env('PONTE_PLATAFORMAS', 'meet,zoom,teams').split(',').map((x) => x.trim()) as Plataforma[] } : null;

const motor = new Motor({ pasta: env('MOTOR_DADOS', './data/motor'), segredo: env('MOTOR_COFRE') || derivar('cofre'), livekit, pontes: new Pontes(provedor), publico: env('PUBLIC_URL', 'http://127.0.0.1:8787').replace(/\/$/, ''), log });
const servidor = createServer(criarRotas(motor, { cvs: segredo, trabalhador: env('TRABALHADOR_CHAVE') || derivar('trabalhador') }, log));
servidor.requestTimeout = 0;
servidor.listen(porta, env('MOTOR_ESCUTA', '127.0.0.1'), () => log(`no ar na porta ${porta}`));
const relogio = setInterval(() => { try { motor.passo(); } catch (e) { log(`erro no relógio: ${(e as Error).stack}`); } }, 2000);

process.on('unhandledRejection', (e) => log(`erro sem tratamento: ${(e as Error)?.stack ?? e}`));
function sair() { saindo = true; clearInterval(relogio); video?.kill(); servidor.close(); servidor.closeAllConnections(); motor.db.close(); process.exit(0); }
process.on('SIGTERM', sair);
process.on('SIGINT', sair);
process.on('disconnect', sair); // aberto pela CVS: não fica órfão se ela cair
