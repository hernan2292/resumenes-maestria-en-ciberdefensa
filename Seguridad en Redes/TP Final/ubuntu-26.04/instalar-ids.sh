#!/usr/bin/env bash
# instalar-ids.sh - Sensor IDS del TP Final de Seguridad en Redes (punto 5)
# Ubuntu Server 26.04 LTS: Suricata + fail2ban + firewall local nftables.
#
#   1) Suricata escucha la red del laboratorio y detecta SQL Injection en el
#      trafico HTTP hacia el servidor WWW (firmas propias en sqli.rules).
#   2) El trafico HTTPS viaja cifrado y el IDS no puede leerlo: ahi detecta el
#      WAF (ModSecurity) del WWW, que reenvia sus denegaciones por rsyslog a
#      este sensor (ver www-rsyslog-waf.conf).
#   3) fail2ban lee ambas fuentes y ante la primera alerta ordena por SSH
#      "ban <ip>" al firewall de borde y al WWW (usuario idsban, que solo puede
#      ejecutar esa orden; ver receptor-ids.sh) y avisa por syslog y wall.
#   4) Firewall local: solo SSH desde la red de administracion, syslog desde
#      el WWW y PING.
#
# Uso: sudo ./instalar-ids.sh
# Se puede volver a ejecutar: siempre parte del suricata.yaml original.
set -euo pipefail

# --- Red del laboratorio ---
SENSOR_IF=enp0s8            # placa conectada a la red del laboratorio (eth0 en el TP anterior)
LAB_NET=192.168.1.0/24
ADMIN_NET=192.168.56.0/24   # desde donde se administra el sensor por SSH
WWW_IP=192.168.1.50         # servidor web protegido

FW_IP=192.168.1.254         # firewall de borde

# --- Bloqueo del atacante ---
# Se bloquea en los dos: el firewall de borde frena a los atacantes de Internet
# y el WWW a los de la LAN, cuyo trafico no pasa por el firewall de borde.
BLOQUEAR_EN="$FW_IP $WWW_IP"
BAN_USER=idsban
SSH_KEY=/root/.ssh/ids_fw
BANTIME=1h
IGNORE_IPS="127.0.0.1/8 ::1 $FW_IP $WWW_IP"   # nunca se bloquean

