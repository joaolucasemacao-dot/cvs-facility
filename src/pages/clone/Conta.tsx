import { useEffect, useState } from 'react';
import { MessageCircle, ShieldCheck, Trash2 } from 'lucide-react';
import { Spinner, Switch, confirmDialog, toast } from '../../components/ui';
import { go } from '../../components/router';
import { gemeo, quando, type Clone, type Painel } from '../../services/clone';

/** Permissões, gravações e retirada da autorização de um clone. */
export function Privacidade({ clone, mudou, recarregar }: { clone: Clone; mudou: (c: Clone) => void; recarregar: () => void }) {
  const equipe = !!clone.permissoes.usar?.includes('equipe'), temGravacoes = Object.keys(clone.passos).length > 0;
  const fazer = async (pergunta: string, okLabel: string, f: () => Promise<unknown>, feito: string) => { if (await confirmDialog(pergunta, { danger: true, okLabel })) await f().then(() => { toast.ok(feito); }, (e: Error) => toast.err(e.message)); };
  const ps = !!clone.permissoes.usar?.includes('personagens');
  const permitir = (quem: 'equipe' | 'personagens', v: boolean) => { const usar = (clone.permissoes.usar ?? ['dono']).filter((x) => x !== quem); void gemeo.mudar(clone.id, { permissoes: { usar: v ? [...usar, quem] : usar } }).then(mudou, (e: Error) => toast.err(e.message)); };
  return (
    <div className="card stack">
      <h2 style={{ fontSize: 21 }}>Segurança e privacidade</h2>
      <div className="row between"><div className="grow"><b className="small">Minha equipe pode mandar este clone a reuniões</b><p className="small text2">Desligado, só você e o dono da conta podem usar.</p></div><Switch on={equipe} label="Equipe pode usar" onChange={(v) => permitir('equipe', v)} /></div>
      <div className="row between"><div className="grow"><b className="small">Minha equipe pode criar personagens com o meu rosto e a minha voz</b><p className="small text2">A personagem tem outro nome e outro jeito. Ao desligar, as que já usam param na hora.</p></div><Switch on={ps} label="Permitir personagens" onChange={(v) => permitir('personagens', v)} /></div>
      <div className="divider" />
      <div><b className="small">Autorização</b><p className="small text2">{clone.consentimento ? `Dada em ${new Date(clone.consentimento.em).toLocaleString('pt-BR')} por ${clone.consentimento.por}.` : ''} {clone.passos.autorizacao?.pronto ? 'A frase falada foi conferida.' : ''}</p></div>
      <p className="small text2 row" style={{ alignItems: 'flex-start' }}><ShieldCheck size={18} style={{ flex: 'none' }} /> Rosto, voz e documentos ficam criptografados no servidor da CVS, com uma chave só deste clone. O clone sempre avisa que é uma inteligência artificial, na fala e no vídeo.</p>
      <div className="row wrap">
        {temGravacoes && clone.versao > 0 && <button className="btn ghost" onClick={() => void fazer('Apagar as gravações originais? O clone continua funcionando, mas para melhorá-lo será preciso gravar de novo.', 'Sim, apagar', async () => { await gemeo.apagarGravacoes(clone.id); mudou(await gemeo.clone(clone.id)); }, 'Gravações originais apagadas.')}><Trash2 size={18} /> Apagar gravações originais</button>}
        <button className="btn danger" onClick={() => void fazer(`Retirar a autorização de ${clone.nome}? Ele sai das reuniões na hora, e o rosto e a voz são apagados para sempre. O histórico das reuniões fica.`, 'Sim, retirar', async () => { await gemeo.apagar(clone.id, false); recarregar(); go('/clone'); }, 'Autorização retirada. Rosto e voz apagados.')}>Retirar a autorização</button>
        <button className="btn danger" onClick={() => void fazer(`Apagar tudo de ${clone.nome}, inclusive o histórico e as transcrições? Não dá para desfazer.`, 'Sim, apagar tudo', async () => { await gemeo.apagar(clone.id, true); recarregar(); go('/clone'); }, 'Clone apagado.')}><Trash2 size={18} /> Apagar tudo</button>
      </div>
    </div>
  );
}

