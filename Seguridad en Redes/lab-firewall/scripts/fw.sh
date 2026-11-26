#!/bin/bash
# Firewall: política DROP, NAT hacia internet y publicación de WWW.
set -euo pipefail

LAN_NET=192.168.1.0/24
LAN_IP=192.168.1.254
: "${DNS_IP:?}" "${PRX_IP:?}" "${WWW_IP:?}" "${WAN_IP:?}" "${WAN_GW:?}"

# Las interfaces se detectan por IP porque Docker no garantiza el orden eth0/eth1
if_by_ip() { ip -o -4 addr show | awk -v ip="$1/" 'index($4, ip)==1 {print $2; exit}'; }
LAN_IF=$(if_by_ip "$LAN_IP")
WAN_IF=$(if_by_ip "$WAN_IP")

if [ -z "$LAN_IF" ] || [ -z "$WAN_IF" ]; then
  echo "No se pudieron detectar las interfaces (LAN='$LAN_IF' WAN='$WAN_IF')" >&2
  exit 1
fi

# Salida a internet siempre por wan
ip route replace default via "$WAN_GW" dev "$WAN_IF"
echo "LAN=$LAN_IF  WAN=$WAN_IF  ip_forward=$(cat /proc/sys/net/ipv4/ip_forward)"

# --- limpiar ---
iptables -F
iptables -t nat -F
iptables -X

# --- políticas ---
iptables -P INPUT DROP
iptables -P FORWARD DROP
iptables -P OUTPUT ACCEPT

# --- INPUT (tráfico hacia el propio FW) ---
iptables -A INPUT -i lo -j ACCEPT
iptables -A INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
iptables -A INPUT -i "$LAN_IF" -p icmp --icmp-type echo-request -j ACCEPT
iptables -A INPUT -i "$LAN_IF" -p tcp --dport 22 -j ACCEPT # administración desde la LAN
iptables -A INPUT -i "$WAN_IF" -p tcp --dport 22 -j ACCEPT # bastión: el compose lo publica solo en 127.0.0.1

# --- FORWARD (tráfico que atraviesa el FW) ---
iptables -A FORWARD -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT

# DNS interno consulta a los forwarders de internet
iptables -A FORWARD -i "$LAN_IF" -o "$WAN_IF" -s "$DNS_IP" -p udp --dport 53 -j ACCEPT
iptables -A FORWARD -i "$LAN_IF" -o "$WAN_IF" -s "$DNS_IP" -p tcp --dport 53 -j ACCEPT

# El proxy es el único que navega (HTTP/HTTPS)
iptables -A FORWARD -i "$LAN_IF" -o "$WAN_IF" -s "$PRX_IP" -p tcp -m multiport --dports 80,443 -j ACCEPT

# Publicación de WWW desde afuera
iptables -A FORWARD -i "$WAN_IF" -o "$LAN_IF" -d "$WWW_IP" -p tcp --dport 80 -j ACCEPT

# Todo lo demás se descarta (ver contadores con: iptables -vnL FORWARD)
iptables -A FORWARD -j DROP

# --- NAT ---
iptables -t nat -A POSTROUTING -s "$LAN_NET" -o "$WAN_IF" -j MASQUERADE
iptables -t nat -A PREROUTING -i "$WAN_IF" -p tcp --dport 80 -j DNAT --to-destination "$WWW_IP:80"
# En Docker Desktop el tráfico publicado llega con origen en la VM de Docker, y la VM
# lo enmascara a la IP del bridge al cruzar intnet: WWW contestaría directo al bridge
# salteando el FW. Con SNAT a la IP LAN del FW la respuesta vuelve siempre por acá.
iptables -t nat -A POSTROUTING -o "$LAN_IF" -m conntrack --ctstate DNAT -j SNAT --to-source "$LAN_IP"

echo "Reglas aplicadas:"
iptables -vnL
iptables -t nat -vnL

exec sleep infinity
