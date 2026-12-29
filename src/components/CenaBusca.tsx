// A ceninha da Prospecção: enquanto o trabalho de verdade acontece no servidor, um agente do plano procura, escreve ou envia.
// Os números, a etapa e o tempo são reais; a animação para quem pediu menos movimento no aparelho.
import { useEffect, useState } from 'react';
import { AGENTS, temNoPlano, planoCliente, artigo, type AgentId } from '../agents/registry';
import { falta, type Busca } from '../lib/prospeccao';
import { cls } from '../lib/util';

/** quem procura: o Sherlock (já vem com a lupa), a Lex ou o Harvey; se não estiverem no plano, alguém que a pessoa contratou */
export const quemProcura = (): AgentId => (['sherlock', 'op', 'harvey'] as AgentId[]).find(temNoPlano) ?? planoCliente()?.[0] ?? 'joe';

const LOJAS = [['#f97316', 'PADARIA'], ['#0ea5e9', 'CLÍNICA'], ['#16a34a', 'MERCADO'], ['#8b5cf6', 'ESCOLA'], ['#e11d48', 'HOTEL'], ['#0d9488', 'OFICINA']];
function Rua() {
  return (
    <svg viewBox="0 0 900 200" className="cena-rua" aria-hidden preserveAspectRatio="none">
      {[0, 1].map((r) => <g key={r} transform={`translate(${r * 900} 0)`}>
        {LOJAS.map(([cor, nome], i) => {
          const h = 96 + ((i * 37) % 58), x = i * 150 + 8;
          return (
            <g key={nome}>
              <rect x={x} y={200 - h} width="134" height={h} rx="10" fill="#fff" stroke="#d5e2ef" strokeWidth="2" />
              {[0, 1, 2].map((k) => <rect key={k} className="cena-janela" style={{ animationDelay: `${(i * 3 + k) * 0.37}s` }} x={x + 16 + k * 38} y={200 - h + 16} width="26" height="20" rx="4" />)}
              <path d={`M${x - 4} ${200 - 56}h142l-8 -18h-126z`} fill={cor} />
              <text x={x + 67} y={200 - 61} textAnchor="middle" fontSize="11" fontWeight="800" fill="#fff" letterSpacing="1">{nome}</text>
              <rect x={x + 16} y={200 - 44} width="54" height="30" rx="4" fill="#dbeafe" /><rect x={x + 86} y={200 - 44} width="30" height="44" rx="4" fill={cor} opacity=".35" />
            </g>
          );
        })}
      </g>)}
    </svg>
  );
}
const Carta = ({ i }: { i: number }) => <svg viewBox="0 0 34 24" className="cena-carta" style={{ ['--i' as string]: i }} aria-hidden><rect x="1.5" y="1.5" width="31" height="21" rx="5" fill="#fff" stroke="#16a34a" strokeWidth="2.5" /><path d="M4 5l13 9 13-9" fill="none" stroke="#16a34a" strokeWidth="2.5" strokeLinecap="round" /></svg>;
const Aviao = ({ i }: { i: number }) => <svg viewBox="0 0 40 32" className="cena-aviao" style={{ ['--i' as string]: i }} aria-hidden><path d="M2 16L38 2 28 30 17 21z" fill="#fff" stroke="#2563eb" strokeWidth="2.5" strokeLinejoin="round" /><path d="M17 21L38 2 13 18" fill="#dbeafe" stroke="#2563eb" strokeWidth="2.5" strokeLinejoin="round" /></svg>;
function Lupa() {
  return <svg viewBox="0 0 80 80" className="cena-lupa" aria-hidden><circle cx="32" cy="32" r="22" fill="#dff1ffcc" stroke="#374151" strokeWidth="6" /><path d="M20 28a14 14 0 0 1 11-9" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" /><path d="M49 49l22 22" stroke="#92400e" strokeWidth="10" strokeLinecap="round" /></svg>;
}

const FALAS: Record<string, string[]> = {
  procurando: ['Abrindo o mapa da cidade…', 'Vendo quem combina com você…', 'Anotando os endereços…'],
  lendo: ['Batendo de porta em porta…', 'Olhando a página de contato…', 'Opa, achei mais um!', 'Só pego e-mail que a empresa divulga.'],
  peneirando: ['Hora da peneira!', 'Tirando os que não funcionam…', 'Separando quem tem mais chance…'],
  escrevendo: ['Escrevendo uma para cada um…', 'Nada de mensagem copiada!', 'Caprichando no seu jeito…'],
  enviando: ['Envio devagar, um de cada vez.', 'Assim não cai no spam.', 'As respostas vão para o seu Gmail.'],
};
const CAMINHO: { e: string[]; emoji: string; nome: string }[] = [
  { e: ['procurando'], emoji: '🗺️', nome: 'Procurar' }, { e: ['lendo'], emoji: '🔎', nome: 'Achar e-mails' }, { e: ['peneirando'], emoji: '✨', nome: 'Peneirar' },
];

