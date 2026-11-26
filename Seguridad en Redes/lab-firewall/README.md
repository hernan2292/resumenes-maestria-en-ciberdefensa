# Laboratorio de red detrás de firewall (Debian 12 + docker compose)

```
                     Internet
                        │
               wan 172.30.0.0/24 (NAT de Docker)
                        │ 172.30.0.2
                    ┌───┴───┐  :8080 del host -> DNAT -> WWW:80
                    │  FW   │  iptables, política DROP, MASQUERADE
                    └───┬───┘
                        │ 192.168.1.254
  ───────────────── intnet 192.168.1.0/24 ─────────────────
   │          │           │           │           │
  CLI .1    DNS .10     PRX .20     WWW .50     RAD .60
           bind9       squid       nginx      FreeRADIUS
                                                  │ 10.99.0.1
                                     dbnet 10.99.0.0/24 (interna)
                                                  │ 10.99.0.2
                                                 DB  MariaDB
```

| Nodo | IP | Servicio | Qué hace |
|---|---|---|---|
| fw  | 192.168.1.254 / 172.30.0.2 | iptables | Gateway de la LAN, NAT de salida, publicación de WWW |
| dns | 192.168.1.10 | bind9 | Zona `lab.internal`, inversa, recursión con forwarders |
| prx | 192.168.1.20 | squid :3128 | Única salida HTTP/HTTPS de la LAN |
| www | 192.168.1.50 | nginx :80 | Web interna, publicada en `localhost:8080` |
| rad | 192.168.1.60 | FreeRADIUS :1812/1813 udp | Autenticación contra MariaDB |
| db  | 10.99.0.2 | MariaDB :3306 | Base `radius`, solo accesible desde RAD |
| cli | 192.168.1.1 | — | Cliente de pruebas (usa proxy por variables de entorno) |

## Política del firewall

| Origen | Destino | Permitido |
|---|---|---|
| DNS | internet :53 udp/tcp | Sí (forwarders) |
| PRX | internet :80, :443 | Sí |
| internet | WWW :80 (DNAT) | Sí |
| cualquier otro de la LAN | internet | **No** (DROP) |
| LAN | FW | Ping y SSH |
| PC local (127.0.0.1:2222) | FW :22 | Sí (bastión SSH) |

Tráfico dentro de la LAN (CLI → WWW, CLI → RAD, etc.) no pasa por el FW: es la misma subred.

## Uso

```bash
docker compose up -d --build
docker compose ps
./check.sh            # en Windows: desde WSL o Git Bash
```

Entrar a cada equipo:

```bash
docker compose exec fw  bash
docker compose exec dns bash
docker compose exec cli bash
```

## SSH con PAM contra RADIUS

fw, dns, prx, www, rad y cli corren sshd. PAM reenvía la contraseña a RAD (`pam_radius_auth`), que la valida contra MariaDB. Desde cli:

```bash
ssh hernan@www.lab.internal   # clave: lab123
```

Desde Windows se entra por el FW, publicado solo en `127.0.0.1:2222`:

```bash
ssh -p 2222 hernan@localhost                          # al FW
ssh -J hernan@localhost:2222 hernan@192.168.1.50      # a WWW, saltando por el FW
```

El usuario debe existir localmente en cada nodo porque sshd lo exige, pero no tiene contraseña local. Lo crea `scripts/ssh-radius.sh` a partir de `RAD_TEST_USER`. DB queda afuera: está aislada en `dbnet`.

## Comandos útiles por nodo

```bash
# FW
iptables -vnL FORWARD --line-numbers       # contadores de reglas (los DROP suben al bloquear)
iptables -t nat -vnL
tcpdump -ni any host 192.168.1.1           # ver tráfico de CLI

# DNS
named-checkconf && named-checkzone lab.internal /etc/bind/zones/db.lab.internal
dig @192.168.1.10 www.lab.internal

# PRX
tail -f /var/log/squid/access.log

# RAD
radtest hernan lab123 127.0.0.1 0 testing123
mariadb -h 10.99.0.2 -uradius -p radius -e 'select * from radcheck'

# CLI
curl -I https://deb.debian.org                    # sale por el proxy
curl -I --noproxy '*' http://deb.debian.org       # directo: bloqueado por el FW
radtest hernan lab123 192.168.1.60 0 lab-secret
```

## Diferencias con el diagrama original

- La interfaz `eth1` NAT (10.0.3.15) es la red `wan` de Docker; la 192.168.123.x de administración se reemplaza por `docker compose exec` y el puerto publicado.
- DB va en una red propia (`dbnet`) colgada de RAD, como en el diagrama.
- `intnet` no es `internal: true` porque eso impide enrutar a través del FW; se le desactiva el NAT de Docker para que la única salida sea el FW. Los contenedores tienen `NET_ADMIN`, así que alguien con root dentro podría cambiar su ruta: es un laboratorio, no un aislamiento de seguridad.
- No hay systemd: cada servicio corre en primer plano como proceso principal del contenedor.
- Credenciales de laboratorio en `.env`.

## Requisitos

Docker Engine 28+ o Docker Desktop reciente (por `gw_priority`). Para limpiar todo: `docker compose down -v`.
