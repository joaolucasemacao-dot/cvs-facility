// A cena da Prospecção: enquanto o trabalho de verdade acontece no servidor, o Sherlock anda pela rua sem parar, com a lupa no olho, até encontrar.
// Os números, a etapa e o tempo são reais; ele só para de andar para comemorar quando acha alguém.
import { memo, useEffect, useRef, useState } from 'react';
import { AGENTS } from '../agents/registry';
import { n as nm } from '../lib/nomes';
import { falta, type Busca } from '../lib/prospeccao';
import { cls } from '../lib/util';
import { SherlockFilme } from './SherlockVivo';

/** a rua em 3D e, ao fundo, a cidade mais devagar; cada plano se repete para nunca acabar */
const Rua = memo(function Rua() {
  return (<>
    <div className="rua-longe" data-v="0.18">{[0, 1, 2].map((r) => <svg key={r} viewBox="0 0 800 200" aria-hidden><path fill="#b9e0f3" d="M0 200V120h40V84h54v44h34V60h46v74h40V98h60v36h30V44h50v88h44V92h56v44h36V70h52v62h40V104h50v30h38V54h44v78h36V96h50v104z" /></svg>)}</div>
    <div className="rua-perto" data-v="1">{[0, 1].map((r) => <img key={r} src="sherlock/rua.webp" alt="" width={2560} height={683} />)}</div>
  </>);
});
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

export function CenaBusca({ busca: b, exemplo, onParar }: { busca: Busca; exemplo?: boolean; onParar: () => void }) {
  const modo = b.etapa === 'escrevendo' ? 'escrever' : b.etapa === 'enviando' ? 'enviar' : 'procurar';
  const rua = useRef<HTMLDivElement>(null), carta = useRef<HTMLSpanElement>(null);
  const [t, setT] = useState(0);
  const [resta, setResta] = useState(b.restaS);
  const [mais, setMais] = useState(0), [festa, setFesta] = useState(false), antes = useRef(b.achados), pulou = useRef(0);
  useEffect(() => { const i = setInterval(() => { setT((x) => x + 1); setResta((r) => Math.max(1, r - 1)); }, 1000); return () => clearInterval(i); }, []);
  useEffect(() => { setResta((r) => (Math.abs(r - b.restaS) > 12 || b.restaS < r ? b.restaS : r)); }, [b.restaS]);
  // achou: comemora com um pulo e segue andando. Se achar vários seguidos, só avisa, para não ficar parando
  useEffect(() => {
    const d = b.achados - antes.current; antes.current = b.achados;
    if (d <= 0 || modo !== 'procurar') return;
    const pula = Date.now() - pulou.current > 7000; if (pula) { pulou.current = Date.now(); setFesta(true); }
    setMais(d);
    const f = setTimeout(() => setFesta(false), 1200), i = setTimeout(() => setMais(0), 1900);
    return () => { clearTimeout(f); clearTimeout(i); setFesta(false); };
  }, [b.achados, modo]);
  const pose = modo === 'escrever' ? 'escrever' as const : modo === 'enviar' ? 'enviar' as const : festa ? 'achou' as const : 'andar' as const;
  const falas = FALAS[b.etapa] ?? FALAS.lendo, fala = mais ? (mais === 1 ? 'Achei mais um!' : `Achei mais ${mais}!`) : falas[Math.floor(t / 4) % falas.length];
  const enviados = b.contatos.filter((c) => c.estado === 'enviado').length, total = b.contatos.filter((c) => c.marcado).length;
  const etapa = CAMINHO.findIndex((x) => x.e === b.etapa);
  return (
    <section className={cls('cena', modo)} aria-live="polite">
      <div className="cena-palco">
        <span className="cena-sol" aria-hidden /><span className="cena-nuvem" aria-hidden /><span className="cena-nuvem dois" aria-hidden />
        <div ref={rua} className="cena-rua"><Rua /></div>
        <SherlockFilme pose={pose} rua={rua} carta={carta} className="cena-sherlock" />
        {b.etapa === 'peneirando' && <Peneira />}
        <span ref={carta} className="cena-carta" aria-hidden><svg viewBox="0 0 48 34"><rect x="2" y="2" width="44" height="30" rx="6" fill="#fff" stroke="#94a3b8" strokeWidth="2" /><path d="M5 6l19 14L43 6" fill="none" stroke="#94a3b8" strokeWidth="2.5" strokeLinecap="round" /></svg></span>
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
          <p className="small text2">{exemplo ? 'Demonstração: nenhum e-mail sai de verdade.' : 'Sai uma por minuto, como uma pessoa faria. Pode fechar o app.'}</p>
        </> : <p className="text2">Uma mensagem completa para cada cliente. Depois você envia todas de uma vez.</p>}
      </div>
      {modo !== 'escrever' && <button className="btn ghost grande" onClick={onParar}>{modo === 'enviar' ? 'Pausar o envio' : 'Cancelar'}</button>}
    </section>
  );
}
