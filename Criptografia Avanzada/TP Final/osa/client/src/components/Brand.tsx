import Icon from './Icon';

export default function Brand() {
  return (
    <>
      <span className="brand-mark">
        <Icon name="shieldCheck" size={20} />
      </span>
      <span className="brand-text">
        <span className="brand-name">BPM</span>
        <span className="brand-sub">Bitácora Personal Médica</span>
      </span>
    </>
  );
}
