// "Ensine a equipe" no app do cliente, a qualquer hora: um áudio (ou texto) → configuração para conferir → todos aprendem.
import { useState } from 'react';
import { proporConfiguracao, propostaBasica, type PropostaConfig } from '../services/configAudio';
import { friendlyError } from '../lib/ai';
import { VozDoJoe } from '../components/VozDoJoe';
import { RevisaoConfig } from '../components/RevisaoConfig';
import { soltarConfete } from '../components/Confete';
import { Spinner, toast } from '../components/ui';

export function Ensinar() {
  const [exp, setExp] = useState<{ texto: string; seg: number } | null>(null);
  const [proposta, setProposta] = useState<PropostaConfig | null>(null);
  const montar = async (texto: string, seg: number) => {
    setExp({ texto, seg });
    try { setProposta(await proporConfiguracao(texto)); } catch (e) { toast.err(`${friendlyError(e)} Vou separar a sua fala por assunto mesmo assim.`); setProposta(propostaBasica(texto)); }
  };
  return (
    <div className="page do-cliente">
      <div className="card" style={{ maxWidth: 640, margin: '0 auto', width: '100%' }}>
        {proposta && exp ? <RevisaoConfig proposta={proposta} segundos={exp.seg} onSalvo={(f) => { toast.ok(f.slice(0, 2).join(' ')); soltarConfete(); window.location.hash = '#/'; }} />
          : exp ? <div className="col" style={{ alignItems: 'center', gap: 12, padding: '40px 0' }}><Spinner /><span className="small">Aprendendo com a sua explicação…</span></div>
          : <VozDoJoe onConcluir={(t, s) => void montar(t, s)} />}
      </div>
    </div>
  );
}
