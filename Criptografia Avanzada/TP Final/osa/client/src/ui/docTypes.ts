// Tipos de documento clínico: valor que viaja CIFRADO (doc_type_encrypted,
// adenda punto 1), etiqueta legible e icono. El servidor nunca ve ninguno
// de estos valores; sólo los usa la UI después de descifrar.
import type { IconName } from '../components/Icon';

export interface DocTypeInfo {
  value: string;
  label: string;
  icon: IconName;
}

export const DOC_TYPES: DocTypeInfo[] = [
  { value: 'nota_general', label: 'Nota general', icon: 'note' },
  { value: 'lab_result', label: 'Resultado de laboratorio', icon: 'flask' },
  { value: 'imaging', label: 'Imagen / estudio', icon: 'image' },
  { value: 'prescription', label: 'Receta', icon: 'pill' },
  { value: 'discharge_summary', label: 'Epicrisis', icon: 'clipboard' },
];

export function docTypeInfo(value: string): DocTypeInfo {
  return DOC_TYPES.find((t) => t.value === value) ?? { value, label: value || 'Documento', icon: 'file' };
}
