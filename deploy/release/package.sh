#!/usr/bin/env bash
# Đóng gói một commit và đưa lên VPS. Chưa đụng tới hệ thống đang chạy.
#   SSH_HOST=user@host SSH_KEY=/duong/dan/khoa deploy/release/package.sh 68 [commit]
set -Eeuo pipefail
number=${1:?Thiếu số bản phát hành, ví dụ 68}
[[ $number =~ ^[1-9][0-9]*$ ]] || { echo "Số bản phải là số nguyên dương" >&2; exit 1; }
: "${SSH_HOST:?}" "${SSH_KEY:?}"
cd "$(git rev-parse --show-toplevel)"
commit=$(git rev-parse --verify "${2:-HEAD}^{commit}")
git fetch -q origin main
# Chỉ phát hành mã đã có trên main, là mã CI đã chạy.
git merge-base --is-ancestor "$commit" origin/main || { echo "Commit $commit chưa có trên origin/main" >&2; exit 1; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git archive --format=tar.gz -o "$work/source.tgz" "$commit" backend frontend
git show "$commit:deploy/release/prepare.sh" > "$work/prepare.sh"
git show "$commit:deploy/release/release.sh" > "$work/release.sh"
echo "$commit" > "$work/commit"
(cd "$work" && sha256sum source.tgz commit prepare.sh release.sh > source.sha256)

remote="vision-lms-live/releases/rt$number"
run() { ssh -i "$SSH_KEY" -o BatchMode=yes "$SSH_HOST" "$@"; }
# shellcheck disable=SC2029 # Đường dẫn được điền sẵn ở máy này.
run "test ! -e '$remote' && mkdir -p '$remote'"
tar -C "$work" -cf - . | run "tar -xf - -C '$remote'"
run "bash '$remote/prepare.sh' $number"
echo "Đã chuẩn bị rt$number từ $commit. Phát hành bằng:"
echo "  ssh ... 'EXPECTED_COMMIT=$commit bash $remote/release.sh $number'"
