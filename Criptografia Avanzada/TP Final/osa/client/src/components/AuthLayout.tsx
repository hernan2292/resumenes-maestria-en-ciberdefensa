// Marco de las pantallas de login/registro: panel lateral que explica en
// una línea cada garantía del modelo zero-knowledge, y el formulario.
import type { ReactNode } from 'react';
import Brand from './Brand';
import Icon, { type IconName } from './Icon';

const features: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'key',
    title: 'Tus claves nunca salen del navegador',
    text: 'Se derivan de tu contraseña con Argon2id y viven sólo en memoria.',
  },
  {
    icon: 'lock',
    title: 'Todo se cifra antes de subir',
    text: 'Título, tipo y contenido viajan con AES-256-GCM; el servidor es un custodio ciego.',
  },
  {
    icon: 'search',
    title: 'Búsqueda sin revelar qué buscás',
    text: 'Índice cifrado SSE-2: el servidor sólo ve trapdoors HMAC opacos.',
  },
  {
    icon: 'clock',
    title: 'Acceso médico temporal y revocable',
    text: 'Firma híbrida Ed25519 + ML-DSA-65 (poscuántica), máximo 120 minutos, con 2FA obligatorio.',
  },
];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth-layout">
      <aside className="auth-aside">
        <div className="brand">
          <Brand />
        </div>
        <div>
          <h2>Tu historia clínica, cifrada de punta a punta.</h2>
          <p className="auth-aside-lead">
            Vos sos el único dueño de tus datos médicos. Ni siquiera el servidor puede leerlos.
          </p>
          <ul className="feature-list">
            {features.map((f) => (
              <li key={f.title}>
                <span className="feature-icon">
                  <Icon name={f.icon} size={18} />
                </span>
                <div>
                  <strong>{f.title}</strong>
                  <span>{f.text}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="auth-aside-foot">Trabajo final — Criptografía Avanzada</p>
      </aside>
      <main className="auth-main">
        <div className="auth-card">{children}</div>
      </main>
    </div>
  );
}
