import { useEffect, useState } from 'react';
import { blobUrl } from '../lib/blobs';
/** o endereço de uma imagem guardada, para mostrar na tela */
export function useBlobUrl(key?: string): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => { let vale = true; setUrl(undefined); if (key) void blobUrl(key).then((u) => { if (vale) setUrl(u); }).catch(() => undefined); return () => { vale = false; }; }, [key]);
  return url;
}
