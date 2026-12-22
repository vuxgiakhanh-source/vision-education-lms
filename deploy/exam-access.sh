#!/bin/sh
# Run under podman unshare with the exam volume mount point and nginx UID.
set -eu
root=$1
worker=$2
test -d "$root" && test ! -L "$root"
test "$worker" -gt 0
# Only traverse the volume root. Default masks follow mkdir(0750) and open(0666).
setfacl -m "u:$worker:--x,d:u:$worker:r-x,d:o::---" "$root"
for owner in "$root"/[0-9]*;do
 [ -d "$owner" ] && [ ! -L "$owner" ] || continue
 case "${owner##*/}" in *[!0-9]*) continue;; esac
 setfacl -m "u:$worker:--x,d:u:$worker:r-x,d:o::---" "$owner"
 find "$owner" -type f -name '*.pdf' -exec setfacl -m "u:$worker:r--" {} +
done
