// Segundo factor (TOTP) para la cuenta del médico/clínica. A diferencia del
// paciente, acá NO es opcional en la práctica: sin TOTP activo,
// GET /api/v1/delegations/active devuelve 428 y el médico no puede consumir
// ninguna delegación (adenda puntos 4 y 18) — este panel es el paso previo
// obligatorio antes de poder usar "Acceso a pacientes".
import TotpCard from '../../components/TotpCard';
import Notice from '../../components/Notice';

export default function SecurityPanel() {
  return (
    <TotpCard
      title="Segundo factor (TOTP) — obligatorio"
      successMessage="Segundo factor activado. Ya podés consumir delegaciones de pacientes."
      intro={
        <Notice kind="warning">
          Tu rol requiere TOTP activo antes de poder consumir el acceso que te delegue un paciente (adenda puntos 4 y
          18). Subir documentos SÍ funciona sin esto: la restricción sólo aplica a leer y buscar historiales.
        </Notice>
      }
    />
  );
}
