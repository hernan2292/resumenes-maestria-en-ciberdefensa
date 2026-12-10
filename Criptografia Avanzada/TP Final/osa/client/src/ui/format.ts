// Formatos de presentación compartidos por los paneles.

/** mm:ss, nunca negativo (contadores de auto-bloqueo y de TTL). */
export function formatMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, '0');
  const s = (totalSeconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('es-AR', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Primeros 8 caracteres de un UUID, para mostrar sin ocupar toda la fila. */
export function shortId(id: string): string {
  return `${id.slice(0, 8)}…`;
}
