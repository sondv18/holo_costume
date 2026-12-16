#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Cài HOLO Costume lên VPS Ubuntu/Debian (Docker + Caddy HTTPS). Chạy bằng quyền root:
#   curl -fsSL https://raw.githubusercontent.com/sondv18/holo_costume/main/deploy/install.sh -o install.sh
#   sudo bash install.sh
set -euo pipefail

DIR=/opt/costume-holoai
RAW=https://raw.githubusercontent.com/sondv18/holo_costume/main/deploy

if [ "$(id -u)" -ne 0 ]; then echo "Hãy chạy bằng quyền root: sudo bash install.sh"; exit 1; fi

if ! command -v docker >/dev/null 2>&1; then
  echo ">> Cài Docker..."
  curl -fsSL https://get.docker.com | sh
fi

mkdir -p "$DIR" && cd "$DIR"
if [ ! -f .env ]; then
  read -rp "Tên miền dùng cho HOLO Costume (đã trỏ bản ghi A về IP máy này), vd. thuedo.cuahang.vn: " DOMAIN
  DOMAIN=$(echo "$DOMAIN" | sed -E 's#^https?://##; s#/.*$##' | tr 'A-Z' 'a-z')
  [ -n "$DOMAIN" ] || { echo "Chưa nhập tên miền"; exit 1; }
  printf 'CO_DOMAIN=%s\nPOS_VERSION=2\nTZ=Asia/Ho_Chi_Minh\n' "$DOMAIN" > .env
fi
curl -fsSL "$RAW/docker-compose.yml" -o docker-compose.yml
curl -fsSL "$RAW/Caddyfile" -o Caddyfile
mkdir -p data backup-ext caddy-data caddy-config
chown -R 1000:1000 data backup-ext   # tiến trình POS chạy bằng user 'node' (uid 1000) trong container

docker compose pull
docker compose up -d

DOMAIN=$(grep '^CO_DOMAIN=' .env | cut -d= -f2)
echo
echo "Đang khởi động. Sau khoảng 1 phút mở: https://$DOMAIN"
for i in $(seq 1 30); do
  T=$(cat data/setup-token.txt 2>/dev/null || true)
  [ -n "$T" ] && break
  sleep 2
done
if [ -n "${T:-}" ]; then
  echo "Mã khởi tạo cửa hàng lần đầu: $T"
  echo "(Xem lại bằng lệnh: cat $DIR/data/setup-token.txt — file tự xóa sau khi khởi tạo xong)"
fi
