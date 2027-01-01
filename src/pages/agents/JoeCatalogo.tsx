// Joe: catálogo de produtos com fotos, comentários do Instagram e onde o Joe atende sozinho.
import { Espera } from '../../components/Espera';
import { n } from '../../lib/nomes';
import { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, Send as Direct, MessageCircle, Package, Pencil, Plus, Reply, Sparkles, Trash2 } from 'lucide-react';
import { useApp } from '../../store/store';
import type { ComentarioIG, Produto } from '../../store/types';
import { Empty, Field, Modal, Switch, toast, confirmDialog } from '../../components/ui';
import { blobUrl, deleteBlob, getBlob } from '../../lib/blobs';
import { cls, money, parseMoneyInput, plural } from '../../lib/util';
import { timeAgo } from '../../lib/dates';
import { aiReady } from '../../lib/ai';
import { cApi, connectorFeatures } from '../../services/connector';
import { MAX_FOTOS, descreverFoto, guardarFoto, novoProduto } from '../../services/catalogo';
import { irParaConexao } from '../../services/integrations';
import { planoCliente } from '../../agents/registry';

/** Foto guardada (no aparelho ou no servidor) pela chave. */
export function Foto({ k, alt, className, style }: { k: string; alt: string; className?: string; style?: React.CSSProperties }) {
  const [url, setUrl] = useState<string | undefined>();
  const [erro, setErro] = useState(false);
  useEffect(() => {
    let vivo = true;
    setErro(false);
    blobUrl(k).then((u) => { if (vivo) { setUrl(u); if (!u) setErro(true); } }).catch(() => vivo && setErro(true));
    return () => { vivo = false; };
  }, [k]);
  if (erro) return <div className={cls('foto-vazia', className)} style={style}>foto indisponível neste aparelho</div>;
  if (!url) return <div className={cls('foto-vazia', className)} style={style}><span className="spinner" style={{ width: 14, height: 14 }} /></div>;
  return <img src={url} alt={alt} className={className} style={style} loading="lazy" />;
}

