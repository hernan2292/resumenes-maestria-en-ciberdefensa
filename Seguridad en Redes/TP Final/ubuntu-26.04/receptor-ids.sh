#!/usr/bin/env bash
# receptor-ids.sh - Recibe las ordenes de bloqueo del sensor IDS (TP Final, punto 5)
# Se ejecuta en cada equipo que bloquea: firewall de borde y servidor WWW
# (Ubuntu con nftables).
#
#   1) Crea la tabla nftables "ids_block": un set de IPs con vencimiento y dos
#      reglas que descartan su trafico (input y forward). Es una tabla propia:
#      no modifica las reglas del firewall del equipo.
#   2) Crea el usuario sin privilegios "idsban". Su clave SSH solo sirve desde
#      el IDS y solo ejecuta /usr/local/sbin/ids-ban, que acepta
#      "ban <IPv4>" o "unban <IPv4>" y nunca bloquea la infraestructura.
#   3) Un servicio systemd vuelve a cargar la tabla al arrancar.
#
# Uso: sudo ./receptor-ids.sh "ssh-ed25519 AAAA... ids-fail2ban@IDS"
#      (la clave publica la muestra el IDS: sudo cat /root/.ssh/ids_fw.pub)
# Se puede volver a ejecutar.
set -euo pipefail

IDS_IP=192.168.1.70         # unico origen aceptado para las ordenes
BANTIME=1h                  # igual al bantime de fail2ban en el IDS
# Nunca se bloquean: loopback, administracion, IDS, firewall y servidores.
NUNCA_BLOQUEAR="127.0.0.0/8 192.168.56.0/24 $IDS_IP 192.168.1.254 192.168.1.10 192.168.1.20 192.168.1.50 192.168.1.51 192.168.1.60"

die() { echo "ERROR: $*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "ejecutar como root (sudo $0 \"<clave publica del IDS>\")"
CLAVE=${1:-}
[[ $CLAVE =~ ^ssh-(ed25519|rsa)\ [A-Za-z0-9+/=]+(\ .*)?$ ]] \
	|| die "falta la clave publica del IDS (sudo cat /root/.ssh/ids_fw.pub en el IDS)"

echo "==> Instalando paquetes"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q nftables openssh-server sudo

echo "==> nftables: tabla ids_block"
cat > /etc/nftables-ids-block.nft <<EOF
#!/usr/sbin/nft -f
# Lista de bloqueo que alimenta el IDS. Prioridad -10: se evalua antes que el
# firewall del equipo, y un drop en cualquier tabla es definitivo.
table inet ids_block
delete table inet ids_block
table inet ids_block {
	set bloqueados {
		type ipv4_addr
		flags timeout
		timeout $BANTIME
	}
	chain input {
		type filter hook input priority -10; policy accept;
		ip saddr @bloqueados counter drop
	}
	chain forward {
		type filter hook forward priority -10; policy accept;
		ip saddr @bloqueados counter drop
	}
}
EOF
nft -c -f /etc/nftables-ids-block.nft || die "nft rechazo /etc/nftables-ids-block.nft"

cat > /etc/systemd/system/ids-block.service <<'EOF'
[Unit]
Description=Lista de bloqueo del IDS (tabla nftables ids_block)
After=nftables.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/sbin/nft -f /etc/nftables-ids-block.nft
ExecStop=/usr/sbin/nft delete table inet ids_block

[Install]
WantedBy=multi-user.target
EOF

echo "==> /usr/local/sbin/ids-ban"
cat > /usr/local/sbin/ids-ban <<EOF
#!/usr/bin/env bash
# ids-ban - Unica accion permitida al IDS: ban|unban <IPv4> en el set
# inet ids_block bloqueados. Lo ejecuta el usuario idsban via sudo.
set -euo pipefail
NUNCA_BLOQUEAR="$NUNCA_BLOQUEAR"

uso() { logger -p auth.warning -t ids-ban "orden rechazada: \$*" || true; echo "uso: ban|unban <IPv4>" >&2; exit 2; }
a_entero() { local IFS=.; set -- \$1; echo \$(( (\$1<<24) + (\$2<<16) + (\$3<<8) + \$4 )); }

[[ \$# -eq 2 && \$1 =~ ^(ban|unban)\$ && \$2 =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\$ ]] || uso "\$*"
octetos=("\${BASH_REMATCH[@]:1:4}")
for octeto in "\${octetos[@]}"; do (( 10#\$octeto <= 255 )) || uso "\$*"; done
# Normaliza (010 -> 10) para que bash no lo lea como octal
ip=\$((10#\${octetos[0]})).\$((10#\${octetos[1]})).\$((10#\${octetos[2]})).\$((10#\${octetos[3]}))

if [[ \$1 == ban ]]; then
	n=\$(a_entero "\$ip")
	for red in \$NUNCA_BLOQUEAR; do
		[[ \$red == */* ]] || red=\$red/32
		base=\$(a_entero "\${red%/*}"); bits=\${red#*/}
		mascara=\$(( bits == 0 ? 0 : (0xFFFFFFFF << (32 - bits)) & 0xFFFFFFFF ))
		(( (n & mascara) == (base & mascara) )) && uso "ban \$ip (protegida por \$red)"
	done
	nft list table inet ids_block >/dev/null 2>&1 || nft -f /etc/nftables-ids-block.nft
	nft add element inet ids_block bloqueados "{ \$ip }"
	logger -p auth.alert -t ids-ban "bloqueado \$ip por orden del IDS" || true
else
	nft delete element inet ids_block bloqueados "{ \$ip }" 2>/dev/null || true
	logger -p auth.notice -t ids-ban "desbloqueado \$ip por orden del IDS" || true
fi
EOF
chmod 755 /usr/local/sbin/ids-ban

echo "==> Usuario idsban"
id idsban >/dev/null 2>&1 || useradd --system --create-home --shell /bin/sh idsban
usermod -p '*' idsban   # sin contrasena: solo entra con la clave del IDS
cat > /etc/sudoers.d/idsban <<'EOF'
idsban ALL=(root) NOPASSWD: /usr/local/sbin/ids-ban
EOF
chmod 440 /etc/sudoers.d/idsban
visudo -cf /etc/sudoers.d/idsban >/dev/null || die "visudo rechazo /etc/sudoers.d/idsban"

# authorized_keys es de root: idsban no puede cambiar su comando forzado.
install -d -m 755 -o root -g root /home/idsban/.ssh
echo "restrict,from=\"$IDS_IP\",command=\"sudo -n /usr/local/sbin/ids-ban \$SSH_ORIGINAL_COMMAND\" $CLAVE" \
	> /home/idsban/.ssh/authorized_keys
chmod 644 /home/idsban/.ssh/authorized_keys

echo "==> Activando servicios"
systemctl daemon-reload
systemctl enable -q ids-block.service
systemctl restart ids-block.service
systemctl enable -q ssh.socket 2>/dev/null || systemctl enable -q ssh
systemctl restart ssh.socket 2>/dev/null || systemctl restart ssh

cat <<EOF

Listo. Falta, en el firewall de este equipo:
  permitir SSH (tcp/22) desde $IDS_IP.
Si sshd usa AllowUsers/AllowGroups, agregar idsban.

Prueba desde el IDS (192.0.2.1 es una IP de documentacion):
  sudo ssh -i /root/.ssh/ids_fw idsban@<este equipo> ban 192.0.2.1
En este equipo:
  sudo nft list set inet ids_block bloqueados
  journalctl -t ids-ban
EOF
