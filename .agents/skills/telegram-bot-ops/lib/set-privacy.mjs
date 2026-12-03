// Enable or disable a bot's group privacy mode through @BotFather.
// Runner injects CFG: { spaceName, replyWaitMs, uploadWaitMs, photoWaitMs, keepSpace,
//                       botHandle, mode }
//
// Why this exists: with privacy mode on, Telegram does not deliver ordinary
// group messages to the bot at all, so a bridge looks "connected" while never
// receiving anything. The Bot API exposes the state (`can_read_all_group_messages`
// in getMe) but has no setter — only BotFather can flip it.
//
// BotFather has shipped two shapes of this dialog, so both are handled:
//   newer: "Current status is: DISABLED" + Enable / Disable buttons
//   older: "Privacy mode is enabled for <bot>." + "Turn off" / "Turn on"

const { task, page } = await openPage();
await openBotFather(page);

await sendText(page, "/setprivacy");

const pickPrompt = await lastMatching(page, /Choose a bot to change group messages/i);
if (!pickPrompt) {
  const texts = await leafTexts(page);
  throw new Error(`/setprivacy was not accepted: ${texts.slice(-3).join(" | ").slice(0, 300)}`);
}

await clickButton(page, CFG.botHandle);

const UPPER = /Current status is:\s*(ENABLED|DISABLED)/i;
const LOWER = /Privacy mode is (enabled|disabled) for/i;

const readState = async () => {
  const text = await lastMatching(page, UPPER);
  if (text) return (UPPER.exec(text)[1] || "").toLowerCase();
  const legacy = await lastMatching(page, LOWER);
  if (legacy) return (LOWER.exec(legacy)[1] || "").toLowerCase();
  return null;
};

const want = CFG.mode === "off" ? "disabled" : "enabled";
const before = await readState();
if (!before) {
  const texts = await leafTexts(page);
  throw new Error(
    `no privacy state reported for ${CFG.botHandle}: ${texts.slice(-3).join(" | ").slice(0, 300)}`
  );
}

let after = before;
if (before !== want) {
  // Newer dialog toggles by clicking the target state; older one offers the
  // opposite action ("Turn off" while enabled).
  const label = want === "disabled" ? "Disable" : "Enable";
  const legacyLabel = want === "disabled" ? "Turn off" : "Turn on";
  const texts = await leafTexts(page);
  const action = texts.includes(label) ? label : legacyLabel;
  await clickButton(page, action);
  after = (await readState()) || before;
}

const ok = after === want;
await finish(task, {
  ok,
  bot: CFG.botHandle,
  before,
  after,
  ...(ok ? {} : { error: "privacy state did not change; check the BotFather chat" }),
});
if (!ok) process.exit(6);
