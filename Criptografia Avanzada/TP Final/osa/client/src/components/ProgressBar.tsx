// Barra de progreso con etiqueta, para operaciones criptográficas largas
// (Argon2id en login/registro, rotación de clave maestra).
export default function ProgressBar({ label, fraction }: { label: string; fraction: number }) {
  const pct = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
  return (
    <div className="progress-block" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <p className="progress-note">
        <span>{label}</span>
        <span>{pct}%</span>
      </p>
      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
