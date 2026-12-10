import Icon from './Icon';

export default function Brand() {
  return (
    <>
      <span className="brand-mark">
        <Icon name="shieldCheck" size={20} />
      </span>
      <span className="brand-text">
        <span className="brand-name">OSA</span>
        <span className="brand-sub">Historia clínica cifrada</span>
      </span>
    </>
  );
}
