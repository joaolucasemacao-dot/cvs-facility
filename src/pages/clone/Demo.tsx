import { useEffect, useState } from 'react';
import { Stat } from '../../components/ui';
import { Resumo, Transcricao } from './Palco';

/** Tudo aqui é inventado e não chama o servidor: serve para mostrar o painel a alguém sem abrir uma reunião. */
const REUNIOES = [
  { clone: 'Clara (exemplo)', titulo: 'Proposta de manutenção', onde: 'Sala CVS', falas: [['Clara (IA)', 'Oi! Eu sou o clone digital da Clara, uma inteligência artificial.'], ['Paulo', 'Bom dia! Quanto tempo leva a primeira visita?'], ['Clara (IA)', 'A visita leva cerca de uma hora. Depois dela você recebe o relatório por escrito.'], ['Paulo', 'E dá para ter desconto?'], ['Clara (IA)', 'Desconto quem decide é a Clara. Vou levar o seu pedido e ela responde.']],
    ata: { resumo: 'Paulo quer contratar a manutenção do prédio.', decisoes: ['Marcar a primeira visita'], tarefas: [{ o_que: 'Responder sobre o desconto', quem: 'Clara', prazo: 'sexta' }] } },
  { clone: 'Davi (exemplo)', titulo: 'Alinhamento da obra', onde: 'Sala CVS', falas: [['Davi (IA)', 'Oi! Eu sou o clone digital do Davi, uma inteligência artificial.'], ['Marta', 'O material chegou?'], ['Davi (IA)', 'Essa informação eu não tenho. Anotei para o Davi confirmar.']], ata: { resumo: 'Marta perguntou sobre o material.', pendencias: ['Confirmar a chegada do material'] } },
  { clone: 'Lia (exemplo)', titulo: 'Treinamento da equipe', onde: 'Sala CVS', falas: [['Lia (IA)', 'Oi! Eu sou o clone digital da Lia, uma inteligência artificial.'], ['Rui', 'Como eu registro um atendimento?'], ['Lia (IA)', 'Abra a ficha do cliente e toque em novo atendimento. Depois é só escrever o que foi feito.']], ata: { resumo: 'Rui aprendeu a registrar um atendimento.' } },
];

export function Demo() {
  const [t, setT] = useState(1), [qual, setQual] = useState(0);
  useEffect(() => { const x = setInterval(() => setT((n) => n + 1), 2500); return () => clearInterval(x); }, []);
  const r = REUNIOES[qual], falas = r.falas.slice(0, t).map(([quem, texto], i) => ({ id: String(i), quem, texto, clone: quem.endsWith('(IA)'), em: 0 }));
  return (
    <div className="stack">
      <div className="banner"><b>Demonstração com dados inventados.</b> Nenhuma destas reuniões existe, nenhum clone está falando e nada foi enviado a ninguém. <a href="#/clone">Sair da demonstração</a></div>
      <div className="grid g3">{REUNIOES.map((x, i) => <button key={x.titulo} className="card cl-demo" style={{ textAlign: 'left', cursor: 'pointer', font: 'inherit', borderStyle: qual === i ? 'solid' : 'dashed' }} aria-pressed={qual === i} onClick={() => setQual(i)}><b>{x.titulo}</b><div className="small muted">{x.clone} · {x.onde}</div><span className="chip mt8">Exemplo</span></button>)}</div>
      <div className="cl-dupla">
        <div className="card cl-demo stack"><h2 style={{ fontSize: 21 }}>{r.titulo}</h2><div className="cl-palco"><div className="espera"><p>Aqui aparece o vídeo do clone numa reunião de verdade.</p></div></div><div className="grid g2"><Stat label="Pessoas" value="2" /><Stat label="Falas" value={falas.length} /></div>{t >= r.falas.length + 1 && <div><h3 style={{ fontSize: 17 }}>Resumo</h3><Resumo ata={r.ata} /></div>}</div>
        <div className="card cl-demo"><h3 style={{ fontSize: 17 }}>Conversa</h3><Transcricao falas={falas} vazio="" /></div>
      </div>
    </div>
  );
}