export function WhatsDoDono({ painel, recarregar }: { painel: Painel; recarregar: () => void }) {
  const [codigo, setCodigo] = useState<string | null>(null), [indo, setIndo] = useState(false);
  useEffect(() => { if (codigo && painel.whatsapp.fone) { setCodigo(null); toast.ok('WhatsApp reconhecido. Agora é só pedir ao Joe.'); } }, [painel.whatsapp.fone, codigo]);
  useEffect(() => { if (!codigo) return; const t = setInterval(recarregar, 3000); return () => clearInterval(t); }, [codigo, recarregar]);
  const pedir = async () => { setIndo(true); try { setCodigo((await gemeo.codigoWhats()).mensagem); } catch (e) { toast.err((e as Error).message); } finally { setIndo(false); } };
  return (
    <div className="card stack">
      <h3 style={{ fontSize: 17 }}><MessageCircle size={18} style={{ verticalAlign: -3, marginRight: 6 }} />Pedir reuniões pelo WhatsApp</h3>
      {painel.whatsapp.fone && !codigo ? (
        <><p className="small text2">O Joe reconhece o número {painel.whatsapp.fone} como seu. Mande para ele, por exemplo: “Preciso que meu clone participe de uma reunião amanhã às 14h”, ou só cole o link.</p><div><button className="btn ghost" onClick={() => void gemeo.soltarWhats().then(recarregar, (e: Error) => toast.err(e.message))}>Desligar este número</button></div></>
      ) : codigo ? (
        <><p className="small text2">Do <b>seu</b> WhatsApp, mande esta mensagem para o número em que o Joe atende. Vale por 10 minutos.</p><p className="cl-texto" style={{ textAlign: 'center' }}><b>{codigo}</b></p><p className="small muted row"><Spinner /> Esperando a sua mensagem…</p></>
      ) : (
        <><p className="small text2">{painel.whatsapp.ligado ? 'Confirme o seu número uma vez. Só números confirmados podem dar ordens ao clone; para qualquer outra pessoa, o Joe continua sendo só o atendente.' : 'Primeiro ligue o WhatsApp do Joe em Conexões (com a chave secreta do app da Meta).'}</p><div>{painel.whatsapp.ligado ? <button className="btn primary" disabled={indo} onClick={() => void pedir()}>{indo && <Spinner />} Confirmar meu WhatsApp</button> : <a className="btn ghost" href="#/integracoes">Abrir Conexões</a>}</div></>
      )}
    </div>
  );
}

const ACOES: Record<string, string> = {
  'clone.criado': 'criou o clone', 'clone.criacao': 'mandou criar o rosto e a voz', 'clone.aprovado': 'aprovou o clone', 'clone.ativado': 'ativou o clone', 'clone.desativado': 'desativou o clone', 'clone.teste': 'abriu a sala de testes',
  'clone.revogado': 'retirou a autorização', 'clone.apagado': 'apagou o clone', 'clone.documento': 'enviou um documento', 'clone.documento_apagado': 'apagou um documento', 'clone.gravacoes_apagadas': 'apagou as gravações',
  'personagem.criada': 'criou uma personagem', 'personagem.mudou': 'mudou uma personagem', 'personagem.apagada': 'apagou uma personagem', 'personagem.liberada': 'colocou uma personagem no ar', 'personagem.recolhida': 'tirou uma personagem do ar', 'corpo.instalado': 'instalou um rosto pronto', 'memoria.autorizada': 'autorizou a memória de uma personagem', 'memoria.apagada': 'apagou o que uma personagem lembrava',
  'reuniao.agendada': 'agendou uma reunião', 'reuniao.reagendada': 'mudou o horário de uma reunião', 'reuniao.cancelada': 'cancelou uma reunião', 'reuniao.encerrada': 'encerrou uma reunião',
};
const COMANDOS: Record<string, string> = { pause: 'pausou ou continuou', take: 'assumiu ou devolveu', instruction: 'mandou um recado ao clone', say: 'fez o clone falar', interrupt: 'interrompeu a fala', approve: 'aprovou uma fala', reject: 'recusou uma fala', mode: 'mudou o modo', minutes: 'pediu o resumo', text: 'escreveu para o clone' };
const emPalavras = (a: string) => { const [k, v] = a.split(':'); return k === 'reuniao.comando' ? `${COMANDOS[v] ?? v} numa reunião` : k === 'personagem.historico_apagado' ? 'apagou conversas com uma personagem' : k === 'clone.mudou' ? 'mudou as configurações do clone' : ACOES[k]; };

export function Atividade() {
  const [l, setL] = useState<{ em: number; quem: string; acao: string; alvo: string }[] | null>(null), [erro, setErro] = useState('');
  useEffect(() => { void gemeo.auditoria().then(setL, (e: Error) => setErro(e.message)); }, []);
  return <div className="card"><h2 style={{ fontSize: 21 }}>Registro de atividades</h2><p className="small text2 mt8">Quem fez o quê com os clones. Não dá para editar nem apagar por aqui.</p>{erro ? <div className="banner bad mt12">{erro}</div> : !l ? <Spinner /> : <ul className="cl-lista mt12">{l.map((a, i) => ({ ...a, t: emPalavras(a.acao), i })).filter((a) => a.t).map((a) => <li key={a.i}><span className="small grow"><b>{a.quem}</b> {a.t}</span><span className="xsmall muted nowrap">{quando(a.em)}</span></li>)}</ul>}</div>;
}