die() { echo "ERROR: $*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "ejecutar como root (sudo $0)"
[[ -e /sys/class/net/$SENSOR_IF ]] \
	|| die "no existe la interfaz $SENSOR_IF. Disponibles: $(ls /sys/class/net | tr '\n' ' ')"

echo "==> Instalando paquetes"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -y -q suricata fail2ban rsyslog nftables openssh-client

echo "==> Suricata: firmas de SQL Injection"
mkdir -p /etc/suricata/rules
cat > /etc/suricata/rules/sqli.rules <<'EOF'
# /etc/suricata/rules/sqli.rules - Firmas de SQL Injection contra el servidor WWW
# Adaptadas de las firmas Snort del TP anterior. http.uri y http.request_body
# inspeccionan la URI y el cuerpo del POST; url_decode los decodifica
# (%27 -> '  %20 y + -> espacio  %23 -> #  %3D -> =) antes de aplicar el pcre.
# fail2ban (filtro suricata-sqli) vigila el rango de sid 1000001-1000099.
# El origen es "any" porque el cliente atacante esta dentro de HOME_NET.

# 1000001/1000011 - Tautologia (' OR '1'='1, ' or 1=1, 'or'a'='a): bypass de login.
alert http any any -> $HTTP_SERVERS any (msg:"SQLi - Tautologia OR/AND en URI (bypass de login)"; flow:to_server,established; http.uri; url_decode; content:"'"; pcre:"/\x27\s*(or|and)[\s\x27][^&]*=/i"; classtype:web-application-attack; sid:1000001; rev:4;)
alert http any any -> $HTTP_SERVERS any (msg:"SQLi - Tautologia OR/AND en POST (bypass de login)"; flow:to_server,established; http.request_body; url_decode; content:"'"; pcre:"/\x27\s*(or|and)[\s\x27][^&]*=/i"; classtype:web-application-attack; sid:1000011; rev:1;)

# 1000002/1000012 - UNION SELECT: extraccion de datos de otras tablas.
alert http any any -> $HTTP_SERVERS any (msg:"SQLi - UNION SELECT en URI (extraccion de datos)"; flow:to_server,established; http.uri; url_decode; content:"union"; nocase; pcre:"/union(\s+all)?(\s|\/\*.*?\*\/)+select/i"; classtype:web-application-attack; sid:1000002; rev:2;)
alert http any any -> $HTTP_SERVERS any (msg:"SQLi - UNION SELECT en POST (extraccion de datos)"; flow:to_server,established; http.request_body; url_decode; content:"union"; nocase; pcre:"/union(\s+all)?(\s|\/\*.*?\*\/)+select/i"; classtype:web-application-attack; sid:1000012; rev:1;)

# 1000003/1000013 - Comilla seguida de comentario SQL (-- # /*): anula el resto de la consulta.
alert http any any -> $HTTP_SERVERS any (msg:"SQLi - Comilla y comentario SQL en URI"; flow:to_server,established; http.uri; url_decode; content:"'"; pcre:"/\x27[^&]*(--|#|\/\*)/"; classtype:web-application-attack; sid:1000003; rev:2;)
alert http any any -> $HTTP_SERVERS any (msg:"SQLi - Comilla y comentario SQL en POST"; flow:to_server,established; http.request_body; url_decode; content:"'"; pcre:"/\x27[^&]*(--|#|\/\*)/"; classtype:web-application-attack; sid:1000013; rev:1;)
EOF

echo "==> Suricata: suricata.yaml"
YAML=/etc/suricata/suricata.yaml
[[ -f $YAML.orig ]] || cp "$YAML" "$YAML.orig"
cp "$YAML.orig" "$YAML"
sed -i \
	-e "s|^\(\s*HOME_NET:\).*|\1 \"[$LAB_NET]\"|" \
	-e "s|^\(\s*HTTP_SERVERS:\).*|\1 \"$WWW_IP\"|" \
	-e "0,/^\(\s*- interface:\) eth0$/s//\1 $SENSOR_IF/" \
	-e "s|^default-rule-path:.*|default-rule-path: /etc/suricata/rules|" \
	-e "s|^\(\s*- \)suricata\.rules$|\1sqli.rules|" \
	"$YAML"
for patron in "HOME_NET: \"\[$LAB_NET\]\"" "HTTP_SERVERS: \"$WWW_IP\"" "- interface: $SENSOR_IF" \
              "^default-rule-path: /etc/suricata/rules" "- sqli.rules"; do
	grep -q -- "$patron" "$YAML" || die "no se pudo ajustar '$patron' en $YAML"
done
if [[ -f /etc/default/suricata ]]; then
	sed -i "s/^IFACE=.*/IFACE=$SENSOR_IF/" /etc/default/suricata
fi
if ! salida=$(suricata -T -c "$YAML" 2>&1); then
	echo "$salida"
	die "suricata -T rechazo la configuracion"
fi
touch /var/log/suricata/fast.log

echo "==> rsyslog: recepcion de las alertas del WAF"
mkdir -p /var/log/remote
touch /var/log/remote/waf.log
if id syslog >/dev/null 2>&1; then
	chown -R syslog:adm /var/log/remote
fi
cat > /etc/rsyslog.d/30-waf-remoto.conf <<EOF
# Recibe por TCP 514 las denegaciones de ModSecurity que reenvia el WWW
# y las guarda en /var/log/remote/waf.log, que lee fail2ban (jail modsec-waf).
module(load="imtcp")
input(type="imtcp" port="514" ruleset="waf-remoto")
ruleset(name="waf-remoto") {
	if \$fromhost-ip == "$WWW_IP" then
		action(type="omfile" file="/var/log/remote/waf.log" template="RSYSLOG_FileFormat")
	stop
}
EOF
rsyslogd -N1 >/dev/null 2>&1 || die "rsyslogd -N1 rechazo la configuracion"

echo "==> fail2ban: clave SSH para bloquear en $BLOQUEAR_EN"
if [[ ! -f $SSH_KEY ]]; then
	install -d -m 700 /root/.ssh
	ssh-keygen -q -t ed25519 -N '' -C "ids-fail2ban@$(hostname)" -f "$SSH_KEY"
fi

echo "==> fail2ban: filtros, acciones y jails"
cat > /etc/fail2ban/filter.d/suricata-sqli.conf <<'EOF'
# Alertas de las firmas propias de Suricata (sid 1000001-1000099) en fast.log:
# 11/29/2026-14:03:12.123456  [**] [1:1000001:4] SQLi - ... [**] [...] {TCP} 192.168.1.1:54321 -> 192.168.1.50:80
[Definition]
failregex = \[1:10000\d\d:\d+\] .* \{TCP\} <HOST>:\d+ ->
datepattern = ^%%m/%%d/%%Y-%%H:%%M:%%S
EOF

cat > /etc/fail2ban/filter.d/modsec-waf.conf <<'EOF'
# Denegaciones de ModSecurity (Apache o Nginx) reenviadas desde el WWW. Cubre el
# trafico HTTPS, que el IDS no puede inspeccionar. Apache agrega su propio
# [client ip:puerto] antes del de ModSecurity, por eso el segundo es opcional.
[Definition]
failregex = \[client <HOST>(?::\d+)?\] (?:\[client [^\]]+\] )?ModSecurity: Access denied
datepattern = ^%%Y-%%m-%%dT%%H:%%M:%%S
EOF

cat > /etc/fail2ban/action.d/fw-remoto.conf <<EOF
# Ordena el bloqueo en <fw_host> via SSH. El usuario $BAN_USER de ese equipo solo
# puede ejecutar "ban|unban <IPv4>" (comando forzado definido en ese equipo).
# El jail usa una instancia de esta accion por equipo (parametro fw_host).
[Definition]
actionban   = <ssh> ban <ip>
actionunban = <ssh> unban <ip>

