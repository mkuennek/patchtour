#!/usr/bin/env bash
# Start one reader with a fresh copy of the selected review.
set -eu
umask 077
if [[ $# != 4 ]]; then
  echo 'Usage: setup.sh <run-id> <variant> <case> <port>' >&2
  exit 2
fi
id=$1 variant=$2 sample=$3 port=$4
for name in "$id" "$variant" "$sample"; do
  if [[ ! $name =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]]; then
    echo 'Use a single name starting with a letter or digit for each run, variant and case.' >&2
    exit 2
  fi
done
if [[ ! $port =~ ^[1-9][0-9]{0,4}$ ]] || (( port > 65535 )); then
  echo 'Choose a port from 1 to 65535.' >&2
  exit 2
fi

here=$(cd "$(dirname "$0")" && pwd)
workspace=$(cd "${PATCHTOUR_EVAL_DIR:-$here/../work/eval}" && pwd)
source_dir="$workspace/variants/$variant/sessions/$sample"
cli="$workspace/variants/$variant/patchtour/bin/patchtour.js"
session="$workspace/sessions/$id"
reader="$workspace/readers/$id"
questions="$workspace/questions/$sample-questions.md"
if [[ ! -f $questions ]]; then questions="$here/questions/$sample-questions.md"; fi
for input in "$cli" "$source_dir"/{diff.patch,skeleton.json,map.json} "$questions"; do
  if [[ ! -f $input ]]; then echo "Missing eval input: $input" >&2; exit 1; fi
done
mkdir -p "$workspace/sessions" "$workspace/readers"
# Reserve the ID before copying. Reusing an ID must never erase a previous reader's work.
mkdir "$session"
reader_created=false
launch_attempted=false
rollback() {
  if [[ $launch_attempted == true ]]; then
    node "$cli" stop "$session" >/dev/null 2>&1 || true
    if [[ -s "$session/server.log" ]]; then tail -n 10 "$session/server.log" >&2; fi
  fi
  rm -rf "$session"
  if [[ $reader_created == true ]]; then rmdir "$reader" || true; fi
}
trap rollback EXIT
mkdir "$reader"
reader_created=true
cp "$source_dir"/{diff.patch,skeleton.json,map.json} "$session/"
cp "$questions" "$session/reader-questions.md"
for item in code.json rounds.json verdicts.json media; do
  if [[ -e "$source_dir/$item" ]]; then cp -R "$source_dir/$item" "$session/"; fi
done
launch_attempted=true
PATCHTOUR_NO_OPEN=1 node "$cli" open "$session" --no-wait --port "$port" --force
printf '%s\t%s\n' "$id" "$variant" >> "$workspace/runs.tsv"
trap - EXIT
echo "Reader directory: $reader"
