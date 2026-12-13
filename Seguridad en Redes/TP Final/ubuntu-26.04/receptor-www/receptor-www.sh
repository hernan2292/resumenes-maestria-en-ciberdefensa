#!/usr/bin/env bash
# receptor-www.sh - Instala en el WWW (Ubuntu 26.04) el receptor de bloqueos del IDS.
#
# El IDS (192.168.1.70) ordena por SSH "ban <IP>" o "unban <IP>". La IP se agrega
# al set nftables inet ids_block bloqueados, que vence solo a la hora. El usuario
# idsban no tiene contrasena, solo acepta la clave del IDS desde 192.168.1.70 y
# solo puede ejecutar /usr/local/sbin/ids-ban.
#
# Uso:   sudo bash receptor-www.sh                 (usa la clave del IDS del Grupo 5)
#        sudo bash receptor-www.sh mi_ids_fw.pub   (usa la clave de otro IDS)
#
# La clave de tu IDS sale de: sudo cat /root/.ssh/ids_fw.pub (en el IDS).
#
# Prueba desde el IDS cuando termine:
#   sudo ssh -i /root/.ssh/ids_fw idsban@192.168.1.50 ban 192.0.2.1
#   sudo nft list set inet ids_block bloqueados        (en el WWW)
#   sudo ssh -i /root/.ssh/ids_fw idsban@192.168.1.50 unban 192.0.2.1
#
# Ojo en VirtualBox: si las VMs tienen placa NAT, el DHCP agrega una ruta a
# 192.168.1.1 por la NAT y el WWW le contesta por ahi. Ataca desde otra IP libre,
# por ejemplo 192.168.1.99 (curl --interface 192.168.1.99 ...).
set -euo pipefail

IDS_IP=192.168.1.70
CLAVE_IDS='ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIL2LannXBfXjo6+H1jbJnhnHVyn5KJduuXnYL8cEeZWD ids-fail2ban@IDSUbuntu'

[[ $EUID -eq 0 ]] || { echo "Ejecutar con sudo: sudo bash $0 [clave.pub]" >&2; exit 1; }
if [[ $# -ge 1 ]]; then CLAVE_IDS=$(head -n1 "$1"); fi
[[ $CLAVE_IDS =~ ^ssh-(ed25519|rsa)\  ]] || { echo "La clave no parece una clave publica SSH: $CLAVE_IDS" >&2; exit 1; }

echo "== 1. Paquetes y tabla de bloqueo"
apt-get install -y nftables openssh-server sudo

cat > /etc/nftables-ids-block.nft <<'EOF'
#!/usr/sbin/nft -f
# Lista de bloqueo que alimenta el IDS. Prioridad -10: se evalua antes que el
# firewall del equipo, y un drop en cualquier tabla es definitivo.
table inet ids_block
delete table inet ids_block
table inet ids_block {
    set bloqueados {
        type ipv4_addr
        flags timeout
        timeout 1h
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
nft -c -f /etc/nftables-ids-block.nft

echo "== 2. Servicio ids-block"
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

echo "== 3. Programa ids-ban"
cat > /usr/local/sbin/ids-ban <<'EOF'
#!/usr/bin/env bash
# ids-ban - Unica accion permitida al IDS: ban|unban <IPv4> en el set
# inet ids_block bloqueados. Lo ejecuta el usuario idsban via sudo.
set -euo pipefail
NUNCA_BLOQUEAR="127.0.0.0/8 192.168.1.61 192.168.1.70 192.168.1.254 192.168.1.10 192.168.1.20 192.168.1.50 192.168.1.51 192.168.1.60"

uso() { logger -p auth.warning -t ids-ban "orden rechazada: $*" || true; echo "uso: ban|unban <IPv4>" >&2; exit 2; }
a_entero() { local IFS=.; set -- $1; echo $(( ($1<<24) + ($2<<16) + ($3<<8) + $4 )); }

[[ $# -eq 2 && $1 =~ ^(ban|unban)$ && $2 =~ ^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$ ]] || uso "$*"
octetos=("${BASH_REMATCH[@]:1:4}")
for octeto in "${octetos[@]}"; do (( 10#$octeto <= 255 )) || uso "$*"; done
# Normaliza (010 -> 10) para que bash no lo lea como octal
ip=$((10#${octetos[0]})).$((10#${octetos[1]})).$((10#${octetos[2]})).$((10#${octetos[3]}))

if [[ $1 == ban ]]; then
    n=$(a_entero "$ip")
    for red in $NUNCA_BLOQUEAR; do
        [[ $red == */* ]] || red=$red/32
        base=$(a_entero "${red%/*}"); bits=${red#*/}
        mascara=$(( bits == 0 ? 0 : (0xFFFFFFFF << (32 - bits)) & 0xFFFFFFFF ))
        (( (n & mascara) == (base & mascara) )) && uso "ban $ip (protegida por $red)"
    done
    nft list table inet ids_block >/dev/null 2>&1 || nft -f /etc/nftables-ids-block.nft
    nft add element inet ids_block bloqueados "{ $ip }"
    logger -p auth.alert -t ids-ban "bloqueado $ip por orden del IDS" || true
else
    nft delete element inet ids_block bloqueados "{ $ip }" 2>/dev/null || true
    logger -p auth.notice -t ids-ban "desbloqueado $ip por orden del IDS" || true
fi
EOF
chmod 755 /usr/local/sbin/ids-ban

echo "== 4. Usuario idsban"
id idsban >/dev/null 2>&1 || useradd --system --create-home --shell /bin/sh idsban
usermod -p '*' idsban
echo 'idsban ALL=(root) NOPASSWD: /usr/local/sbin/ids-ban' > /etc/sudoers.d/idsban
chmod 440 /etc/sudoers.d/idsban
visudo -cf /etc/sudoers.d/idsban

echo "== 5. Clave del IDS"
install -d -m 755 -o root -g root /home/idsban/.ssh
echo "restrict,from=\"$IDS_IP\",command=\"sudo -n /usr/local/sbin/ids-ban \$SSH_ORIGINAL_COMMAND\" $CLAVE_IDS" > /home/idsban/.ssh/authorized_keys
chmod 644 /home/idsban/.ssh/authorized_keys

echo "== 6. Activar"
systemctl daemon-reload
systemctl enable --now ids-block.service
systemctl restart ssh.socket
if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then
    ufw allow from "$IDS_IP" to any port 22 proto tcp
fi

echo "== Prueba local (192.0.2.1 es una IP de documentacion)"
sudo -u idsban sudo -n /usr/local/sbin/ids-ban ban 192.0.2.1
nft list set inet ids_block bloqueados | grep -q 192.0.2.1 && echo "ban OK"
sudo -u idsban sudo -n /usr/local/sbin/ids-ban unban 192.0.2.1
nft list set inet ids_block bloqueados | grep -q 192.0.2.1 || echo "unban OK"
if sudo -u idsban sudo -n /usr/local/sbin/ids-ban ban "$IDS_IP" 2>/dev/null; then
    echo "ERROR: dejo bloquear al IDS" >&2; exit 1
fi
echo "IP protegida rechazada OK"
echo
echo "Listo. Probalo desde el IDS: sudo ssh -i /root/.ssh/ids_fw idsban@192.168.1.50 ban 192.0.2.1"
