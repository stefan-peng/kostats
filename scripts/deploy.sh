#!/usr/bin/env bash
# Install or refresh the login service from this checkout.
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
root=$(pwd -P)
units=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user

uv sync --locked
npm ci --include=dev --prefer-offline --no-audit --no-fund --prefix frontend
.venv/bin/build-frontend

mkdir -p "$units"
cat > "$units/kostats.service" <<EOF
[Unit]
Description=KoStats reading dashboard

[Service]
Type=exec
WorkingDirectory=$root
ExecStart="$root/.venv/bin/python" -m backend.app.prod
Restart=on-failure
RestartSec=10s

[Install]
WantedBy=default.target
EOF

systemctl --user daemon-reload
systemctl --user enable kostats.service
systemctl --user restart kostats.service
