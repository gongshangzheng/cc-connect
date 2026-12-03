// Delete a bot through @BotFather.
// Runner injects CFG: { spaceName, replyWaitMs, uploadWaitMs, photoWaitMs, keepSpace,
//                       botHandle, confirm }
//
// BotFather's delete flow asks for a typed phrase rather than a button:
//   /deletebot → "Choose a bot to delete." + picker
//   pick bot  → "OK, you selected @x. Are you sure?
//                Send 'Yes, I am totally sure.' to confirm you really want to delete this bot."
//   phrase    → deletion happens
//
// Deleting is irreversible, so this script refuses to type the phrase unless the
// caller passed --yes. Without it, the run reaches the confirmation prompt,
// reports what it found, and backs out with /cancel.

const CONFIRM_PHRASE = "Yes, I am totally sure.";

const { task, page } = await openPage();
await openBotFather(page);

await sendText(page, "/deletebot");

const pickPrompt = await lastMatching(page, /Choose a bot to delete/i);
if (!pickPrompt) {
  const texts = await leafTexts(page);
  throw new Error(`/deletebot was not accepted: ${texts.slice(-3).join(" | ").slice(0, 300)}`);
}

await clickButton(page, CFG.botHandle);

const warning = await lastMatching(page, /Are you sure\?|I am totally sure/i);
if (!warning) {
  const texts = await leafTexts(page);
  throw new Error(
    `no delete confirmation after choosing ${CFG.botHandle}: ${texts.slice(-3).join(" | ").slice(0, 300)}`
  );
}

if (!CFG.confirm) {
  // Do not leave a half-armed deletion sitting in the chat.
  await sendText(page, "/cancel");
  await finish(task, {
    ok: false,
    bot: CFG.botHandle,
    stage: "confirm",
    warning: warning.slice(0, 200),
    hint: `Re-run with --yes to actually delete ${CFG.botHandle} (this is irreversible).`,
  });
  process.exit(2);
}

await sendText(page, CONFIRM_PHRASE);

// Deletion is quick, but the reply can lag; poll instead of reading once.
let done = null;
let failure = null;
for (let i = 0; i < 20 && !done && !failure; i++) {
  done = await lastMatching(page, /deleted|no longer|removed|Done/i);
  failure = await lastMatching(page, /Sorry|can't|cannot|unable|invalid/i);
  if (!done && !failure) await sleep(1000);
}

const ok = !!done && !failure;
await finish(task, {
  ok,
  bot: CFG.botHandle,
  deleted: ok,
  ...(ok
    ? { reply: done.slice(0, 200), note: "The bot's token is dead; remove it from any config that used it." }
    : { error: (failure || "no confirmation from BotFather").slice(0, 200), tail: (await leafTexts(page)).slice(-4).join(" | ").slice(0, 300) }),
});
if (!ok) process.exit(5);
