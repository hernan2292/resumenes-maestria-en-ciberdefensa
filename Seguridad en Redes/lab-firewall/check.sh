#!/bin/bash
# Verifica la topología completa desde el host: ./check.sh
set -u
cd "$(dirname "$0")"

pass=0; fail=0
x() { docker compose exec -T "$@" 2>&1; }

check() { # check "<descripción>" <esperado: ok|fail> <servicio> <comando...>
  local desc=$1 expect=$2 svc=$3; shift 3
  if x "$svc" bash -c "$*" >/dev/null; then got=ok; else got=fail; fi
  if [ "$got" = "$expect" ]; then
    printf '  \e[32mOK\e[0m    %-58s\n' "$desc"; pass=$((pass+1))
  else
    printf '  \e[31mFALLA\e[0m %-58s (esperado %s)\n' "$desc" "$expect"; fail=$((fail+1))
  fi
}

declare -A IP=([fw]=192.168.1.254 [dns]=192.168.1.10 [prx]=192.168.1.20 [www]=192.168.1.50 [rad]=192.168.1.60 [cli]=192.168.1.1 [db]=10.99.0.2)

echo "== Direccionamiento =="
for n in "${!IP[@]}"; do
  check "$n tiene ${IP[$n]}" ok "$n" "ip -4 -o addr | grep -q ' ${IP[$n]}/'"
done

echo "== Rutas (gateway = FW) =="
for n in dns prx www rad cli; do
  check "$n: default via 192.168.1.254" ok "$n" "ip route show default | grep -q 'via 192.168.1.254'"
done
check "fw: ip_forward=1" ok fw "grep -q 1 /proc/sys/net/ipv4/ip_forward"
check "fw: MASQUERADE configurado" ok fw "iptables -t nat -S POSTROUTING | grep -q MASQUERADE"

echo "== DNS =="
check "cli resuelve www.lab.internal -> .50" ok cli "dig +short www.lab.internal | grep -qx 192.168.1.50"
check "cli resuelve inversa 192.168.1.60"     ok cli "dig +short -x 192.168.1.60 | grep -qx rad.lab.internal."
check "cli resuelve debian.org (recursión)"   ok cli "dig +short debian.org | grep -q ."

echo "== Política de salida =="
check "cli -> internet vía PRX"               ok   cli "curl -sf -m 10 -o /dev/null https://deb.debian.org"
check "cli -> internet directo (bloqueado)"   fail cli "curl -sf -m 5 --noproxy '*' -o /dev/null http://deb.debian.org"
check "www -> internet directo (bloqueado)"   fail www "curl -sf -m 5 -o /dev/null http://deb.debian.org"
check "prx -> internet directo"               ok   prx "curl -sf -m 10 -o /dev/null http://deb.debian.org"

echo "== Servicios =="
check "cli -> www:80"                         ok cli "curl -sf -m 5 --noproxy '*' http://www.lab.internal/healthz"
check "cli -> db (no alcanzable)"             fail cli "nc -z -w 3 10.99.0.2 3306"
check "rad -> db:3306"                        ok rad "nc -z -w 3 10.99.0.2 3306"
env_get() { grep -E "^$1=" .env | cut -d= -f2-; }
RU=$(env_get RAD_TEST_USER); RP=$(env_get RAD_TEST_PASS)
check "RADIUS Access-Accept para $RU" ok cli \
  "radtest '$RU' '$RP' 192.168.1.60 0 \"\$RADIUS_SECRET\" | grep -q Access-Accept"
check "RADIUS Access-Reject con clave errónea" ok cli \
  "radtest '$RU' 'mala' 192.168.1.60 0 \"\$RADIUS_SECRET\" | grep -q Access-Reject"

echo "== SSH con PAM contra RADIUS =="
ssh_cmd() { echo "sshpass -p '$1' ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=8 '$RU@$2' true"; }
for n in fw dns prx www rad cli; do
  check "$RU entra por SSH a $n" ok cli "$(ssh_cmd "$RP" "$n.lab.internal")"
done
check "SSH con clave errónea (rechazado)" fail cli "$(ssh_cmd mala www.lab.internal)"

echo "== Publicación =="
port=$(grep -E '^WWW_PUBLIC_PORT=' .env | cut -d= -f2); port=${port:-8080}
if curl -sf -m 5 "http://localhost:$port/healthz" >/dev/null; then
  printf '  \e[32mOK\e[0m    %-58s\n' "host -> localhost:$port -> FW (DNAT) -> www"; pass=$((pass+1))
else
  printf '  \e[31mFALLA\e[0m %-58s\n' "host -> localhost:$port -> FW (DNAT) -> www"; fail=$((fail+1))
fi

ssh_port=$(grep -E '^SSH_PUBLIC_PORT=' .env | cut -d= -f2); ssh_port=${ssh_port:-2222}
if timeout 5 bash -c "exec 3<>/dev/tcp/127.0.0.1/$ssh_port && head -c 4 <&3" | grep -q SSH; then
  printf '  \e[32mOK\e[0m    %-58s
' "host -> 127.0.0.1:$ssh_port -> FW SSH"; pass=$((pass+1))
else
  printf '  \e[31mFALLA\e[0m %-58s
' "host -> 127.0.0.1:$ssh_port -> FW SSH"; fail=$((fail+1))
fi

echo
echo "Resultado: $pass OK, $fail fallas"
[ "$fail" -eq 0 ]
