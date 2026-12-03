---
name: telegram-bot-ops
description: Create a Telegram bot, change its profile photo (avatar), or toggle its group privacy mode through @BotFather in the web UI, driven by ego-browser. Use when a task needs something the Bot API cannot do (avatar, privacy mode) or needs a brand-new bot. Triggers: 创建 Telegram Bot, 新建 bot, 换 bot 头像, setuserpic, BotFather, privacy mode, 群隐私, can_read_all_group_messages.
---

# Telegram bot operations (BotFather via ego-browser)

Four things about a Telegram bot are **not** reachable through the Bot API, so they
have to be driven through @BotFather in the web UI:

| Operation | Bot API | This skill |
|---|---|---|
| Set profile photo | no method exists | `tg-bot-avatar` |
| Group privacy mode | readable (`getMe.can_read_all_group_messages`), no setter | `tg-bot-privacy` |
| Create a bot | impossible (no API) | `tg-bot-create` |
| Delete a bot | impossible (no API) | `tg-bot-delete` |

Everything else (commands menu, description, sending messages, webhooks) is plain
HTTP and does not need a browser — see "Verify with the Bot API" below.

## Prerequisites

1. `ego-browser` installed and working (`ego-browser skill` prints the guide).
2. Someone signed in to <https://web.telegram.org/a/> **once** in the ego browser
   profile, and the account owns the bots. The scripts reuse that session; they
   never ask for credentials.
3. `python3` on `PATH` (the runner uses it to inject parameters into the script).

## Commands

```bash
S=.agents/skills/telegram-bot-ops

# Create a bot. The username is global and must end in "bot".
$S/tools/tg-bot-create --name "Pi Coding" --username tangwen_pi_bot

# Replace the profile photo. 512x512 square PNG/JPG works best.
$S/tools/tg-bot-avatar --bot @tangwen_pi_bot --image /abs/path/avatar.png

# Group messages: bridges need privacy OFF, otherwise the bot never receives
# ordinary group messages even though it looks connected.
$S/tools/tg-bot-privacy --bot @tangwen_pi_bot --mode off

# Delete a bot. Without --yes this stops at BotFather's confirmation and cancels,
# which is the safe way to check that the right bot would be targeted.
$S/tools/tg-bot-delete --bot @tangwen_pi_bot          # dry run, deletes nothing
$S/tools/tg-bot-delete --bot @tangwen_pi_bot --yes    # irreversible
```

Each script prints one JSON object and exits non-zero on failure:

```json
{ "ok": true, "bot": "@tangwen_pi_bot", "before": "disabled", "after": "disabled", "steps": [...] }
```

Flags common to all three:

- `--space NAME` — ego task space to reuse (default `telegram-bot-ops`). Reusing the
  space keeps the Telegram tab loaded, which makes repeat runs faster.
- `--keep` — leave the task space open at the end (default: close it).
- `--dry-run` — print the composed ego script instead of running it. Useful when
  changing the scripts: `./tools/tg-bot-avatar ... --dry-run | node --check /dev/stdin`.

## How it works

`tools/_run.sh` composes a program from `lib/_helpers.mjs` plus one body script
and pipes it to `ego-browser nodejs`. Two constraints drive that design:

- `ego-browser nodejs` reads the program from **stdin**. Passing a file path is
  treated as code and fails.
- The script does not inherit the shell environment, so `process.env` is empty.
  Parameters are therefore substituted into the program text as a `CFG` JSON
  literal before it runs.

## Selectors and the traps they avoid

These were the non-obvious parts; keep them in mind when editing the scripts.

- **BotFather is addressed by chat id, not by search**: `#93372553`. The web app is
  a SPA, so navigating to `…/a/#93372553` while already mounted at `…/a/` can be
  swallowed and no chat opens — the helper falls back to clicking BotFather in the
  chat list, then waits for the composer.
- **BotFather inline buttons are matched by exact label, last occurrence first.**
  The whole history stays in the chat, so a label such as `@tangwen_pi_bot` appears
  many times; the newest reply is the last match.
- **The attach menu is UI-locale dependent** (`Photo or Video` / `Photo ou vidéo` /
  …). Its photo entry is located as `.MenuItem i.icon-media` instead of by text, and
  only counts while visible (`offsetParent`) — a stale node still has a rectangle,
  and clicking it opens no file chooser.
