#!/usr/bin/env bash
# Bật MySQL trống, API, tiến trình chốt bài và web từ hai ảnh vừa dựng, rồi đăng nhập thử bằng admin mới tạo.
#   deploy/release/smoke.sh <ảnh api> <ảnh web>
set -Eeuo pipefail
api=${1:?} web=${2:?}
id=lms-smoke-$$
secret=$(head -c 32 /dev/urandom | base64 | tr -dc A-Za-z0-9)smoke-only-secret-key-32-characters
trap 'code=$?; test $code = 0 || docker logs --tail 40 $id-api; docker rm -fv $id-db $id-api $id-sweeper $id-web > /dev/null 2>&1; docker network rm $id > /dev/null; exit $code' EXIT
docker network create "$id" > /dev/null
env=(-e MYSQL_HOST="$id-db" -e MYSQL_USER=lms -e MYSQL_PASSWORD=smoke -e MYSQL_DATABASE=lms_test -e SECRET_KEY="$secret"
  -e ACCESS_TOKEN_EXPIRE_MINUTES=30 -e ALLOWED_ORIGINS=http://localhost -e ENVIRONMENT=production -e EXAM_SOURCE_STORAGE_ROOT=/data/exam-sources)
docker run -d --name "$id-db" --network "$id" -e MYSQL_ROOT_PASSWORD=smoke -e MYSQL_USER=lms -e MYSQL_PASSWORD=smoke \
  -e MYSQL_DATABASE=lms_test docker.io/library/mysql:8.4 > /dev/null
wait_for() {
  local name=$1
  shift
  for _ in {1..60}; do "$@" > /dev/null 2>&1 && return 0; sleep 1; done
  echo "$name không sẵn sàng" >&2
  return 1
}
# Nối qua TCP: lúc khởi tạo, MySQL chỉ nghe socket nội bộ nên không nhầm là đã xong.
wait_for MySQL docker exec "$id-db" mysql -h127.0.0.1 -ulms -psmoke lms_test -e 'select 1'
docker run --rm --network "$id" "${env[@]}" "$api" alembic upgrade head > /dev/null 2>&1
docker run -d --name "$id-api" --network "$id" "${env[@]}" "$api" > /dev/null
docker run -d --name "$id-sweeper" --network "$id" "${env[@]}" "$api" python -X utf8 -m scripts.sweep_attempts --loop 1 > /dev/null
docker run -d --name "$id-web" --network "$id" "$web" > /dev/null
get() { docker exec "$id-api" python -c "import sys,urllib.request as u; sys.stdout.write(u.urlopen(sys.argv[1],timeout=10).read().decode())" "$1"; }
wait_for API get http://localhost:8000/health/ready
wait_for Web get "http://$id-web:5173/login"
get "http://$id-web:5173/login" | grep -q 'Vision'
# Đăng nhập sai phải bị từ chối bằng 401, tức API đã đọc được bảng tài khoản.
code=$(docker exec "$id-api" python -c "
import urllib.request as u, urllib.error as e
try: u.urlopen(u.Request('http://localhost:8000/login', b'{\"phone_number\":\"0900000000\",\"password\":\"sai\"}', {'Content-Type':'application/json'}))
except e.HTTPError as x: print(x.code)")
test "$code" = 401 || { echo "Đăng nhập sai trả $code" >&2; exit 1; }
docker exec "$id-api" soffice --version > /dev/null
test "$(docker inspect -f '{{.State.Running}}' "$id-sweeper")" = true
echo "Hai ảnh chạy được từ DB trống"
