#!/bin/bash
# Prepara la red del nodo y luego ejecuta el servicio.
#  LAN_GW  -> gateway por defecto (el FW). Si no está definido, no se toca la ruta.
#  LAN_DNS -> servidor DNS interno que reemplaza al resolver embebido de Docker.
set -e

if [ -n "${LAN_GW:-}" ]; then
  ip route replace default via "$LAN_GW"
fi

if [ -n "${LAN_DNS:-}" ]; then
  # Se escribe el contenido (no se reemplaza el archivo): /etc/resolv.conf es un bind mount
  printf 'search lab.internal\nnameserver %s\n' "$LAN_DNS" > /etc/resolv.conf
fi

# SSH_RADIUS_SERVER -> si está definido, levanta sshd autenticando contra RADIUS.
if [ -n "${SSH_RADIUS_SERVER:-}" ]; then
  bash /scripts/ssh-radius.sh
fi

exec "$@"
