// Copia un valor público (p. ej. el public_code) al portapapeles. Nunca se
// usa con material sensible: claves y contenido clínico no se copian.
import { useState } from 'react';
import Icon from './Icon';

export default function CopyButton({ value, label = 'Copiar' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Sin permiso de portapapeles: el valor sigue visible para copiarlo a mano.
    }
  };

  return (
    <button
      type="button"
      className={`copy-btn${copied ? ' copied' : ''}`}
      onClick={onCopy}
      title={copied ? 'Copiado' : label}
      aria-label={label}
    >
      <Icon name={copied ? 'check' : 'copy'} size={14} />
    </button>
  );
}
