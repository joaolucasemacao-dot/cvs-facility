// Um botão: o Hamilton junta tudo que foi recebido sem nota, pergunta só o que falta (uma coisa por vez) e emite todas.
import { AoVoltar } from '../../components/voltar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, CircleAlert, MessageCircle, Package, Receipt, Undo2 } from 'lucide-react';
import { Espera } from '../../components/Espera';
import { Field, toast, confirmDialog } from '../../components/ui';
import { useApp } from '../../store/store';
import type { TaxRegime } from '../../store/types';
import { completar, listaSemNota, naoPrecisaNota, resolverTodas, type ResultadoLote } from '../../services/hamilton';
import { resumoSemNota, type SemNota } from '../../lib/notas';
import { acharServicos, ehProduto } from '../../lib/servicosNota';
import { buscarCep, buscarCnpj } from '../../lib/cnpj';
import { formatDocument, isValidCNPJ, isValidDocument, isValidIBGE } from '../../lib/validators';
import { cls, money, onlyDigits, parseMoneyInput, waLink } from '../../lib/util';
import { fmtShort } from '../../lib/dates';
import { n as nm } from '../../lib/nomes';
import { podeEmitirNotas } from '../../services/connector';

const DE: Record<SemNota['origem'], string> = { venda: 'venda', cobranca: 'pagamento', banco: 'extrato' };

/** o que falta da empresa, uma pergunta por vez. Com o CNPJ o resto costuma vir sozinho. */
export function DadosDaEmpresa({ pronto }: { pronto: () => void }) {
  const c = useApp((s) => s.company), setCompany = useApp((s) => s.setCompany);
  const [cnpj, setCnpj] = useState(formatDocument(c.cnpj)), [cep, setCep] = useState(''), [busca, setBusca] = useState(false), [achou, setAchou] = useState('');
  const cnpjOk = isValidCNPJ(cnpj), cidadeOk = isValidIBGE(c.ibgeCode);
  const procurar = async () => {
    if (!cnpjOk || busca) return;
    setBusca(true); setCompany({ cnpj: onlyDigits(cnpj) });
    const d = await buscarCnpj(cnpj); setBusca(false);
    if (!d) { setAchou('nada'); return; }
    if (!d.ativa) toast.err('Este CNPJ não está ativo na Receita. Sem regularizar, a cidade recusa as notas.');
    setCompany({ name: d.razao || c.name, tradeName: c.tradeName || d.fantasia, city: d.city || c.city, uf: d.uf || c.uf, ibgeCode: d.ibgeCode || c.ibgeCode, address: c.address || [d.street, d.number, d.district].filter(Boolean).join(', '), segment: c.segment || d.atividade, ...(d.mei ? { regime: 'mei' as TaxRegime } : d.simples ? { regime: 'simples' as TaxRegime } : {}) });
    setAchou(`${d.razao}${d.city ? `, ${d.city}` : ''}`);
  };
  const peloCep = async () => { const d = await buscarCep(cep); if (d === 'nao existe') toast.err('Este CEP não existe.'); else if (d?.ibgeCode) setCompany({ city: d.city, uf: d.uf, ibgeCode: d.ibgeCode, address: c.address || [d.street, d.district].filter(Boolean).join(', ') }); else if (onlyDigits(cep).length === 8) toast.err('Não consegui consultar agora. Tente de novo em instantes.'); };
  return (
    <div className="card ham-passo">
      <h3>Dados da empresa</h3>
      <Field label="CNPJ da empresa" error={onlyDigits(cnpj).length >= 14 && !cnpjOk ? 'Um número está errado. Confira.' : null} help={busca ? 'Buscando na Receita' : achou && achou !== 'nada' ? achou : undefined}>
        <input className="input" inputMode="numeric" value={cnpj} onChange={(e) => setCnpj(formatDocument(onlyDigits(e.target.value).slice(0, 14)))} onBlur={procurar} placeholder="00.000.000/0000-00" />
      </Field>
      <Field label="A empresa é">
        <div className="ham-escolhas">{([['mei', 'MEI'], ['simples', 'Simples Nacional'], ['presumido', 'Lucro Presumido'], ['real', 'Lucro Real']] as [TaxRegime, string][]).map(([v, t]) => <button key={v} type="button" className={cls('chip', c.regime === v && 'on')} onClick={() => setCompany({ regime: v })}>{t}</button>)}</div>
      </Field>
      {!cidadeOk && <Field label="CEP da empresa" help="Para achar a cidade certa na prefeitura"><input className="input" inputMode="numeric" value={cep} onChange={(e) => setCep(e.target.value)} onBlur={peloCep} placeholder="00000-000" /></Field>}
      {cidadeOk && <p className="small muted">Cidade: {c.city}/{c.uf}</p>}
      <button className="btn agent lg" disabled={!cnpjOk || !cidadeOk || busca} onClick={() => { setCompany({ cnpj: onlyDigits(cnpj) }); pronto(); }}>Continuar</button>
    </div>
  );
}

