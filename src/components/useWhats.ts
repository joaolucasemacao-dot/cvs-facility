// Situação do WhatsApp no servidor (consulta leve, não chama a Meta).
import { useCallback, useEffect, useState } from 'react';
import { cApi, connectorConf } from '../services/connector';

export interface Etapa { id: string; titulo: string; estado: 'ok' | 'erro' | 'atencao' | 'fazer'; texto: string }
export interface SituacaoWhats {
  ligado: boolean; completo: boolean; numero: string; nome: string; recebidaEm: string | null; respondidaEm: string | null;
  mes: { entregues: number; cobradas: number; gratis: number };
  alerta: { tipo: string; titulo: string; texto: string; em: string } | null;
  rascunho: { token: boolean; segredo: boolean };
}

export function useWhats() {
  const [sit, setSit] = useState<SituacaoWhats | null>(null);
  const [erro, setErro] = useState(false);
  const atualizar = useCallback(async () => {
    if (!connectorConf()) { setErro(true); return; }
    try { setSit(await cApi<SituacaoWhats>('/api/whatsapp/situacao')); setErro(false); } catch { setErro(true); }
  }, []);
  useEffect(() => { void atualizar(); }, [atualizar]);
  return { sit, erro: erro && !sit, atualizar };
}
