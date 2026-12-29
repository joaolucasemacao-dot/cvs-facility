import { Espera } from './Espera';
import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Star, Trash2 } from 'lucide-react';
import { useApp } from '../store/store';
import { blobUrl, deleteBlob, putBlob } from '../lib/blobs';
import { cls } from '../lib/util';
import { toast } from './ui';

const MAX = 3;

/** Reduz a foto (até 1600 px, JPEG) para guardar leve no aparelho e sincronizar rápido. */
async function prepararFoto(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions).catch(() => null);
  if (!bmp) throw new Error('Não consegui abrir essa imagem. Use JPG ou PNG.');
  const escala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * escala);
  c.height = Math.round(bmp.height * escala);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Falha ao preparar a foto.'))), 'image/jpeg', 0.86));
}

/** Mostra uma foto guardada (a URL só existe enquanto o app está aberto). */
export function FotoGuardada({ chave, className, alt = '' }: { chave?: string; className?: string; alt?: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => { let vivo = true; void blobUrl(chave).then((u) => vivo && setUrl(u)); return () => { vivo = false; }; }, [chave]);
  return url ? <img src={url} alt={alt} className={className} /> : <div className={cls(className, 'foto-vazia')} />;
}

/** "Fotos do seu negócio": até 3 fotos; a escolhida vira a capa do painel. */
export function BusinessPhotos({ compacto = false }: { compacto?: boolean }) {
  const fotos = useApp((s) => s.company.fotos) ?? [];
  const capa = useApp((s) => s.company.capa);
  const setCompany = useApp((s) => s.setCompany);
  const input = useRef<HTMLInputElement>(null);
  const [ocupado, setOcupado] = useState(false);

  const adicionar = async (lista: FileList | null) => {
    const arquivos = Array.from(lista ?? []).filter((f) => f.type.startsWith('image/'));
    const vagas = MAX - fotos.length;
    if (!arquivos.length) return;
    if (arquivos.length > vagas) toast.info(`Cabem só mais ${vagas} foto(s). Usei as primeiras.`);
    setOcupado(true);
    try {
      const novas: string[] = [];
      for (const f of arquivos.slice(0, vagas)) novas.push(await putBlob(await prepararFoto(f), 'neg_'));
      const todas = [...fotos, ...novas];
      setCompany({ fotos: todas, capa: capa && todas.includes(capa) ? capa : todas[0] });
      toast.ok(novas.length === 1 ? 'Foto adicionada.' : `${novas.length} fotos adicionadas.`);
    } catch (e) {
      toast.err(e instanceof Error ? e.message : 'Não consegui guardar a foto.');
    } finally {
      setOcupado(false);
    }
  };

  const remover = async (chave: string) => {
    const resto = fotos.filter((f) => f !== chave);
    setCompany({ fotos: resto, capa: capa === chave ? resto[0] : capa });
    await deleteBlob(chave);
  };

  return (
    <div>
      {!compacto && <p className="small text2" style={{ marginBottom: 12 }}>Coloque até 3 fotos do seu negócio — fachada, recepção, equipe ou o seu trabalho. Toque na estrela para escolher a que aparece como capa do seu painel.</p>}
      <div className="fotos-negocio">
        {fotos.map((f) => (
          <div key={f} className={cls('foto-slot cheio', capa === f && 'capa')}>
            <FotoGuardada chave={f} alt="Foto do negócio" />
            <button className="foto-estrela" onClick={() => setCompany({ capa: f })} aria-label={capa === f ? 'Capa do painel' : 'Usar como capa'} title={capa === f ? 'Capa do painel' : 'Usar como capa'}>
              <Star size={16} fill={capa === f ? 'currentColor' : 'none'} />{capa === f && <span>Capa</span>}
            </button>
            <button className="foto-apagar" onClick={() => void remover(f)} aria-label="Remover foto"><Trash2 size={15} /></button>
          </div>
        ))}
        {fotos.length < MAX && (
          <button className="foto-slot" onClick={() => input.current?.click()} disabled={ocupado}>
            {ocupado ? <Espera id="foto" segundos={2} texto="Preparando" curto /> : <><ImagePlus size={26} /><span className="small bold">Adicionar foto</span><span className="xsmall muted">{MAX - fotos.length} de {MAX} livres</span></>}
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { void adicionar(e.target.files); e.target.value = ''; }} />
    </div>
  );
}