/** "o que você fez?" em palavras normais: o Hamilton acha o código sozinho */
export function EscolherServico({ aoEscolher, inicial = '' }: { aoEscolher: (serviceId: string) => void; inicial?: string }) {
  const services = useApp((s) => s.services), company = useApp((s) => s.company), addService = useApp((s) => s.addService);
  const [t, setT] = useState(inicial), [novo, setNovo] = useState(!services.length);
  // o ramo da empresa vem na frente: numa clínica odontológica, "limpeza" é odontologia, não faxina
  const sug = useMemo(() => { if (t.trim().length < 3) return []; const doRamo = acharServicos(company.segment, 2), a = acharServicos(t); return [...new Map([...doRamo.slice(0, 1), ...a.slice(0, 3), ...doRamo].map((x) => [x.codigo, x])).values()].slice(0, 4); }, [t, company.segment]);
  const criar = (codigo: string, item: string) => {
    const nome = t.trim().slice(0, 80); const d = nome.length >= 10 ? nome : `Serviço prestado: ${nome}`;
    aoEscolher(addService({ name: nome.charAt(0).toUpperCase() + nome.slice(1), nationalCode: codigo, lc116Item: item.replace(/^0/, ''), cnae: '', issRate: 2, description: d.charAt(0).toUpperCase() + d.slice(1), defaultValue: 0 }));
  };
  if (!novo) return <div className="ham-lista">{services.map((s) => <button key={s.id} type="button" className="ham-op" onClick={() => aoEscolher(s.id)}><span>{s.name}</span><ChevronRight size={18} /></button>)}<button type="button" className="ham-op fraca" onClick={() => setNovo(true)}><span>Foi outro serviço</span><ChevronRight size={18} /></button></div>;
  return (
    <>
      <input className="input" autoFocus value={t} onChange={(e) => setT(e.target.value)} placeholder="Ex.: limpeza dental, corte de cabelo" aria-label="O que você fez" />
      {ehProduto(t) ? <div className="banner"><Package size={18} /><span className="small grow">Venda de produto usa outra nota, a do estado (NFC-e). O Hamilton emite a nota de serviço. Fale com o contador para a de produto.</span></div>
        : sug.length > 0 && <div className="ham-lista"><small className="muted">Qual combina mais?</small>{sug.map((x) => <button key={x.codigo} type="button" className="ham-op" onClick={() => criar(x.codigo, x.item)}><span>{x.nome.replace(/\.$/, '')}</span><ChevronRight size={18} /></button>)}</div>}
      {t.trim().length > 3 && !sug.length && !ehProduto(t) && <p className="small muted">Não achei. Tente com outras palavras.</p>}
      {services.length > 0 && <button type="button" className="btn ghost sm" onClick={() => setNovo(false)}>Voltar para meus serviços</button>}
    </>
  );
}

