#!/bin/bash
# MariaDB: inicializa la base "radius" la primera vez y luego corre en primer plano.
set -euo pipefail

: "${DB_PASS:?}"
SOCK=/run/mysqld/mysqld.sock

mkdir -p /run/mysqld /var/lib/mysql
chown mysql:mysql /run/mysqld /var/lib/mysql

if [ ! -d /var/lib/mysql/mysql ]; then
  mariadb-install-db --user=mysql --datadir=/var/lib/mysql --skip-test-db >/dev/null
fi

if [ ! -f /var/lib/mysql/.lab-initialized ]; then
  echo "Primera ejecución: creando base y usuario de RADIUS"
  mariadbd --user=mysql --skip-networking --socket="$SOCK" &
  pid=$!

  for _ in $(seq 1 60); do
    mariadb-admin --socket="$SOCK" ping --silent && break
    sleep 1
  done

  mariadb --socket="$SOCK" <<SQL
CREATE DATABASE IF NOT EXISTS radius CHARACTER SET utf8mb4;
CREATE USER IF NOT EXISTS 'radius'@'10.99.0.1' IDENTIFIED BY '${DB_PASS}';
ALTER USER 'radius'@'10.99.0.1' IDENTIFIED BY '${DB_PASS}';
GRANT ALL PRIVILEGES ON radius.* TO 'radius'@'10.99.0.1';
FLUSH PRIVILEGES;
SQL

  mariadb-admin --socket="$SOCK" shutdown
  wait "$pid" || true
  touch /var/lib/mysql/.lab-initialized
fi

exec mariadbd --user=mysql