- **A pending attachment is sent by `button.primary.inline`**, the preview's own
  button. `button.main-button` is the composer's record/send control and only sends
  typed text; using it leaves the photo stuck in the composer.
- **Uploads need the confirmation to be polled**, not read once: BotFather answers
  "Success! Profile photo updated." several seconds after the image lands.
- **Privacy has two dialog shapes**: newer replies read
  `Current status is: DISABLED` with `Enable`/`Disable` buttons, older ones read
  `Privacy mode is enabled for <bot>` with `Turn off`/`Turn on`. Both are handled.
- **Deletion is confirmed by typing a phrase, not by clicking**: BotFather answers
  the picked bot with "Send 'Yes, I am totally sure.' to confirm". `--yes` is
  required to type it; without it the run reports the prompt and sends `/cancel`
  so no half-armed deletion is left in the chat.

## Verify with the Bot API

The browser writes the state; the API confirms it. No browser needed:

```bash
# privacy mode (true = bot receives all group messages)
curl -s -x http://127.0.0.1:7890 \
  "https://api.telegram.org/bot$TOKEN/getMe" | grep -o '"can_read_all_group_messages":[a-z]*'

# avatar uploaded (total_count > 0)
curl -s -x http://127.0.0.1:7890 \
  "https://api.telegram.org/bot$TOKEN/getUserProfilePhotos?user_id=<bot id>" | grep -o '"total_count":[0-9]*'
```

`-x` is only needed where `api.telegram.org` is blocked; drop it otherwise.

## Avatar assets

Brand images are not committed here (licensing). Two that were used, and how to
rebuild them at 512x512 square — the shape Telegram expects:

```bash
# Z-Library wordmark (Wikimedia Commons: File:Z-Library logo.svg)
curl -sSL "https://upload.wikimedia.org/wikipedia/commons/8/89/Z-Library_logo.svg" -o /tmp/zlib.svg
rsvg-convert -w 1600 /tmp/zlib.svg -o /tmp/zlib-hi.png
magick /tmp/zlib-hi.png -background white -alpha remove -alpha off /tmp/zlib-wordmark.png
magick -size 1024x1024 xc:white \( /tmp/zlib-wordmark.png -resize 760x \) \
  -gravity center -composite -resize 512x512 /tmp/zlib-avatar.png

# Codex wordmark (official og:image on openai.com/codex)
curl -sSL "https://images.ctfassets.net/kftzwdyauwt9/2Z64goaCYuEmGe825kLJFB/ccd8ea0a41e98a3a273357ae621dfe72/codex-og-image.png?w=1200" -o /tmp/codex-og.png
magick /tmp/codex-og.png -gravity center -crop 630x630+0+0 +repage -resize 512x512 /tmp/codex-avatar.png
```

Keep the subject inside the inscribed circle: Telegram centre-crops to a circle,
so a wide wordmark must sit on a square canvas with padding, as above.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `Not signed in to web.telegram.org` | Sign in once in the ego browser window, then re-run. |
| `Telegram chat UI not ready (url=…)` | The SPA did not open a chat; usually a transient load failure. Re-run, or pass `--keep` and inspect the tab. |
| `attach menu: photo entry not found` | An attach popup was left half-open by an earlier step. Run with `--keep`, press Escape in the tab, retry. |
| `no photo prompt after choosing @bot` | BotFather had no pending `/setuserpic` (e.g. an earlier run was interrupted). Re-run; the script always starts from `/setuserpic`. |
| `username already taken` (exit 3) | Usernames are global. Re-run `tg-bot-create` with another `--username`. |
| Avatar looks cropped | Telegram centre-crops to a circle; use a square image with the subject centred, ≥512×512. |
| `tg-bot-avatar` says `BotFather button not found: @handle` | The handle is wrong — BotFather's picker lists the exact `@username`, and a plausible-looking typo fails there. Read it off `/mybots`. |
| Delete exited 2, `stage: confirm` | Expected without `--yes`. Re-run with `--yes` if you really mean it. |

## Security

The created token is printed to stdout — it is a full credential. Keep it out of
the repo: export it as `TGBOT_<NAME>` in the shell (or a gitignored env file),
never commit it, and rotate via BotFather (`/revoke`) if it leaks.