// ------------------------------------------------------------------ catálogo
export function EditarProduto({ inicial, onClose }: { inicial: Produto; onClose: () => void }) {
  const upsert = useApp((s) => s.upsertProduto);
  const [p, setP] = useState<Produto>(inicial);
  const [preco, setPreco] = useState(typeof inicial.preco === 'number' && inicial.preco > 0 ? String(inicial.preco).replace('.', ',') : '');
  const [subindo, setSubindo] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const novas = useRef<string[]>([]); // fotos adicionadas agora (somem se cancelar)

  const adicionar = async (files: FileList | null) => {
    if (!files?.length) return;
    const espaco = MAX_FOTOS - p.fotos.length;
    if (espaco <= 0) return toast.err(`Cada produto aceita até ${MAX_FOTOS} fotos.`);
    setSubindo(true);
    try {
      const lista = [...files].slice(0, espaco);
      for (const f of lista) {
        const key = await guardarFoto(f);
        novas.current.push(key);
        let legenda = '';
        try { const b = await getBlob(key); if (b) legenda = await descreverFoto(b, p.nome); } catch { legenda = ''; }
        setP((x) => ({ ...x, fotos: [...x.fotos, { key, legenda }] }));
      }
      if (files.length > espaco) toast.info(`Entraram ${espaco} foto(s): o limite é ${MAX_FOTOS} por produto.`);
    } catch (e) {
      toast.err(e instanceof Error ? e.message : String(e));
    } finally {
      setSubindo(false);
      if (input.current) input.current.value = '';
    }
  };

  const salvar = () => {
    if (!p.nome.trim()) return toast.err('Dê um nome ao produto.');
    const v = preco.trim() ? parseMoneyInput(preco) : 0;
    if (preco.trim() && !(v > 0)) return toast.err('Preço inválido. Ex.: 149,90 (ou deixe vazio para "sob consulta").');
    upsert({ ...p, nome: p.nome.trim(), descricao: p.descricao.trim(), apelidos: p.apelidos.trim(), preco: v > 0 ? v : undefined, fotos: p.fotos.map((f) => ({ ...f, legenda: f.legenda.trim() })) });
    novas.current = [];
    toast.ok(n('Produto salvo. O Joe já pode mostrar.'));
    onClose();
  };
  const cancelar = () => {
    for (const k of novas.current) void deleteBlob(k);
    onClose();
  };

  return (
    <Modal open onClose={cancelar} agent="joe" title={inicial.nome ? `Editar: ${inicial.nome}` : 'Novo produto'}
      footer={<><button className="btn ghost" onClick={cancelar}>Cancelar</button><button className="btn agent" onClick={salvar} disabled={subindo}>Salvar</button></>}>
      <div className="grid g2">
        <Field label="Nome do produto ou serviço"><input className="input" value={p.nome} onChange={(e) => setP({ ...p, nome: e.target.value })} placeholder="Ex.: Kit Clareamento" /></Field>
        <Field label="Preço (vazio = sob consulta)"><input className="input" inputMode="decimal" value={preco} onChange={(e) => setPreco(e.target.value)} placeholder="Ex.: 389,90" /></Field>
      </div>
      <Field label={n("Descrição (o Joe usa para explicar)")}><textarea className="textarea" value={p.descricao} onChange={(e) => setP({ ...p, descricao: e.target.value })} placeholder={/imobil|im[oó]ve|corret/i.test(useApp.getState().company.segment) ? 'Ex.: 3 quartos, 1 suíte, 2 vagas, 92 m², à venda no Gonzaga' : /carro|ve[ií]c|moto|seminov/i.test(useApp.getState().company.segment) ? 'Ex.: 2021, 45.000 km, automático, flex, único dono' : 'O que é, para quem serve, o que vem junto, prazo…'} style={{ minHeight: 70 }} /></Field>
      <Field label="Outros nomes que o cliente usa (separe por vírgula)"><input className="input" value={p.apelidos} onChange={(e) => setP({ ...p, apelidos: e.target.value })} placeholder="Ex.: kit de clarear" /></Field>
      <div className="row between mt16"><b className="small">Fotos ({p.fotos.length}/{MAX_FOTOS})</b>
        <button className="btn soft sm" disabled={subindo || p.fotos.length >= MAX_FOTOS} onClick={() => input.current?.click()}>{subindo ? <Espera id="foto-produto" segundos={4} texto="Guardando" curto /> : <><ImagePlus size={15} /> Adicionar fotos</>}</button>
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => adicionar(e.target.files)} />
      <p className="xsmall muted">{aiReady() ? n('O Joe olha cada foto e escreve o que ela mostra. Confira e ajuste: é assim que ele escolhe a foto certa para o cliente.') : n('Escreva em cada foto o que ela mostra (ex.: "de frente, cor azul"): é assim que o Joe escolhe a foto certa.')}</p>
      {!p.fotos.length ? <div className="foto-vazia mt8" style={{ height: 90 }}>{n("Sem fotos: o Joe avisa que vai pedir para a equipe enviar.")}</div> : (
        <div className="catalogo-fotos mt8">
          {p.fotos.map((f, i) => (
            <div key={f.key} className="catalogo-foto">
              <Foto k={f.key} alt={f.legenda || `Foto ${i + 1}`} />
              <div className="xsmall bold">Foto {i + 1}</div>
              <input className="input" value={f.legenda} placeholder="Ex.: de frente, azul" aria-label="O que a foto mostra" onChange={(e) => setP({ ...p, fotos: p.fotos.map((x) => (x.key === f.key ? { ...x, legenda: e.target.value } : x)) })} />
              <button className="btn ghost sm" onClick={() => { setP({ ...p, fotos: p.fotos.filter((x) => x.key !== f.key) }); if (novas.current.includes(f.key)) void deleteBlob(f.key); }}><Trash2 size={13} /> Tirar</button>
            </div>
          ))}
        </div>
      )}
      <div className="row mt16" style={{ gap: 8 }}><Switch on={p.ativo} onChange={(v) => setP({ ...p, ativo: v })} /><span className="small">{p.ativo ? n('À venda: o Joe oferece e mostra') : n('Pausado: o Joe não oferece')}</span></div>
    </Modal>
  );
}

