#!/usr/bin/env bash
# Chạy trên VPS sau prepare.sh: chặn khi có người đang dùng, sao lưu, đổi container, tự kiểm và tự quay lại nếu hỏng.
#   EXPECTED_COMMIT=<sha> bash releases/rt68/release.sh 68
# Khi bản mới có migration, thêm ALLOW_MIGRATION=1 sau khi đã chắc mã cũ vẫn chạy được trên schema mới:
# lúc quay lại chỉ đổi container, không hạ schema.
set -Eeuo pipefail
number=${1:?Thiếu số bản phát hành}
: "${EXPECTED_COMMIT:?}"
url=${PUBLIC_URL:-https://visionedu.duckdns.org}
cd ~/vision-lms-live
umask 077
exec 9>> attendance-release.lock
flock -w 30 9
exec 8>> deploy.lock
flock -w 15 8
d=releases/rt$number
suffix=pre-rt$number
roles=(api sweeper web)

# Dấu $ trong nháy đơn là biến bên trong container MySQL.
# shellcheck disable=SC2016
query() { podman exec -i vlms-live-db sh -ec 'test "$MYSQL_DATABASE" = vision_lms; MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot -N "$MYSQL_DATABASE"' <<< "$1"; }
status() { podman inspect "$1" --format '{{.State.Status}}'; }
idle() {
  test "$(query "select (select count(*) from exam_attempts where status='in_progress') + (select count(*) from practice_attempts where status='in_progress')")" = 0 \
    || { echo "Đang có người làm bài, dừng phát hành" >&2; return 1; }
  test "$(query 'select count(*) from admin_activity where seen >= utc_timestamp() + interval 7 hour - interval 120 second')" = 0 \
    || { echo "Có người vừa dùng trong 2 phút qua, dừng phát hành" >&2; return 1; }
}

idle
(cd "$d" && sha256sum -c source.sha256)
test "$(cat "$d/commit")" = "$EXPECTED_COMMIT"
schema=$(query 'select version_num from alembic_version')
target=$(cat "$d/schema")
if test "$schema" != "$target" && test "${ALLOW_MIGRATION:-}" != 1; then
  echo "Bản này đổi schema $schema -> $target. Kiểm tra tương thích rồi chạy lại với ALLOW_MIGRATION=1" >&2
  exit 1
fi
for role in "${roles[@]}"; do
  test "$(status "vlms-live-$role")" = running
  test "$(status "rt$number-new-$role")" = created
  ! podman container exists "vlms-live-$role-$suffix" || { echo "rt$number đã phát hành trước đó" >&2; exit 1; }
done

backup="backups/$suffix-$(date -u +%Y%m%dT%H%M%SZ)"
# shellcheck disable=SC2016
podman exec vlms-live-db sh -ec 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -uroot --single-transaction --no-tablespaces --set-gtid-purged=OFF --hex-blob "$MYSQL_DATABASE"' | gzip > "$backup.sql.gz"
podman exec -w /data/exam-sources vlms-live-api tar --exclude=./.changes --exclude='*.lock' -czf - . > "$backup.files.tar.gz"
gzip -dc "$backup.sql.gz" | tail -1 | grep -q '^-- Dump completed'
tar -tzf "$backup.files.tar.gz" > /dev/null
sha256sum "$backup.sql.gz" "$backup.files.tar.gz" > "$backup.sha256"
echo "$backup" > "$d/production-backup-path"
echo "Đã sao lưu: ~/vision-lms-live/$backup.*"

ready() {
  for _ in {1..60}; do
    if podman exec vlms-live-nginx wget -qO /dev/null http://vlms-live-api:8000/health/ready 2> /dev/null \
      && podman exec vlms-live-nginx wget -qO /dev/null http://vlms-live-web:5173/login 2> /dev/null; then return 0; fi
    sleep 1
  done
  return 1
}
reload_nginx() {
  # Container mới có IP mới, Nginx cần nạp lại để trỏ đúng.
  podman exec vlms-live-nginx nginx -t && podman exec vlms-live-nginx nginx -s reload && sleep 2
}
rollback() {
  trap - ERR INT TERM
  set +e
  echo "rt$number không đạt, quay lại bản trước (giữ nguyên schema)" >&2
  for role in sweeper api web; do
    name=vlms-live-$role
    if podman container exists "$name-$suffix"; then
      if podman container exists "$name"; then
        podman stop -t 10 "$name"
        podman rename "$name" "$name-failed-rt$number"
      fi
      podman rename "$name-$suffix" "$name"
    fi
    podman start "$name" 8>&- 9>&-
  done
  ready && reload_nginx
  curl -fsS --max-time 10 "$url/api/health/ready" && echo " đã quay lại bản trước" >&2
  exit 1
}

idle
trap rollback ERR INT TERM
podman stop -t 20 vlms-live-sweeper vlms-live-api vlms-live-web > /dev/null
if test "$schema" != "$target"; then
  podman run --rm --network vlms-live-net --env-file api.env "localhost/vlms-live-api:rt$number" alembic upgrade head
  test "$(query 'select version_num from alembic_version')" = "$target"
fi
for role in "${roles[@]}"; do
  podman rename "vlms-live-$role" "vlms-live-$role-$suffix"
  podman rename "rt$number-new-$role" "vlms-live-$role"
done
podman start vlms-live-api vlms-live-sweeper vlms-live-web 8>&- 9>&- > /dev/null
ready
reload_nginx

build=$(cat "$d/revision")
for page in login change-password teacher-dashboard teacher-classes teacher-schedule teacher-exams teacher-students \
  teacher-finance teacher-archive teacher-materials student-dashboard student-schedule student-exams student-practice \
  admin admin/online admin/operations admin/accounts admin/journal admin/monitor admin/settings admin/archive; do
  curl -fsS --retry 2 --max-time 12 "$url/$page" -o "$d/smoke.html"
  grep -qF "$build" "$d/smoke.html"
done
curl -fsS --max-time 10 "$url/api/health/ready"
# API phải đứng sau Nginx đúng đường và chặn người chưa đăng nhập.
for path in admin/operations admin/accounts teacher/access teacher/archive/students teacher/finance/payroll student/practice/categories; do
  test "$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$url/api/$path")" = 401
done
test "$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$url/api/docs")" = 404
headers=$(curl -sSI --max-time 10 "$url/login")
for name in strict-transport-security x-content-type-options x-frame-options referrer-policy permissions-policy; do
  grep -qi "^$name:" <<< "$headers"
done
test "$(status vlms-live-sweeper)" = running
test "$(podman exec vlms-live-api stat -c '%d:%i' /data/exam-sources/.changes)" = "$(podman exec vlms-live-sweeper stat -c '%d:%i' /data/exam-sources/.changes)"
trap - ERR INT TERM
echo " rt$number đang chạy, build $build"
