# /etc/sysconfig/iptables-ipv4.d/firewall.sh - Firewall local del IDS (192.168.1.70)
# Lo carga /etc/init.d/iptables al iniciar (los *.sh de este directorio se "sourcean").
# Politica: denegar todo por defecto y permitir solo
#   - los servicios provistos por este host (TCP_SERVICES; el IDS no publica ninguno),
#   - administracion por SSH desde la red de administracion (eth1),
#   - PING (ICMP echo) desde las redes del laboratorio.
# Nota: Snort captura con libpcap antes de que netfilter filtre, por lo que
# la politica DROP no impide que el sensor vea el trafico de eth0.

iptables=${iptables:-/sbin/iptables}

ADMIN_IF=eth1
ADMIN_NET=192.168.56.0/24
LAB_NET=192.168.1.0/24
DNS_SERVER=192.168.1.10
TCP_SERVICES=""

$iptables -F
$iptables -X
$iptables -P INPUT DROP
$iptables -P FORWARD DROP
$iptables -P OUTPUT DROP

# Trafico local (Postfix, syslog, etc.) y conexiones ya permitidas
$iptables -A INPUT  -i lo -j ACCEPT
$iptables -A OUTPUT -o lo -j ACCEPT
$iptables -A INPUT  -m state --state INVALID -j DROP
$iptables -A INPUT  -m state --state ESTABLISHED,RELATED -j ACCEPT
$iptables -A OUTPUT -m state --state ESTABLISHED,RELATED -j ACCEPT

# Administracion via SSH, solo desde la red de administracion
$iptables -A INPUT -i $ADMIN_IF -s $ADMIN_NET -p tcp --dport 22 -m state --state NEW -j ACCEPT

# Servicios provistos por el host
for port in $TCP_SERVICES; do
	$iptables -A INPUT -p tcp --dport $port -m state --state NEW -j ACCEPT
done

# PING entrante (limitado contra floods) y saliente para diagnostico
$iptables -A INPUT  -s $ADMIN_NET -p icmp --icmp-type echo-request -m limit --limit 5/s --limit-burst 10 -j ACCEPT
$iptables -A INPUT  -s $LAB_NET   -p icmp --icmp-type echo-request -m limit --limit 5/s --limit-burst 10 -j ACCEPT
$iptables -A OUTPUT -p icmp --icmp-type echo-request -j ACCEPT

# Consultas DNS al servidor del laboratorio (resolver de /etc/resolv.conf)
$iptables -A OUTPUT -d $DNS_SERVER -p udp --dport 53 -j ACCEPT

# Registro de lo descartado (kern.warning -> /var/log/kernel/warnings)
$iptables -A INPUT  -m limit --limit 6/min -j LOG --log-prefix "FW-IDS IN DROP: "
$iptables -A OUTPUT -m limit --limit 6/min -j LOG --log-prefix "FW-IDS OUT DROP: "
