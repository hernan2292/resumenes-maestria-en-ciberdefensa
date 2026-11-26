#!/bin/bash
# FreeRADIUS: espera a la DB, carga el esquema la primera vez y arranca en primer plano.
set -euo pipefail

: "${DB_HOST:?}" "${DB_PASS:?}" "${RAD_TEST_USER:?}" "${RAD_TEST_PASS:?}"
export MYSQL_PWD="$DB_PASS"
SQL=(mariadb -h "$DB_HOST" -uradius radius)
FR=/etc/freeradius/3.0

echo "Esperando a la base en $DB_HOST..."
for i in $(seq 1 60); do
  if "${SQL[@]}" -e 'SELECT 1' >/dev/null 2>&1; then break; fi
  if [ "$i" -eq 60 ]; then echo "La base no responde" >&2; exit 1; fi
  sleep 2
done

if ! "${SQL[@]}" -e 'SELECT 1 FROM radcheck LIMIT 1' >/dev/null 2>&1; then
  echo "Cargando esquema de FreeRADIUS"
  "${SQL[@]}" < "$FR/mods-config/sql/main/mysql/schema.sql"
fi

# Usuario de prueba (idempotente)
"${SQL[@]}" <<SQL
DELETE FROM radcheck WHERE username='${RAD_TEST_USER}';
INSERT INTO radcheck (username, attribute, op, value)
VALUES ('${RAD_TEST_USER}', 'Cleartext-Password', ':=', '${RAD_TEST_PASS}');
SQL

install -m 640 -o freerad -g freerad /lab/rad/clients.conf "$FR/clients.conf"
install -m 640 -o freerad -g freerad /lab/rad/sql "$FR/mods-available/sql"
ln -sf ../mods-available/sql "$FR/mods-enabled/sql"

freeradius -C -l stdout   # valida la configuración antes de arrancar

# RAD_DEBUG=1 en .env arranca en modo depuración (equivale a freeradius -X).
# La traza se ve con: docker compose logs -f rad
if [ -n "${RAD_DEBUG:-}" ]; then exec freeradius -X; fi
exec freeradius -f -l stdout
