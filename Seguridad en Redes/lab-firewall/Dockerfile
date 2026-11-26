# Imagen base Debian 12 con herramientas de red. Cada nodo agrega sus paquetes con PACKAGES.
FROM debian:12-slim

ARG PACKAGES=""
ENV DEBIAN_FRONTEND=noninteractive

# policy-rc.d evita que los postinst intenten arrancar servicios (no hay systemd)
RUN printf '#!/bin/sh\nexit 101\n' > /usr/sbin/policy-rc.d \
 && chmod +x /usr/sbin/policy-rc.d \
 && apt-get update \
 && apt-get install -y --no-install-recommends \
      bash ca-certificates curl dnsutils iproute2 iptables iputils-ping \
      netcat-openbsd procps tcpdump traceroute less nano       openssh-server openssh-client libpam-radius-auth \
      ${PACKAGES} \
 && update-alternatives --set iptables /usr/sbin/iptables-legacy \
 && update-alternatives --set ip6tables /usr/sbin/ip6tables-legacy \
 && rm -rf /var/lib/apt/lists/*
