import { useRef, useState } from 'react';
import { FileText, Plus, Trash2, Upload } from 'lucide-react';
import { Field, Spinner, toast } from '../../components/ui';
import { gemeo, type Clone, type Persona } from '../../services/clone';

const LONGOS: { k: keyof Persona; titulo: string; dica: string }[] = [
  { k: 'professional', titulo: 'Com o que você trabalha e como atende os clientes?', dica: 'Ex.: Vendo planos de manutenção. Primeiro escuto o problema, depois explico com exemplos.' },
  { k: 'personality', titulo: 'Como as pessoas descrevem você?', dica: 'Ex.: Calmo, atencioso, direto ao ponto.' },
  { k: 'experience', titulo: 'Sua experiência', dica: 'Ex.: 15 anos com condomínios, já cuidei de mais de 200 prédios.' },
  { k: 'vocabulary', titulo: 'Palavras e expressões que você usa muito', dica: 'Ex.: “bora resolver”, “fica tranquilo”.' },
  { k: 'topics', titulo: 'Assuntos de que você gosta', dica: 'Ex.: Tecnologia, obras, futebol.' },
  { k: 'opinions', titulo: 'Opiniões que o clone pode dar por você', dica: 'Só o que você autoriza. Em branco, ele não opina por você.' },
];
const REGRAS: { k: keyof Persona; titulo: string; dica: string }[] = [
  { k: 'approval', titulo: 'O que só você decide?', dica: 'Ex.: descontos, prazos de contrato, contratar alguém. O clone responde que vai levar o assunto para você.' },
  { k: 'limits', titulo: 'O que ele nunca deve dizer nem fazer?', dica: 'Ex.: falar de outros clientes, prometer data de entrega.' },
  { k: 'avoid', titulo: 'Assuntos para evitar', dica: 'Ex.: política, religião.' },
];
export const ESCOLHAS: { k: 'formality' | 'humor' | 'pace'; titulo: string; op: [string, string][] }[] = [
  { k: 'formality', titulo: 'Jeito de falar', op: [['informal', 'Informal'], ['equilibrado', 'Equilibrado'], ['formal', 'Formal']] },
  { k: 'humor', titulo: 'Humor', op: [['serio', 'Sério'], ['leve', 'Leve'], ['divertido', 'Divertido']] },
  { k: 'pace', titulo: 'Tamanho das respostas', op: [['curta', 'Curtas'], ['normal', 'Médias'], ['detalhada', 'Detalhadas']] },
];

/** Os campos do jeito de ser, dos limites e do que sabe: os mesmos para um clone e para uma personagem. */
export function Jeito({ p, por }: { p: Persona; por: (k: keyof Persona, v: unknown) => void }) {
  return (
    <>
      <div className="grid g3">
        {ESCOLHAS.map((e) => (
          <div key={e.k}><div className="small bold" style={{ marginBottom: 6 }}>{e.titulo}</div><div className="seg">{e.op.map(([v, r]) => <button key={v} type="button" className={`seg-b${p[e.k] === v ? ' on' : ''}`} aria-pressed={p[e.k] === v} onClick={() => por(e.k, v)}>{r}</button>)}</div></div>
        ))}
      </div>
      <div className="grid g2">{LONGOS.map((l) => <Field key={l.k} label={l.titulo}><textarea className="textarea" value={String(p[l.k] ?? '')} placeholder={l.dica} maxLength={3000} onChange={(e) => por(l.k, e.target.value)} /></Field>)}</div>
    </>
  );
}
export function Limites({ p, por }: { p: Persona; por: (k: keyof Persona, v: unknown) => void }) {
  return <div className="grid g3">{REGRAS.map((l) => <Field key={l.k} label={l.titulo}><textarea className="textarea" value={String(p[l.k] ?? '')} placeholder={l.dica} maxLength={2000} onChange={(e) => por(l.k, e.target.value)} /></Field>)}</div>;
}
export function Saberes({ p, por }: { p: Persona; por: (k: keyof Persona, v: unknown) => void }) {
  const conhecimentos = p.knowledge ?? [];
  return (
    <>
      {conhecimentos.map((k, i) => (
        <div key={i} className="row" style={{ alignItems: 'flex-start' }}>
          <div className="grow stack"><input className="input" value={k.title} placeholder="Pergunta ou assunto. Ex.: Quanto custa a visita técnica?" maxLength={200} onChange={(e) => por('knowledge', conhecimentos.map((x, n) => (n === i ? { ...x, title: e.target.value } : x)))} /><textarea className="textarea" value={k.text} placeholder="Resposta. Ex.: A visita custa R$ 180 e é abatida se fechar o serviço." maxLength={4000} onChange={(e) => por('knowledge', conhecimentos.map((x, n) => (n === i ? { ...x, text: e.target.value } : x)))} /></div>
          <button type="button" className="icon-btn plain" aria-label="Remover" onClick={() => por('knowledge', conhecimentos.filter((_x, n) => n !== i))}><Trash2 size={18} /></button>
        </div>
      ))}
      <div><button type="button" className="btn ghost" onClick={() => por('knowledge', [...conhecimentos, { title: '', text: '' }])}><Plus size={18} /> Adicionar pergunta e resposta</button></div>
    </>
  );
}