function Pergunta({ x, pular, quantas }: { x: SemNota; pular: () => void; quantas: string }) {
  const empresa = useApp((s) => s.company.tradeName || s.company.name);
  const [v, setV] = useState(''), [busca, setBusca] = useState(false);
  const falta = x.falta[0];
  useEffect(() => setV(falta === 'valor' ? String(x.valor || '').replace('.', ',') : ''), [x.id, falta]); // eslint-disable-line react-hooks/exhaustive-deps
  const d = onlyDigits(v), docOk = isValidDocument(d);
  const salvarDoc = async () => {
    setBusca(true); const e = d.length === 14 ? await buscarCnpj(d) : null; setBusca(false);
    completar(x, { documento: d });
    // empresa precisa do endereço completo na nota: vem da Receita
    if (e) { const a = useApp.getState(), c = a.customers.find((y) => onlyDigits(y.document) === d); if (c) a.updateCustomer(c.id, { name: e.razao || c.name, cep: e.cep, street: e.street, number: e.number, district: e.district, city: e.city, uf: e.uf, ibgeCode: e.ibgeCode, email: c.email || e.email }); }
  };
  const quem = x.nome || 'cliente', texto = `Oi, ${x.nome.split(' ')[0]}! Aqui é da ${empresa || 'nossa empresa'}. Para emitir sua nota fiscal preciso do seu CPF. Pode me mandar?`;
  return (
    <div className="card ham-passo" key={x.id + falta}>
      <small className="muted">{quantas}</small>
      <div className="ham-quem"><b>{x.nome || 'Sem nome no extrato'}</b><span>{money(x.valor)} · {fmtShort(x.dia)}</span></div>
      {falta === 'cliente' && <><h3>Quem pagou?</h3><input className="input" autoFocus value={v} onChange={(e) => setV(e.target.value)} placeholder="Nome do cliente" /><button className="btn agent lg" disabled={v.trim().length < 3} onClick={() => completar(x, { nome: v })}>Continuar</button></>}
      {falta === 'documento' && <>
        <h3>Qual o CPF ou CNPJ de {quem.split(' ')[0]}?</h3>
        <Field label="" error={d.length >= 11 && d.length !== 12 && d.length !== 13 && !docOk ? 'Um número está errado. Confira com o cliente.' : null}><input className="input" autoFocus inputMode="numeric" value={v} onChange={(e) => setV(formatDocument(onlyDigits(e.target.value).slice(0, 14)))} placeholder="000.000.000-00" aria-label="CPF ou CNPJ" /></Field>
        <button className="btn agent lg" disabled={!docOk || busca} onClick={salvarDoc}>{busca ? <Espera id="cnpj" segundos={3} texto="Buscando" curto /> : 'Continuar'}</button>
        <div className="ham-lado">{x.fone && <a className="btn soft" href={waLink(x.fone, texto)} target="_blank" rel="noreferrer"><MessageCircle size={16} /> Pedir no WhatsApp</a>}<button className="btn ghost" onClick={() => completar(x, { semDocumento: true })}>Cliente não quis dar</button></div>
      </>}
      {falta === 'servico' && <><h3>O que foi feito?</h3><EscolherServico key={x.id} inicial={x.descricao} aoEscolher={(id) => completar(x, { serviceId: id })} /></>}
      {falta === 'valor' && <><h3>Quanto foi?</h3><input className="input" autoFocus inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} placeholder="0,00" /><button className="btn agent lg" disabled={!(parseMoneyInput(v) > 0)} onClick={() => completar(x, { valor: parseMoneyInput(v) })}>Continuar</button></>}
      <div className="ham-lado fim"><button className="btn ghost sm" onClick={() => { naoPrecisaNota(x.id); toast.ok('Certo, este fica sem nota.'); }}>Não precisa de nota</button><button className="btn ghost sm" onClick={pular}>Deixar para depois</button></div>
    </div>
  );
}

