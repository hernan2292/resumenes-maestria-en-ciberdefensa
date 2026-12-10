import type { ReactNode } from 'react';
import Icon, { type IconName } from './Icon';

type Kind = 'error' | 'success' | 'warning' | 'info';

const styles: Record<Kind, { className: string; icon: IconName }> = {
  error: { className: 'error', icon: 'alert' },
  success: { className: 'success-note', icon: 'check' },
  warning: { className: 'warning-note', icon: 'alert' },
  info: { className: 'info-note', icon: 'info' },
};

export default function Notice({ kind, children }: { kind: Kind; children: ReactNode }) {
  const { className, icon } = styles[kind];
  return (
    <div className={className} role={kind === 'error' ? 'alert' : 'status'}>
      <Icon name={icon} size={16} />
      <span>{children}</span>
    </div>
  );
}

/** Los paneles guardan un único mensaje de resultado; los de error empiezan con "Error". */
export function ResultNotice({ msg }: { msg: string | null }) {
  if (!msg) return null;
  return <Notice kind={msg.startsWith('Error') ? 'error' : 'success'}>{msg}</Notice>;
}
