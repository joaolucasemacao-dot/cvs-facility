#!/usr/bin/env bash
# Serviço de voz da CVS Facility (Kokoro) — Mac/Linux. Ctrl+C para encerrar.
set -e
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
  echo "Preparando o serviço de voz pela primeira vez..."
  python3 -m venv .venv
fi
.venv/bin/python -m pip install --disable-pip-version-check -q -r requirements.txt
exec .venv/bin/python servidor_voz.py
