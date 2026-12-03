// Replace a bot's profile photo through @BotFather.
// Runner injects CFG: { spaceName, replyWaitMs, uploadWaitMs, photoWaitMs, keepSpace,
//                       botHandle, imagePath }
//
// Flow: /setuserpic → pick the bot → "OK. Send me the new profile photo for the
// bot." → send the photo → "Success! Profile photo updated."
//
// The Bot API has no method for this, which is why it has to go through the web UI.

const { task, page } = await openPage();
await openBotFather(page);

await sendText(page, "/setuserpic");

const pickPrompt = await lastMatching(page, /Choose a bot to change profile photo/i);
if (!pickPrompt) {
  const texts = await leafTexts(page);
  throw new Error(`/setuserpic was not accepted: ${texts.slice(-3).join(" | ").slice(0, 300)}`);
}

await clickButton(page, CFG.botHandle);

const photoPrompt = await lastMatching(page, /Send me the new profile photo/i);
if (!photoPrompt) {
  const texts = await leafTexts(page);
  throw new Error(
    `no photo prompt after choosing ${CFG.botHandle}: ${texts.slice(-3).join(" | ").slice(0, 300)}`
  );
}

await sendPhoto(page, CFG.imagePath);

// The confirmation can lag the upload by several seconds; poll rather than
// reading once, otherwise a slow upload looks like a failure.
let success = null;
let failure = null;
for (let i = 0; i < 20 && !success && !failure; i++) {
  success = await lastMatching(page, /Profile photo updated|Success!/i);
  failure = await lastMatching(page, /Sorry|invalid image|too small|not an image/i);
  if (!success && !failure) await sleep(1000);
}

if (!success) {
  const tail = (await leafTexts(page)).slice(-4).join(" | ").slice(0, 300);
  await finish(task, {
    ok: false,
    bot: CFG.botHandle,
    error: (failure || "no confirmation from BotFather").slice(0, 300),
    tail,
  });
  process.exit(5);
}

await finish(task, { ok: true, bot: CFG.botHandle, image: CFG.imagePath, reply: success });
