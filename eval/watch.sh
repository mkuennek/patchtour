#!/usr/bin/env bash
# Stop completed readers' servers and release their comprehension questions.
set -eu
umask 077
if [[ $# != 1 || ! $1 =~ ^(0|[1-9][0-9]*)$ ]]; then
  echo 'Usage: watch.sh <seconds>' >&2
  exit 2
fi
here=$(cd "$(dirname "$0")" && pwd)
workspace=$(cd "${PATCHTOUR_EVAL_DIR:-$here/../work/eval}" && pwd)
touch "$workspace/runs.tsv"
end=$((SECONDS + $1))
while (( SECONDS < end )); do
  while IFS=$'\t' read -r id variant; do
    reader="$workspace/readers/$id"
    if [[ -f "$reader/EXPLORED" && ! -f "$reader/questions.md" ]]; then
      node "$workspace/variants/$variant/patchtour/bin/patchtour.js" stop "$workspace/sessions/$id"
      cp "$workspace/sessions/$id/reader-questions.md" "$reader/.questions.tmp"
      mv "$reader/.questions.tmp" "$reader/questions.md"
      echo "$(date +%T) $id explored; questions delivered"
    fi
  done < "$workspace/runs.tsv"
  sleep 3
done
