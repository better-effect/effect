#!/bin/sh
from=$1
to=$2
shift 2
part="$to.clone"

[ ! -e "$part" ] || rm -rf "$part" || exit 1
count=$#
old=
while [ "$count" -gt 0 ]; do
  path=$1
  shift
  count=$((count - 1))
  case $path in
    */*) parent="$to/${path%/*}" ;;
    *) parent=$to ;;
  esac
  [ -d "$parent" ] || continue
  [ ! -e "$to/$path" ] || old=1
  [ "$path" = node_modules ] || set -- "$@" "$path"
done
if [ -n "$old" ]; then
  (cd "$to" && rm -rf node_modules "$@") || exit 1
fi
if [ "$#" -gt 0 ]; then
  for path in "$@"; do [ -e "$from/$path" ] || exit 1; done
  export COPYFILE_DISABLE=1
  printf '%s\n' "$@" | tar -cf - -C "$from" -T - | tar -xf - -C "$to" || exit 1
fi
/bin/cp -c -R "$from/node_modules" "$part" && mv "$part" "$to/node_modules" && exit 0
[ ! -e "$part" ] || rm -rf "$part"
exit 1
