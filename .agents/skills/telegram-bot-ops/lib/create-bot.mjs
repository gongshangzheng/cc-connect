// Create a Telegram bot through @BotFather and print its token.
// Runner injects CFG: { spaceName, replyWaitMs, uploadWaitMs, photoWaitMs, keepSpace,
//                       displayName, username }
//
// BotFather's flow for /newbot:
//   "Alright, a new bot. How are we going to call it?"  → display name
//   "Good. Now let's choose a username for your bot."   → username (must end in "bot")
//   "Done! Congratulations on your new bot..."          → contains the token
//
// Usernames are global, so a taken one has to be retried by the caller; this
// script reports the conflict instead of guessing a replacement.

const { task, page } = await openPage();
await openBotFather(page);

await sendText(page, "/newbot");

const namePrompt = await lastMatching(page, /How are we going to call it|call your bot/i);
if (!namePrompt) {
  const texts = await leafTexts(page);
  throw new Error(
    `unexpected reply to /newbot: ${texts.slice(-3).join(" | ").slice(0, 300)}`
  );
}

await sendText(page, CFG.displayName);

const userPrompt = await lastMatching(page, /choose a username|username for your bot/i);
if (!userPrompt) {
  const texts = await leafTexts(page);
  throw new Error(
    `no username prompt after sending the display name: ${texts.slice(-3).join(" | ").slice(0, 300)}`
  );
}

await sendText(page, CFG.username);

// BotFather's success message embeds the token on its own line.
let reply = await lastMatching(page, /Congratulations|token to access/i);
if (!reply) reply = await lastMatching(page, /Sorry|already taken|invalid|can only contain/i);

if (reply && /already taken|invalid|can only contain/i.test(reply)) {
  await finish(task, {
    ok: false,
    stage: "username",
    error: reply.slice(0, 300),
    hint: 'Pick another username and re-run with --username "<new>".',
  });
  process.exit(3);
}

const all = await leafTexts(page);
const token = all
  .map((t) => (t.match(/\b(\d{6,}:[A-Za-z0-9_-]{30,})\b/) || [])[1])
  .filter(Boolean)
  .pop();

const botUsername =
  (reply && (reply.match(/t\.me\/([A-Za-z0-9_]{3,})/) || [])[1]) ||
  (all.map((t) => (t.match(/@([A-Za-z0-9_]{3,})/g) || []).pop()).filter(Boolean).pop() || "").replace(/^@/, "");

if (!token) {
  await finish(task, {
    ok: false,
    stage: "token",
    reply: (reply || "").slice(0, 300),
    hint: "BotFather did not return a token; check the chat and retry.",
  });
  process.exit(4);
}

await finish(task, {
  ok: true,
  displayName: CFG.displayName,
  username: botUsername || CFG.username,
  token,
  next: [
    "Store the token outside the repo, e.g. export TGBOT_<NAME>='<id>:<secret>'",
    `Optional: ${"tools/tg-bot-avatar"} --bot @${botUsername || CFG.username} --image <abs path>`,
    "Run /setprivacy → Disable if the bot must read group messages.",
  ],
});
