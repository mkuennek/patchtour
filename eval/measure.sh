#!/usr/bin/env bash
# Count words and controls on the first screens of an already running review.
set -eu
if (( $# < 2 )); then echo 'Usage: measure.sh <label> <port>...' >&2; exit 2; fi
here=$(cd "$(dirname "$0")" && pwd)
label=$1
shift
ab() { agent-browser --session "patchtour-measure-$$" "$@"; }
trap 'ab close >/dev/null 2>&1 || true' EXIT
ab set viewport 1440 900 >/dev/null
ab set media light >/dev/null
measure() {
  local result
  result=$(ab eval --stdin < "$here/words.js")
  result=$(node -p 'JSON.parse(process.argv[1])' "$result")
  echo "$label $port $1 $result"
}
for port in "$@"; do
  ab open "http://127.0.0.1:$port/" >/dev/null; sleep 2
  measure overview-plain
  ab press n >/dev/null; sleep 1.5
  measure step1-plain
  ab press d >/dev/null; sleep 1.5
  measure step1-code
  ab press d >/dev/null
done
