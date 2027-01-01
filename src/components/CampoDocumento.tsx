import { useState } from 'react';
import { digitarDocumento, limpaDocumento } from '../lib/validators';
import { cls } from '../lib/util';

/** CPF ou CNPJ. Abre o teclado de números (o normal); quem tem o CNPJ novo, com letras, troca com um toque. */
export function CampoDocumento({ value, onChange, onBlur, soCnpj, invalido, autoFocus, placeholder }: { value: string; onChange: (v: string) => void; onBlur?: () => void; soCnpj?: boolean; invalido?: boolean; autoFocus?: boolean; placeholder?: string }) {
  const [letras, setLetras] = useState(() => /[a-z]/i.test(value));
  return <>
    <input key={letras ? 'l' : 'n'} className={cls('input', invalido && 'invalid')} inputMode={letras ? 'text' : 'numeric'} autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoComplete="off" autoFocus={autoFocus || letras && !limpaDocumento(value)} aria-label={soCnpj ? 'CNPJ' : 'CPF ou CNPJ'}
      placeholder={placeholder} value={value} onChange={(e) => onChange(digitarDocumento(e.target.value))} onBlur={onBlur} />
    {!letras && limpaDocumento(value).length < 14 && <button type="button" className="link-doc" onMouseDown={(e) => e.preventDefault()} onClick={() => setLetras(true)}>O CNPJ tem letras</button>}
  </>;
}