[Init]
ban_user = $BAN_USER
ssh_key = $SSH_KEY
ssh = ssh -i <ssh_key> -o BatchMode=yes -o ConnectTimeout=5 -o StrictHostKeyChecking=accept-new <ban_user>@<fw_host>
EOF

cat > /etc/fail2ban/action.d/ids-aviso.conf <<EOF
# Notificacion de cada bloqueo: syslog (auth.alert) y mensaje en todas las terminales.
[Definition]
actionban   = logger -p auth.alert -t ids-fail2ban "Atacante <ip> bloqueado en <destinos> (jail <name>, <failures> alertas)"
              echo "*** ALERTA IDS: <ip> bloqueado en <destinos> por <name> ***" | wall
actionunban = logger -p auth.notice -t ids-fail2ban "Atacante <ip> desbloqueado en <destinos> (jail <name>)"

[Init]
destinos = $BLOQUEAR_EN
EOF

ACCIONES=""
for h in $BLOQUEAR_EN; do
	ACCIONES+="fw-remoto[fw_host=$h, actname=bloqueo-${h//./-}]"$'\n           '
done
ACCIONES+="ids-aviso"

cat > /etc/fail2ban/jail.d/ids.local <<EOF
# Una sola alerta alcanza para bloquear: las firmas son especificas de SQLi.
[suricata-sqli]
enabled  = true
backend  = auto
filter   = suricata-sqli
logpath  = /var/log/suricata/fast.log
maxretry = 1
bantime  = $BANTIME
ignoreip = $IGNORE_IPS
action   = $ACCIONES

[modsec-waf]
enabled  = true
backend  = auto
filter   = modsec-waf
logpath  = /var/log/remote/waf.log
maxretry = 1
bantime  = $BANTIME
ignoreip = $IGNORE_IPS
action   = $ACCIONES
EOF
fail2ban-client -t >/dev/null || die "fail2ban-client -t rechazo la configuracion"

echo "==> Firewall local (nftables)"
cat > /etc/nftables.conf <<EOF
#!/usr/sbin/nft -f
# Firewall local del sensor IDS: solo SSH desde administracion, syslog desde el
# WWW y PING. Suricata captura con AF_PACKET antes de que netfilter filtre, por
# lo que la politica drop no impide que el sensor vea el trafico del laboratorio.
# La salida queda abierta (SSH al firewall que bloquea, DNS, actualizaciones).
table inet ids_local
delete table inet ids_local
table inet ids_local {
	chain input {
		type filter hook input priority filter; policy drop;
		iif lo accept
		ct state invalid drop
		ct state established,related accept
		meta l4proto ipv6-icmp accept
		ip saddr $ADMIN_NET tcp dport 22 accept
		ip saddr $WWW_IP tcp dport 514 accept
		ip saddr { $ADMIN_NET, $LAB_NET } icmp type echo-request limit rate 5/second burst 10 packets accept
		limit rate 6/minute log prefix "FW-IDS IN DROP: "
	}
}
EOF
nft -c -f /etc/nftables.conf || die "nft rechazo /etc/nftables.conf"

echo "==> Activando servicios"
systemctl enable -q rsyslog nftables suricata fail2ban
systemctl restart rsyslog nftables suricata fail2ban
for _ in $(seq 10); do
	fail2ban-client ping >/dev/null 2>&1 && break
	sleep 1
done
fail2ban-client status || die "fail2ban no arranco (ver journalctl -u fail2ban)"

SENSOR_IP=$(ip -4 -o addr show dev "$SENSOR_IF" | awk '{print $4}' | cut -d/ -f1 | head -1)
cat <<EOF

Listo. Falta hacer fuera de este equipo:

 1) En cada equipo que bloquea ($BLOQUEAR_EN), ejecutar receptor-ids.sh
    con la clave del sensor y permitir SSH desde $SENSOR_IP en su firewall:
      sudo ./receptor-ids.sh "$(cat "$SSH_KEY.pub")"
    Probar desde aca (192.0.2.1 es una IP de documentacion):
      ssh -i $SSH_KEY $BAN_USER@<equipo> ban 192.0.2.1
      ssh -i $SSH_KEY $BAN_USER@<equipo> unban 192.0.2.1

 2) En el WWW, copiar www-rsyslog-waf.conf a /etc/rsyslog.d/ y reiniciar rsyslog.

 3) En VirtualBox, la placa de $SENSOR_IF debe tener modo promiscuo "Permitir todo".

Prueba desde el cliente atacante:
  curl "http://$WWW_IP/login.php?usuario=%27%20OR%20%271%27%3D%271%27%20%23&clave=x"
En el sensor:
  tail -f /var/log/suricata/fast.log
  fail2ban-client status suricata-sqli
  fail2ban-client set suricata-sqli unbanip <ip>     # desbloquear
EOF