export function Personalidade({ clone, mudou, seguir }: { clone: Clone; mudou: (c: Clone) => void; seguir?: () => void }) {
  const [p, setP] = useState<Persona>({ formality: 'equilibrado', humor: 'leve', pace: 'curta', ...clone.persona }), [salvando, setSalvando] = useState(false), [mandando, setMandando] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);
  const por = (k: keyof Persona, v: unknown) => setP((x) => ({ ...x, [k]: v }));
  const conhecimentos = p.knowledge ?? [], sujo = JSON.stringify(p) !== JSON.stringify({ formality: 'equilibrado', humor: 'leve', pace: 'curta', ...clone.persona });
  const salvar = async () => {
    setSalvando(true);
    try { mudou(await gemeo.mudar(clone.id, { persona: { ...p, name: clone.nome, knowledge: conhecimentos.filter((k) => k.text.trim()) } })); if (seguir) seguir(); else toast.ok('Salvo. Vale a partir da próxima conversa.'); } catch (e) { toast.err((e as Error).message); } finally { setSalvando(false); }
  };
  const mandar = async (l: FileList | null) => {
    if (!l?.length) return;
    setMandando(true);
    try { for (const f of [...l]) { if (f.size > 15 * 1024 * 1024) { toast.err(`${f.name}: o limite é 15 MB.`); continue; } mudou(await gemeo.documento(clone.id, f)); } } catch (e) { toast.err((e as Error).message); } finally { setMandando(false); if (arquivo.current) arquivo.current.value = ''; }
  };
  return (
    <div className="stack">
      <div className="card stack">
        <h2 style={{ fontSize: 21 }}>Como {clone.nome.split(' ')[0]} é e o que sabe</h2>
        <p className="text2">Escreva como se explicasse para um colega novo. O clone só afirma o que você ensinar aqui; o resto ele diz que vai confirmar.</p>
        <Jeito p={p} por={por} />
      </div>
      <div className="card stack">
        <h3 style={{ fontSize: 17 }}>Limites</h3>
        <Limites p={p} por={por} />
      </div>
      <div className="card stack">
        <h3 style={{ fontSize: 17 }}>O que ele precisa saber</h3>
        <Saberes p={p} por={por} />
        <div className="divider" />
        <b className="small">Documentos (PDF, Word ou texto)</b>
        {clone.documentos.map((d) => (
          <div key={d.id} className="row"><FileText size={18} /><div className="grow"><span className="small bold">{d.nome}</span><div className="xsmall muted">{d.estado === 'lendo' ? 'Lendo…' : d.estado === 'falhou' ? d.erro : `${(d.letras ?? 0).toLocaleString('pt-BR')} letras aprendidas`}</div></div><button className="icon-btn plain" aria-label={`Remover ${d.nome}`} onClick={() => void gemeo.apagarDocumento(clone.id, d.id).then(mudou).catch((e: Error) => toast.err(e.message))}><Trash2 size={18} /></button></div>
        ))}
        <input ref={arquivo} type="file" hidden multiple accept=".pdf,.docx,.txt,.md" onChange={(e) => void mandar(e.target.files)} />
        <div><button className="btn ghost" disabled={mandando} onClick={() => arquivo.current?.click()}>{mandando ? <Spinner /> : <Upload size={18} />} Enviar documento</button></div>
      </div>
      <div className="row wrap"><button className="btn primary lg" disabled={salvando || (!seguir && !sujo)} onClick={() => void salvar()}>{salvando && <Spinner />} {seguir ? 'Salvar e continuar' : 'Salvar'}</button></div>
    </div>
  );
}
