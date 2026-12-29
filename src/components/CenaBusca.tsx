// A cena da Prospecção: enquanto o trabalho de verdade acontece no servidor, o Sherlock anda pela rua, para e leva a lupa ao olho.
// Os números, a etapa e o tempo são reais; a animação para quem pediu menos movimento no aparelho.
import { memo, useEffect, useRef, useState } from 'react';
import { AGENTS } from '../agents/registry';
import { n as nm } from '../lib/nomes';
import { falta, type Busca } from '../lib/prospeccao';
import { cls } from '../lib/util';
import { SherlockVivo, type Pose } from './SherlockVivo';

const LOJAS = [['#f97316', 'PADARIA'], ['#0284c7', 'CLÍNICA'], ['#16a34a', 'MERCADO'], ['#7c3aed', 'ESCOLA'], ['#e11d48', 'HOTEL'], ['#0f766e', 'OFICINA']] as const;
const PAREDE = ['#fff7ed', '#f0f9ff', '#f0fdf4', '#faf5ff', '#fff1f2', '#f0fdfa'];
/** três planos que andam em velocidades diferentes; cada um se repete duas vezes para nunca acabar */
const Rua = memo(function Rua() {
  const duas = (larg: number, alt: number, d: React.ReactNode) => [0, 1].map((r) => <svg key={r} viewBox={`0 0 ${larg} ${alt}`} aria-hidden style={{ aspectRatio: `${larg} / ${alt}` }}>{d}</svg>);
  return (<>
    <div className="rua-longe" data-v="0.22">{duas(800, 200, <path fill="#a9d6ee" d="M0 200V120h40V84h54v44h34V60h46v74h40V98h60v36h30V44h50v88h44V92h56v44h36V70h52v62h40V104h50v30h38V54h44v78h36V96h50v104z" />)}</div>
    <div className="rua-lojas" data-v="1">{duas(1020, 210, LOJAS.map(([cor, nome], i) => {
      const h = 132 + ((i * 37) % 62), x = i * 170 + 10, t = 210 - h;
      return (
        <g key={nome}>
          <rect x={x} y={t} width="150" height={h} rx="8" fill={PAREDE[i]} stroke="#0f172a22" strokeWidth="2" /><rect x={x - 4} y={t - 6} width="158" height="12" rx="6" fill={cor} />
          {[0, 1, 2].map((k) => <g key={k}><rect className="cena-janela" style={{ animationDelay: `${(i * 3 + k) * 0.53}s` }} x={x + 16 + k * 42} y={t + 20} width="32" height="28" rx="5" /><path d={`M${x + 32 + k * 42} ${t + 20}v28`} stroke="#0f172a18" strokeWidth="2" /></g>)}
          <rect x={x + 6} y="118" width="138" height="20" rx="4" fill="#fff" stroke={cor} strokeWidth="2.5" /><text x={x + 75} y="133" textAnchor="middle" fontSize="13" fontWeight="800" fill={cor} letterSpacing="1.5">{nome}</text>
          <path d={`M${x - 2} 158l8-14h138l8 14z`} fill={cor} />{[0, 1, 2, 3, 4, 5].map((k) => <path key={k} d={`M${x - 2 + k * 25.6} 158a12.8 9 0 0 0 25.6 0z`} fill={k % 2 ? '#fff' : cor} />)}
          <rect x={x + 14} y="172" width="62" height="30" rx="4" fill="#cfe8fb" stroke="#0f172a22" strokeWidth="2" /><rect x={x + 94} y="168" width="38" height="42" rx="4" fill={cor} opacity=".8" /><circle cx={x + 124} cy="190" r="2.5" fill="#fff" />
        </g>
      );
    }))}</div>
    <div className="rua-chao" data-v="1">{duas(1020, 60, <><rect width="1020" height="60" fill="#d9dee6" /><rect width="1020" height="7" fill="#eef1f5" />{Array.from({ length: 12 }, (_, i) => <path key={i} d={`M${i * 85 + 30} 7l-16 53`} stroke="#b9c1cd" strokeWidth="2.5" />)}</>)}</div>
    <div className="rua-perto" data-v="1.5">{duas(1400, 150, [120, 560, 980].map((x, i) => (i === 1
      ? <g key={x}><path d={`M${x} 150V34`} stroke="#334155" strokeWidth="8" strokeLinecap="round" /><path d={`M${x - 14} 34h28l-6-20h-16z`} fill="#fde68a" stroke="#334155" strokeWidth="4" strokeLinejoin="round" /></g>
      : <g key={x}><rect x={x - 28} y="112" width="56" height="38" rx="8" fill="#b45309" /><circle cx={x - 20} cy="92" r="24" fill="#22a55b" /><circle cx={x + 18} cy="86" r="27" fill="#16a34a" /><circle cx={x} cy="68" r="25" fill="#34c26f" /></g>)))}</div>
  </>);
});
const Aviao = ({ i }: { i: number }) => <svg viewBox="0 0 40 32" className="cena-aviao" style={{ ['--i' as string]: i }} aria-hidden><path d="M2 16L38 2 28 30 17 21z" fill="#fff" stroke="#2563eb" strokeWidth="2.5" strokeLinejoin="round" /><path d="M17 21L38 2 13 18" fill="#dbeafe" stroke="#2563eb" strokeWidth="2.5" strokeLinejoin="round" /></svg>;
/** a peneira: envelopes passam na frente da lupa e recebem ✓ ou ✕ */
const Peneira = () => <div className="cena-peneira" aria-hidden>{[1, 1, 0, 1].map((ok, i) => <span key={i} style={{ ['--i' as string]: i }} className={ok ? 'sim' : 'nao'}><svg viewBox="0 0 48 34"><rect x="2" y="2" width="44" height="30" rx="6" fill="#fff" stroke="#334155" strokeWidth="3" /><path d="M5 6l19 14L43 6" fill="none" stroke="#334155" strokeWidth="3" strokeLinecap="round" /></svg><i>{ok ? '✓' : '✕'}</i></span>)}</div>;

