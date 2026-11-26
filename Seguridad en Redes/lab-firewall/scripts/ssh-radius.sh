#!/bin/bash
# SSH con PAM contra RADIUS: la contraseña no se valida en el nodo, sino en RAD.
# Lo ejecuta entrypoint.sh en los nodos que definen SSH_RADIUS_SERVER.
set -euo pipefail

: "${SSH_RADIUS_SERVER:?}" "${RADIUS_SECRET:?}" "${SSH_USER:?}"

# Secreto compartido con RAD. Solo root puede leerlo.
install -m 600 /dev/null /etc/pam_radius_auth.conf
printf '%s %s 3\n' "$SSH_RADIUS_SERVER" "$RADIUS_SECRET" > /etc/pam_radius_auth.conf

# Reemplaza la autenticación local de sshd por RADIUS, sin alternativa local
sed -i 's/^@include common-auth$/auth required pam_radius_auth.so/' /etc/pam.d/sshd
# pam_loginuid falla en contenedores sin permisos de auditoría
sed -i 's/^session\s\+required\s\+pam_loginuid.so/session optional pam_loginuid.so/' /etc/pam.d/sshd

cat > /etc/ssh/sshd_config.d/lab.conf <<CONF
UsePAM yes
PasswordAuthentication yes
KbdInteractiveAuthentication no
PermitRootLogin no
CONF

# sshd exige que el usuario exista localmente. Queda sin contraseña local (bloqueada).
id "$SSH_USER" >/dev/null 2>&1 || useradd -m -s /bin/bash "$SSH_USER"

mkdir -p /run/sshd
ssh-keygen -A >/dev/null
/usr/sbin/sshd
