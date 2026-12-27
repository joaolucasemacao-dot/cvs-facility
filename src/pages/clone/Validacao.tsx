import itens from './validacao.json';

interface Item { funcao: string; estado: 'Não implementado' | 'Implementado' | 'Testado' | 'Aprovado' | 'Bloqueado por dependência externa'; teste: string; resultado: string; evidencia: string; erros: string; correcoes: string }
const TOM: Record<Item['estado'], string> = { 'Não implementado': 'bad', Implementado: 'warn', Testado: 'good', Aprovado: 'good', 'Bloqueado por dependência externa': 'bad' };

/** Estado real de cada função: o que foi testado, como, e o que ainda não foi. Os dados saem dos testes registrados em docs/gemeo. */
export function Validacao() {
  const l = itens as Item[];
  return (
    <div className="card">
      <h2 style={{ fontSize: 21 }}>Validação técnica</h2>
      <p className="small text2 mt8">“Testado” quer dizer que rodou de verdade, com clones sintéticos, no ambiente de desenvolvimento. “Aprovado” fica para quando o dono confirmar com o próprio rosto e a própria voz, no servidor definitivo.</p>
      <table className="cl-tabela mt12"><thead><tr><th>Função</th><th>Estado</th><th>Teste e resultado</th><th>Evidência</th><th>Erros e correções</th></tr></thead>
        <tbody>{l.map((x) => <tr key={x.funcao}><td><b>{x.funcao}</b></td><td data-t="Estado"><span className={`chip ${TOM[x.estado]}`}>{x.estado}</span></td><td data-t="Teste">{x.teste}<br /><span className="text2">{x.resultado}</span></td><td data-t="Evidência" className="xsmall">{x.evidencia}</td><td data-t="Erros e correções" className="small">{x.erros}{x.correcoes && <><br /><span className="text2">{x.correcoes}</span></>}</td></tr>)}</tbody></table>
    </div>
  );
}