const FALAS: Record<string, string[]> = {
  procurando: ['Abrindo o mapa da cidade…', 'Quem combina com você?', 'Anotando os endereços…'],
  lendo: ['Hum, deixa eu ver de perto…', 'De porta em porta…', 'Olhando a página de contato…', 'Só pego e-mail que a empresa divulga.'],
  peneirando: ['Hora da peneira!', 'Tirando os que não funcionam…', 'Separando quem tem mais chance…'],
  escrevendo: ['Uma mensagem para cada um…', 'Contando como você ajuda…', 'Nada de texto copiado!'],
  enviando: ['Um de cada vez, com calma.', 'Assim não cai no spam.', 'As respostas vão para o seu Gmail.'],
};
const CAMINHO = [{ e: 'procurando', emoji: '🗺️', nome: 'Procurar' }, { e: 'lendo', emoji: '🔎', nome: 'E-mails' }, { e: 'peneirando', emoji: '✨', nome: 'Peneirar' }];

export function CenaBusca({ busca: b, onParar }: { busca: Busca; onParar: () => void }) {
  const modo = b.etapa === 'escrevendo' ? 'escrever' : b.etapa === 'enviando' ? 'enviar' : 'procurar';
  const rua = useRef<HTMLDivElement>(null);
  const [t, setT] = useState(0);
  const [resta, setResta] = useState(b.restaS);
  const [olhando, setOlhando] = useState(false);
  const [mais, setMais] = useState(0), antes = useRef(b.achados);
  useEffect(() => { const i = setInterval(() => { setT((x) => x + 1); setResta((r) => Math.max(1, r - 1)); }, 1000); return () => clearInterval(i); }, []);
  useEffect(() => { setResta((r) => (Math.abs(r - b.restaS) > 12 || b.restaS < r ? b.restaS : r)); }, [b.restaS]);
  // anda um pouco, para e espia com a lupa, anda de novo
  useEffect(() => { const i = setTimeout(() => setOlhando((o) => !o), olhando ? 2800 : 3400); return () => clearTimeout(i); }, [olhando]);
  useEffect(() => { const d = b.achados - antes.current; antes.current = b.achados; if (d > 0 && modo === 'procurar') { setMais(d); const i = setTimeout(() => setMais(0), 1300); return () => clearTimeout(i); } }, [b.achados, modo]);
  const pose: Pose = modo === 'escrever' ? 'escrever' : modo === 'enviar' ? 'enviar' : b.etapa === 'peneirando' ? 'olhar' : mais ? 'achou' : olhando ? 'olhar' : 'andar';
  const falas = FALAS[b.etapa] ?? FALAS.lendo, fala = mais ? (mais === 1 ? 'Achei mais um!' : `Achei mais ${mais}!`) : falas[Math.floor(t / 4) % falas.length];
  const enviados = b.contatos.filter((c) => c.estado === 'enviado').length, total = b.contatos.filter((c) => c.marcado).length;
  const etapa = CAMINHO.findIndex((x) => x.e === b.etapa);
  return (
    <section className={cls('cena', modo)} aria-live="polite">
      <div className="cena-palco">
        <span className="cena-sol" aria-hidden /><span className="cena-nuvem" aria-hidden /><span className="cena-nuvem dois" aria-hidden />
        <div ref={rua} className="cena-rua"><Rua /></div>
        <SherlockVivo pose={pose} rua={rua} className="cena-sherlock" />
        {b.etapa === 'peneirando' && <Peneira />}
        {modo === 'enviar' && [0, 1, 2].map((i) => <Aviao key={i} i={i} />)}
        <div className="cena-fala" key={fala}>{fala}</div>
        {mais > 0 && <span className="cena-mais" aria-hidden>+{mais} ✉️</span>}
      </div>
      <div className="cena-info">
        <h2>{modo === 'procurar' ? nm(`${AGENTS.sherlock.name} está procurando clientes`) : modo === 'escrever' ? `${AGENTS.sherlock.name} está escrevendo` : 'Enviando pelo seu Gmail'}</h2>
        <div className="cena-tempo"><span aria-hidden>⏱️</span> {modo === 'enviar' && b.recado ? b.recado : resta > 1 ? <>Mais ou menos <b>{resta < 100 ? `${Math.max(5, Math.ceil(resta / 5) * 5)} segundos` : falta(resta)}</b></> : <b>Terminando…</b>}</div>
        <div className="cena-barra" role="progressbar" aria-label="Andamento" aria-valuenow={b.progresso} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${Math.max(6, b.progresso)}%` }} /></div>
        {modo === 'procurar' ? <>
          <ol className="cena-caminho">{CAMINHO.map((x, i) => <li key={x.nome} className={cls(i < etapa && 'feito', i === etapa && 'aqui')}><span>{i < etapa ? '✓' : x.emoji}</span>{x.nome}</li>)}</ol>
          <div className="cena-conta"><div><b>{b.vistos}</b><span>{b.tipo === 'lista' ? 'na lista' : 'empresas olhadas'}</span></div><div className="bom"><b key={b.achados}>{b.achados}</b><span>e-mails achados</span></div></div>
          <p className="small text2">Pode sair desta tela. Eu continuo e aviso quando acabar.</p>
        </> : modo === 'enviar' ? <>
          <div className="cena-conta"><div className="bom"><b key={enviados}>{enviados}</b><span>{enviados === 1 ? 'enviada' : 'enviadas'}</span></div><div><b>{Math.max(0, total - enviados)}</b><span>na fila</span></div></div>
          <p className="small text2">Sai uma por minuto, como uma pessoa faria. Pode fechar o app.</p>
        </> : <p className="text2">Uma mensagem completa para cada cliente. Você lê tudo antes de enviar.</p>}
      </div>
      {modo !== 'escrever' && <button className="btn ghost grande" onClick={onParar}>{modo === 'enviar' ? 'Pausar o envio' : 'Cancelar'}</button>}
    </section>
  );
}