export function Catalogo() {
  const produtos = useApp((s) => s.produtos);
  const remove = useApp((s) => s.removeProduto);
  const [editando, setEditando] = useState<Produto | null>(null);
  const [busca, setBusca] = useState('');
  const lista = produtos.filter((p) => !busca.trim() || `${p.nome} ${p.apelidos}`.toLowerCase().includes(busca.trim().toLowerCase()));
  const semFoto = produtos.filter((p) => p.ativo && !p.fotos.length).length;
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="card">
        <div className="row between" style={{ gap: 10, flexWrap: 'wrap' }}>
          <div className="grow" style={{ minWidth: 220 }}><b>{n("Catálogo do Joe")}</b><div className="xsmall muted">{n("Cadastre seus produtos e serviços com fotos. Quando o cliente pedir (\"tem foto?\", \"como é?\"), o Joe escolhe a foto certa e envia. Ele nunca inventa preço: sem preço, diz que é sob consulta.")}</div></div>
          {produtos.length > 0 && <button className="btn agent" onClick={() => setEditando(novoProduto())}><Plus size={16} /> Novo produto</button>}
        </div>
        {produtos.length > 3 && <input className="input mt16" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar produto…" />}
        {semFoto > 0 && <div className="banner mt16"><Camera size={16} /> {n(plural(`${semFoto} produto(s) sem foto: se o cliente pedir, o Joe avisa que vai pedir para a equipe enviar.`))}</div>}
      </div>
      {!produtos.length ? (
        <Empty icon={<Package size={24} />} title="Nenhum produto ainda" text={n("Comece pelos mais vendidos. Uma foto boa de cada já ajuda muito o Joe a vender.")} action={<button className="btn agent" onClick={() => setEditando(novoProduto())}>Cadastrar o primeiro</button>} />
      ) : (
        <div className="catalogo-grid">
          {lista.map((p) => (
            <div key={p.id} className={cls('card catalogo-card', !p.ativo && 'pausado')}>
              {p.fotos[0] ? <Foto k={p.fotos[0].key} alt={p.nome} className="catalogo-capa" /> : <div className="foto-vazia catalogo-capa">sem foto</div>}
              <div className="row between mt8" style={{ gap: 6 }}><b className="small ellipsis">{p.nome}</b>{!p.ativo && <span className="chip">pausado</span>}</div>
              <div className="xsmall muted">{typeof p.preco === 'number' && p.preco > 0 ? money(p.preco) : 'Sob consulta'} · {p.fotos.length} foto{p.fotos.length === 1 ? '' : 's'}</div>
              <div className="row mt8" style={{ gap: 6 }}>
                <button className="btn soft sm grow" onClick={() => setEditando(p)}><Pencil size={13} /> Editar</button>
                <button className="icon-btn sm" aria-label={`Apagar ${p.nome}`} onClick={async () => { if (await confirmDialog(`Apagar "${p.nome}" do catálogo?`)) { remove(p.id); for (const f of p.fotos) void deleteBlob(f.key); } }}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      {editando && <EditarProduto inicial={editando} onClose={() => setEditando(null)} />}
    </div>
  );
}

/** Escolher uma foto do catálogo para mandar à mão numa conversa. */
export function EscolherFoto({ open, onClose, onEscolher }: { open: boolean; onClose: () => void; onEscolher: (f: { key: string; produtoId: string; legenda: string }) => void }) {
  const todos = useApp((s) => s.produtos);
  const produtos = todos.filter((p) => p.fotos.length);
  return (
    <Modal open={open} onClose={onClose} agent="joe" title="Enviar foto do catálogo">
      {!produtos.length ? <p className="small text2">Nenhum produto com foto. Cadastre na aba Catálogo.</p> : produtos.map((p) => (
        <div key={p.id} className="mt16">
          <b className="small">{p.nome}</b>
          <div className="catalogo-fotos mt8">
            {p.fotos.map((f, i) => (
              <button key={f.key} className="catalogo-foto clickable" onClick={() => { onEscolher({ key: f.key, produtoId: p.id, legenda: '' }); onClose(); }} aria-label={`Enviar foto ${i + 1} de ${p.nome}`}>
                <Foto k={f.key} alt={f.legenda || p.nome} />
                <span className="xsmall">{f.legenda || `Foto ${i + 1}`}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </Modal>
  );
}

// ------------------------------------------------------------------ canais
export function CanaisDoJoe() {
  const canais = useApp((s) => s.canaisJoe);
  const set = (p: Partial<typeof canais>) => useApp.setState((s) => ({ canaisJoe: { ...s.canaisJoe, ...p } }));
  const f = connectorFeatures();
  const linha = (on: boolean, onChange: (v: boolean) => void, titulo: string, texto: string, ligado: boolean, conexao: 'whatsapp' | 'instagram', botao = true) => (
    <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
      <Switch on={on} onChange={onChange} />
      <div className="grow"><b className="small">{titulo}</b><div className="xsmall muted">{texto}</div>
        {!ligado && botao && <button className="btn ghost sm mt8" onClick={() => irParaConexao(conexao)}>Conectar {conexao === 'whatsapp' ? 'o WhatsApp' : 'o Instagram'}</button>}
      </div>
    </div>
  );
  return (
    <div className="card col" style={{ gap: 14 }}>
      <b>{n("Onde o Joe atende sozinho")}</b>
      {linha(canais.whatsapp, (v) => set({ whatsapp: v }), 'WhatsApp da empresa', n(!planoCliente() || planoCliente()!.includes('op') ? 'Responde todas as conversas, manda fotos do catálogo e marca horário na agenda da Lex.' : 'Responde todas as conversas, manda fotos do catálogo e marca os horários.'), !!f?.whatsapp, 'whatsapp')}
      {!planoCliente() && linha(canais.instagramDm, (v) => set({ instagramDm: v }), 'Direct do Instagram', 'Responde as mensagens do Direct do mesmo jeito que no WhatsApp (inclusive com fotos).', !!f?.instagramDm, 'instagram')}
      {!planoCliente() && linha(canais.comentarios, (v) => set({ comentarios: v }), 'Comentários dos posts', 'Responde em público, curto e simpático. Ignora spam e avisa você se for reclamação.', !!f?.instagramDm, 'instagram')}
      {!planoCliente() && linha(canais.respostaPrivada, (v) => set({ respostaPrivada: v }), 'Chamar no Direct quem pergunta preço', 'Quem comenta "quanto custa?" recebe a resposta no Direct (a Meta permite uma mensagem por comentário, até 7 dias).', !!f?.instagramDm, 'instagram')}
      {linha(canais.retomar !== false, (v) => set({ retomar: v }), 'Retomar quem parou de responder', n('Se o cliente some no meio da conversa, o Joe volta a falar com ele. Quantas vezes, você escolhe na aba Sozinho.'), !!f?.whatsapp, 'whatsapp', false)}
      <p className="xsmall muted">{n("Em cada conversa você ainda pode desligar o \"Joe responde sozinho\" e assumir.")}</p>
    </div>
  );
}

// ------------------------------------------------------------------ comentários
const STATUS: Record<ComentarioIG['status'], { t: string; c: string }> = {
  respondido: { t: 'Respondido', c: 'good' }, ignorado: { t: 'Ignorado (spam/sem pergunta)', c: '' }, erro: { t: 'Não respondido', c: 'bad' }, pendente: { t: 'Aguardando você', c: 'warn' },
};

function ItemComentario({ c }: { c: ComentarioIG }) {
  const [texto, setTexto] = useState(c.username ? `@${c.username} ` : '');
  const [aberto, setAberto] = useState(false);
  const [busy, setBusy] = useState(false);
  const responder = async () => {
    const t = texto.trim();
    if (!t || t === `@${c.username}`) return toast.err('Escreva a resposta.');
    if (t.length > 300) return toast.err('No máximo 300 caracteres.');
    setBusy(true);
    try {
      await cApi(`/api/instagram/comentarios/${encodeURIComponent(c.commentId)}/responder`, { method: 'POST', body: JSON.stringify({ texto: t }) });
      useApp.setState((s) => ({ comentarios: s.comentarios.map((x) => (x.id === c.id ? { ...x, status: 'respondido' as const, resposta: t, erro: undefined } : x)) }));
      toast.ok('Resposta publicada no Instagram.');
      setAberto(false);
    } catch (e) { toast.err(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  const st = STATUS[c.status];
  return (
    <div className="list-item" style={{ alignItems: 'flex-start' }}>
      <MessageCircle size={18} className="muted" style={{ marginTop: 2 }} />
      <div className="grow">
        <div className="row between" style={{ gap: 6 }}><b className="small">@{c.username || 'cliente'}</b><span className="xsmall muted">{timeAgo(c.at)}</span></div>
        <div className="small">{c.texto}</div>
        {c.resposta && <div className="xsmall mt8" style={{ marginTop: 4 }}><Reply size={11} /> <b>Resposta:</b> {c.resposta}</div>}
        {c.privada && <div className="xsmall" style={{ marginTop: 2 }}><Direct size={11} /> <b>No Direct:</b> {c.privada}</div>}
        {c.erro && c.status !== 'respondido' && <div className="xsmall muted" style={{ marginTop: 2 }}>{c.status === 'ignorado' ? 'Motivo' : 'Problema'}: {c.erro}</div>}
        <div className="row" style={{ gap: 6, marginTop: 6 }}>
          <span className={cls('chip', st.c)}>{st.t}</span>
          {c.status !== 'respondido' && <button className="chip" onClick={() => setAberto(!aberto)}><Reply size={12} /> Responder eu</button>}
        </div>
        {aberto && (
          <div className="row mt8" style={{ gap: 6 }}>
            <input className="input grow" value={texto} maxLength={300} onChange={(e) => setTexto(e.target.value)} />
            <button className="btn agent sm" disabled={busy} onClick={responder}>{busy ? <Espera id="responder-comentario" segundos={4} texto="Publicando" curto /> : 'Publicar'}</button>
          </div>
        )}
      </div>
    </div>
  );
}

export function Comentarios() {
  const comentarios = useApp((s) => s.comentarios);
  const f = connectorFeatures();
  return (
    <div className="grid joe-coment">
      <div className="card">
        <div className="row between"><b>Comentários do Instagram</b><span className="xsmall muted">{comentarios.filter((c) => c.status === 'respondido').length} respondidos</span></div>
        {!f?.instagramDm && <div className="banner mt16"><Sparkles size={16} /> <span className="grow small">{n("Conecte o Instagram (com o aviso do Direct e comentários) para o Joe responder sozinho.")}</span><button className="btn ghost sm" onClick={() => irParaConexao('instagram')}>Conectar</button></div>}
        {!comentarios.length ? <Empty icon={<MessageCircle size={24} />} title="Nenhum comentário ainda" text={n("Quando alguém comentar nos posts, aparece aqui com a resposta do Joe.")} /> : (
          <div className="list mt8">{comentarios.slice(0, 100).map((c) => <ItemComentario key={c.id} c={c} />)}</div>
        )}
      </div>
      <CanaisDoJoe />
    </div>
  );
}