type Fase = 'lista' | 'empresa' | 'perguntas' | 'emitindo' | 'fim';
export function ResolverNotas({ verNota, editarCliente, focar }: { verNota: (id: string) => void; editarCliente: (invoiceId: string) => void; focar: (v: boolean) => void }) {
  const company = useApp((s) => s.company), h = useApp((s) => s.hamilton);
  const marca = useApp((s) => `${s.sales.length}.${s.invoices.length}.${s.charges.length}.${s.transactions.length}`);
  const sales = useApp((s) => s.sales), invoices = useApp((s) => s.invoices), customers = useApp((s) => s.customers), services = useApp((s) => s.services);
  const todos = useMemo(() => listaSemNota(), [marca, sales, invoices, customers, services, h.ignoradas]); // eslint-disable-line react-hooks/exhaustive-deps
  const [fase, setFase] = useState<Fase>('lista'), [troca, setTroca] = useState<Record<string, boolean>>({}), [depois, setDepois] = useState<Set<string>>(new Set());
  const [prog, setProg] = useState<[number, number]>([0, 0]), [fim, setFim] = useState<ResultadoLote | null>(null), [ver, setVer] = useState(false);
  const vivo = useRef(true); useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  // ao completar, a cobrança vira venda e muda de número: a escolha acompanha o item
  const origem = (x: SemNota) => (x.origem === 'venda' ? sales.find((s) => `v:${s.id}` === x.id)?.origem ?? x.id : x.id);
  const lista = todos.map((x) => ({ ...x, marcada: troca[origem(x)] ?? x.marcada })), r = resumoSemNota(lista), marcadas = lista.filter((x) => x.marcada);
  const faltando = marcadas.filter((x) => x.falta.length && !depois.has(origem(x))), completas = marcadas.filter((x) => !x.falta.length);
  const empresaOk = isValidCNPJ(company.cnpj) && isValidIBGE(company.ibgeCode), treino = h.provider === 'simulador';
  const total0 = useRef(0);

  useEffect(() => { focar(fase !== 'lista'); window.scrollTo(0, 0); return () => focar(false); }, [fase]); // eslint-disable-line react-hooks/exhaustive-deps
  const indo = useRef(false);
  const emitir = async () => {
    if (indo.current) return; indo.current = true; try { await agora(); } finally { indo.current = false; }
  };
  const agora = async () => {
    const itens = listaSemNota().filter((x) => (troca[origem(x)] ?? x.marcada) && !x.falta.length); if (!itens.length) { setFase('lista'); return; }
    if (h.environment === 'producao' && !treino && !(await confirmDialog(`Emitir ${itens.length} ${itens.length === 1 ? 'nota' : 'notas'} com valor fiscal, somando ${money(itens.reduce((a, x) => a + x.valor, 0))}?`, { okLabel: 'Emitir' }))) { setFase('lista'); return; }
    setProg([0, itens.length]); setFase('emitindo');
    const f = await resolverTodas(itens, (a, b) => { if (vivo.current) setProg([a, b]); }, () => !vivo.current);
    if (vivo.current) { setFim(f); setFase('fim'); }
  };
  const comecar = () => { total0.current = faltando.length; if (!empresaOk) setFase('empresa'); else if (faltando.length) setFase('perguntas'); else void emitir(); };
  // respondeu a última: segue sozinho
  useEffect(() => { if (fase === 'perguntas' && !faltando.length) { if (completas.length) void emitir(); else setFase('lista'); } }, [fase, faltando.length]); // eslint-disable-line react-hooks/exhaustive-deps

  if (fase === 'empresa') return <DadosDaEmpresa pronto={() => { total0.current = faltando.length; if (faltando.length) setFase('perguntas'); else void emitir(); }} />;
  const voltar = <><AoVoltar fazer={() => setFase('lista')} /><button className="btn ghost sm ham-volta" onClick={() => setFase('lista')}><ArrowLeft size={16} /> Voltar</button></>;
  if (fase === 'perguntas' && faltando.length) { const q = faltando[0]; return <>{voltar}<Pergunta x={q} quantas={faltando.length === 1 ? 'Última' : `Faltam ${faltando.length}`} pular={() => setDepois(new Set(depois).add(origem(q)))} /></>; }
  if (fase === 'emitindo') return <div className="card ham-passo"><Espera id="notas-lote" segundos={Math.max(8, prog[1] * 2)} texto={`Emitindo ${prog[1]} ${prog[1] === 1 ? 'nota' : 'notas'}`} progresso={prog[1] ? Math.max(0.05, prog[0] / prog[1]) : undefined} /><p className="small muted">{prog[0]} de {prog[1]} {prog[0] === 1 ? 'pronta' : 'prontas'}. {treino ? '' : 'Pode fechar o app, eu continuo e aviso.'}</p></div>;
  if (fase === 'fim' && fim) return (
    <div className="card ham-passo">
      {fim.emitidas > 0 && <div className="ham-fim"><Check size={22} /><div><b>{fim.emitidas} {fim.emitidas === 1 ? 'nota pronta' : 'notas prontas'}</b><span>{money(fim.valor)}</span></div></div>}
      {fim.simulada && <p className="small muted">Foi um treino: nada foi para a prefeitura. Ligue o emissor em Conexões para valer.</p>}
      {!fim.simulada && fim.emitidas > 0 && h.environment === 'homologacao' && <p className="small muted">São notas de teste, sem valor fiscal. Deu tudo certo? Troque para Produção em Conexões.</p>}
      {fim.noServidor > 0 && <p className="small">A prefeitura ainda está respondendo {fim.noServidor}. Eu confiro sozinho e aviso.</p>}
      {fim.problemas.length > 0 && <><h3>{fim.problemas.length === 1 ? 'Uma precisa de você' : `${fim.problemas.length} precisam de você`}</h3>{fim.problemas.map((p) => <div key={p.invoiceId} className="ham-erro"><CircleAlert size={18} /><div><b>{p.nome}</b><span>{p.ajuda}</span></div><button className="btn soft sm" onClick={() => (/tomador|endereco/.test(p.campo ?? '') || /E02(0[267]|3[58]|40)|E01(88|90)/.test(p.motivo) ? editarCliente(p.invoiceId) : verNota(p.invoiceId))}>Arrumar</button></div>)}</>}
      {!fim.emitidas && !fim.problemas.length && !fim.noServidor && <p>Nenhuma nota para emitir agora.</p>}
      <button className="btn agent lg" onClick={() => { setFase('lista'); setFim(null); setDepois(new Set()); }}>Pronto</button>
    </div>
  );

  return (
    <div className="card ham-passo">
      {!lista.length ? <div className="ham-fim"><Check size={22} /><div><b>Tudo com nota</b><span>Quando entrar um pagamento, ele aparece aqui.</span></div></div> : <>
        <div className="ham-total"><b>{marcadas.length || lista.length}</b><span>{marcadas.length ? `${marcadas.length === 1 ? 'recebimento' : 'recebimentos'} sem nota` : lista.length === 1 ? 'entrada no banco para conferir' : 'entradas no banco para conferir'}<br />{marcadas.length > 0 && <strong>{money(marcadas.reduce((a, x) => a + x.valor, 0))}</strong>}</span></div>
        {!marcadas.length && <p className="small muted">Toque nas que foram serviço e precisam de nota.</p>}<button className="btn agent lg" disabled={!marcadas.length || !podeEmitirNotas()} onClick={comecar}><Receipt size={20} /> {marcadas.length === 1 ? 'Emitir a nota' : 'Resolver todas as notas'}</button>
        {marcadas.length > 0 && <p className="small muted">{r.falta ? `${r.prontas} ${r.prontas === 1 ? 'pronta' : 'prontas'}. Vou perguntar o que falta em ${r.falta}.` : 'Todas completas.'}{treino ? nm(' Treino: nada vai para a prefeitura.') : h.environment === 'homologacao' ? ' Teste na prefeitura, sem valor fiscal.' : ''}</p>}
        <div className="ham-itens">{(ver ? lista : lista.slice(0, 4)).map((x) => <button type="button" key={x.id} className={cls('ham-item', x.marcada && 'on')} aria-pressed={x.marcada} onClick={() => setTroca({ ...troca, [origem(x)]: !x.marcada })}><i aria-hidden>{x.marcada && <Check size={14} />}</i><span><b>{x.nome || 'Entrada sem nome'}</b><small>{fmtShort(x.dia)} · {DE[x.origem]}{x.marcada && x.falta.length ? ` · falta ${x.falta[0] === 'documento' ? 'o CPF' : x.falta[0] === 'servico' ? 'o serviço' : x.falta[0] === 'cliente' ? 'o nome' : 'o valor'}` : ''}</small></span><em>{money(x.valor)}</em></button>)}</div>
        {lista.length > 4 && <button className="btn ghost sm" onClick={() => setVer(!ver)}>{ver ? 'Ver menos' : `Ver todos (${lista.length})`}</button>}
        {(h.ignoradas?.length ?? 0) > 0 && <button className="btn ghost sm" onClick={() => useApp.getState().setHamilton({ ignoradas: [] })}><Undo2 size={14} /> Mostrar os {h.ignoradas!.length} que ficaram sem nota</button>}
      </>}
    </div>
  );
}
