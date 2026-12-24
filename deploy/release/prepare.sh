#!/usr/bin/env bash
# Chạy trên VPS: dựng ảnh và tạo sẵn container mới, hệ thống đang phục vụ không bị ảnh hưởng.
set -Eeuo pipefail
number=${1:?Thiếu số bản phát hành}
cd ~/vision-lms-live
d=releases/rt$number
(cd "$d" && sha256sum -c source.sha256)
rm -rf "$d/backend" "$d/frontend"
tar -xzf "$d/source.tgz" -C "$d"

api=localhost/vlms-live-api:rt$number
web=localhost/vlms-live-web:rt$number
podman build --format docker -t "$api" -f "$d/backend/Containerfile" "$d/backend"
podman build --format docker -t "$web" -f "$d/frontend/Containerfile" "$d/frontend"
podman run --rm --entrypoint cat "$web" /app/.next/BUILD_ID > "$d/revision"
test -s "$d/revision"
podman run --rm --network vlms-live-net --env-file api.env "$api" alembic heads | cut -d' ' -f1 > "$d/schema"
test "$(wc -l < "$d/schema")" = 1

for role in api sweeper web; do
  image=$api
  test "$role" != web || image=$web
  ! podman container exists "rt$number-new-$role" || podman rm "rt$number-new-$role"
  podman container clone "vlms-live-$role" "rt$number-new-$role" "$image" > /dev/null
  test "$(podman inspect "rt$number-new-$role" --format '{{.State.Status}}')" = created
done
echo "rt$number sẵn sàng: build $(cat "$d/revision"), schema $(cat "$d/schema")"