export function CenaBusca({ busca: b, onParar }: { busca: Busca; onParar: () => void }) {
  const quem = quemProcura(), a = AGENTS[quem], modo = b.etapa === 'escrevendo' ? 'escrever' : b.etapa === 'enviando' ? 'enviar' : 'procurar';
  const [t, setT] = useState(0);
  const [resta, setResta] = useState(b.restaS);
  useEffect(() => { const i = setInterval(() => { setT((x) => x + 1); setResta((r) => Math.max(1, r - 1)); }, 1000); return () => clearInterval(i); }, []);
  useEffect(() => { setResta((r) => (Math.abs(r - b.restaS) > 12 || b.restaS < r ? b.restaS : r)); }, [b.restaS]);
  const falas = FALAS[b.etapa] ?? FALAS.lendo, fala = falas[Math.floor(t / 4) % falas.length];
  const nome = `${artigo(quem) === 'a' ? 'A' : 'O'} ${a.name}`;
  const enviados = b.contatos.filter((c) => c.estado === 'enviado').length, total = b.contatos.filter((c) => c.marcado).length;
  const etapa = CAMINHO.findIndex((x) => x.e.includes(b.etapa));
  return (
    <section className={cls('cena', modo)} aria-live="polite">
      <div className="cena-palco">
        <span className="cena-sol" aria-hidden /><span className="cena-nuvem" aria-hidden /><span className="cena-nuvem dois" aria-hidden />
        <Rua /><span className="cena-chao" aria-hidden />
        <div className="cena-fala" key={fala}>{fala}</div>
        <div className="cena-agente"><img src={`./agents/${quem}-corpo.webp`} alt={`${nome} ${modo === 'procurar' ? 'procurando clientes' : modo === 'escrever' ? 'escrevendo' : 'enviando'}`} />{modo === 'procurar' && quem !== 'sherlock' && <Lupa />}{modo === 'escrever' && <span className="cena-papel" aria-hidden><i /><i /><i /></span>}</div>
        {modo === 'enviar' ? [0, 1, 2].map((i) => <Aviao key={i} i={i} />) : [0, 1, 2, 3].map((i) => <Carta key={i} i={i} />)}
      </div>
      <div className="cena-info">
        <h2>{modo === 'procurar' ? `${nome} está procurando clientes` : modo === 'escrever' ? `${nome} está escrevendo` : `Enviando pelo seu Gmail`}</h2>
        <div className="cena-tempo"><span aria-hidden>⏱️</span> {modo === 'enviar' && b.recado ? b.recado : resta > 1 ? <>Estimativa: <b>{falta(resta)}</b></> : <b>Terminando…</b>}</div>
        <div className="cena-barra" role="progressbar" aria-valuenow={b.progresso} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${Math.max(6, b.progresso)}%` }} /></div>
        {modo === 'procurar' ? <>
          <ol className="cena-caminho">{CAMINHO.map((x, i) => <li key={x.nome} className={cls(i < etapa && 'feito', i === etapa && 'aqui')}><span>{i < etapa ? '✓' : x.emoji}</span>{x.nome}</li>)}</ol>
          <div className="cena-conta"><div><b>{b.vistos}</b><span>{b.tipo === 'lista' ? 'na lista' : 'empresas olhadas'}</span></div><div><b key={b.achados}>{b.achados}</b><span>e-mails achados</span></div></div>
          <p className="small text2">Pode sair desta tela. O trabalho continua e eu aviso quando acabar.</p>
        </> : modo === 'enviar' ? <>
          <div className="cena-conta"><div><b key={enviados}>{enviados}</b><span>{enviados === 1 ? 'enviada' : 'enviadas'}</span></div><div><b>{Math.max(0, total - enviados)}</b><span>na fila</span></div></div>
          <p className="small text2">Sai uma por minuto, como uma pessoa faria. Pode fechar o app.</p>
        </> : <p className="small text2">Você vai ler tudo antes de enviar.</p>}
        {modo !== 'escrever' && <button className="btn ghost" onClick={onParar}>{modo === 'enviar' ? 'Pausar o envio' : 'Cancelar'}</button>}
      </div>
    </section>
  );
}
