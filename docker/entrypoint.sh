#!/bin/sh
# Startet den Server mit der Benutzer-/Gruppen-ID aus PUID/PGID,
# damit die Dateien im Datenordner (z. B. Unraid appdata) die richtigen Rechte haben.
set -e

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DATA_DIR"
  chown -R "$PUID:$PGID" "$DATA_DIR"
  exec su-exec "$PUID:$PGID" "$@"
fi

exec "$@"
