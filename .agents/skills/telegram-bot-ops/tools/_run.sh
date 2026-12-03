#!/usr/bin/env bash
# Compose a telegram-bot-ops script and hand it to ego-browser.
#
# ego-browser nodejs reads the program from stdin (a file path is treated as
# code), and the script cannot read the shell environment, so the runner
# template-substitutes the parameters into the program text here.
#
#   _run.sh <body.mjs> [key=value ...]
#
# Recognised keys: space, bot, image, mode, displayName, username,
#                  replyWaitMs, uploadWaitMs, photoWaitMs, keep (0|1), dryRun (0|1),
#                  confirm (0|1)
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BODY_SCRIPT="${1:?usage: _run.sh <body.mjs> [key=value ...]}"
shift

space="telegram-bot-ops"
bot=""
image=""
mode=""
displayName=""
username=""
replyWaitMs=2500
uploadWaitMs=3000
photoWaitMs=5000
keep=0
dryRun=0
confirm=0

for kv in "$@"; do
  key="${kv%%=*}"; value="${kv#*=}"
  case "$key" in
    space) space="$value" ;;
    bot) bot="$value" ;;
    image) image="$value" ;;
    mode) mode="$value" ;;
    displayName) displayName="$value" ;;
    username) username="$value" ;;
    replyWaitMs) replyWaitMs="$value" ;;
    uploadWaitMs) uploadWaitMs="$value" ;;
    photoWaitMs) photoWaitMs="$value" ;;
    keep) keep="$value" ;;
    confirm) confirm="$value" ;;
    dryRun) dryRun="$value" ;;
    *) echo "_run.sh: unknown key '$key'" >&2; exit 2 ;;
  esac
done

if ! command -v ego-browser >/dev/null 2>&1; then
  echo "_run.sh: ego-browser not found (see the ego-browser skill: references/install.md)" >&2
  exit 127
fi

composed="$(mktemp "${TMPDIR:-/tmp}/tgbotops.XXXXXX.mjs")"
trap 'rm -f "$composed"' EXIT

python3 - "$SKILL_DIR/lib/_helpers.mjs" "$BODY_SCRIPT" \
  "spaceName=$space" "botHandle=$bot" "imagePath=$image" "mode=$mode" \
  "displayName=$displayName" "username=$username" \
  "replyWaitMs=$replyWaitMs" "uploadWaitMs=$uploadWaitMs" "photoWaitMs=$photoWaitMs" \
  "keepSpace=$keep" "confirm=$confirm" <<'PY' > "$composed"
import json
import sys

helpers, body = sys.argv[1], sys.argv[2]
cfg = {}
for kv in sys.argv[3:]:
    key, _, value = kv.partition("=")
    if key in ("replyWaitMs", "uploadWaitMs", "photoWaitMs"):
        value = int(value)
    elif key in ("keepSpace", "confirm"):
        value = value == "1"
    cfg[key] = value

source = open(helpers, encoding="utf-8").read() + "\n" + open(body, encoding="utf-8").read()
sys.stdout.write(source.replace("__TG_BOT_CFG__", json.dumps(cfg, ensure_ascii=False)))
PY

if [ "$dryRun" = "1" ]; then
  cat "$composed"
  exit 0
fi

node --check "$composed" 2>/dev/null || {
  echo "_run.sh: composed script failed syntax check" >&2
  exit 3
}

ego-browser nodejs < "$composed"
