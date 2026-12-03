// Shared helpers, prepended to every script body by the runner in bin/.
// `CFG` is injected by the runner (see bin/tg-bot-*); this file is never run alone.
//
// Everything here is language-independent on purpose: BotFather replies in
// English, but the Telegram Web *UI* follows the user's locale, so any selector
// that relies on UI strings (the attach menu, the send button) is built from
// class names instead.

const BOTFATHER_CHAT_URL = "https://web.telegram.org/a/#93372553"; // @BotFather
const CFG = __TG_BOT_CFG__;

const log = [];
const note = (step, detail) => log.push(detail === undefined ? { step } : { step, ...detail });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Attach to the reusable space (or open one) and return its first Page. */
async function openPage() {
  const spaces = await listTaskSpaces();
  const existing = spaces.find((s) => s.name === CFG.spaceName);
  let task;
  if (!existing) {
    task = await taskSpace(CFG.spaceName);
  } else if (existing.ownership === "user") {
    task = await claimTaskSpace(existing.id);
  } else if (existing.ownership === "agentDelegatedToUser") {
    task = await takeOverTaskSpace(existing.id);
  } else {
    task = await taskSpace(existing.id);
  }
  const managed = (await task.pages())[0];
  let page = managed;
  if (!page) {
    const tabs = await task.tabs();
    const telegram = tabs.find((t) => /web\.telegram\.org/.test(t.url || ""));
    const target = telegram || tabs[0];
    if (!target) throw new Error("no tab available to adopt in the task space");
    page = await task.adopt(target.page);
  }
  note("space", { taskSpaceId: task.spaceId, page: page.label });
  return { task, page };
}

/** Fail with an actionable message instead of a timeout when nobody is logged in. */
async function requireLogin(page) {
  const signedOut = await page.evaluate(() =>
    /web\.telegram\.org\/[a-z]*\/?$/.test(location.pathname + "/") &&
    !!document.querySelector(".tlogin, .auth-form, #auth-pages, canvas.qr-canvas")
  );
  if (signedOut) {
    throw new Error(
      "Not signed in to web.telegram.org. Sign in once in the ego browser window, then re-run."
    );
  }
}

/** Open the @BotFather chat. Safe to repeat: it is the same tab and URL. */
async function openBotFather(page) {
  await page.goto(BOTFATHER_CHAT_URL, { timeout: 30000 });
  await requireLogin(page);
  await page.waitForFunction(
    () => document.body.innerText.includes("BotFather"),
    undefined,
    { timeout: 20000 }
  );

  // The web app is a SPA: when it is already mounted at /a/, changing only the
  // hash can be swallowed and no chat opens. Fall back to clicking BotFather in
  // the chat list, which works whether or not the hash navigation took effect.
  let ready = await hasComposer(page);
  if (!ready) {
    const link = await page.evaluate(() => {
      const a = document.querySelector('a[href*="#93372553"]');
      if (a) return true;
      return false;
    });
    if (link) {
      await page.click('a[href*="#93372553"]', { label: "open BotFather chat" });
      await sleep(1500);
      ready = await hasComposer(page);
    }
  }
  if (!ready) {
    await page.waitForSelector('div[contenteditable="true"]', {
      state: "visible",
      timeout: 20000,
    });
    ready = await hasComposer(page);
  }
  if (!ready) {
    const info = await page.evaluate(() => ({
      url: location.href,
      title: document.title,
      body: document.body.innerText.slice(0, 240),
    }));
    throw new Error(
      `Telegram chat UI not ready (url=${info.url}, title=${info.title}): ${info.body}`
    );
  }
  await sleep(400);
}

async function hasComposer(page) {
  return page.evaluate(() => !!document.querySelector('div[contenteditable="true"]'));
}

/** Type a message into the composer and send it. */
async function sendText(page, text) {
  await page
    .waitForSelector('div[contenteditable="true"]', { state: "visible", timeout: 20000 })
    .catch(() => {});
  const box = await page.evaluate(() => {
    const el = document.querySelector('div[contenteditable="true"], .input-message-input');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  });
  if (!box) throw new Error("composer not found");
  await page.mouse.click(box.x, box.y);
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
  await sleep(CFG.replyWaitMs);
  note("send", { text });
}

/**
 * Click a BotFather inline-keyboard button by its exact label.
 * BotFather keeps the whole history in the chat, so labels repeat; the newest
 * reply is the last match, which is why `last` defaults to true.
 */
async function clickButton(page, label, { last = true } = {}) {
  const target = await page.evaluate(({ lbl, useLast }) => {
    const hits = [...document.querySelectorAll("button, strong, span")].filter(
      (el) => el.children.length === 0 && el.textContent.trim() === lbl
    );
    if (!hits.length) return null;
    const el = useLast ? hits[hits.length - 1] : hits[0];
    const clickable = el.closest("button") || el;
    const r = clickable.getBoundingClientRect();
    return {
      x: Math.round(r.x + r.width / 2),
      y: Math.round(r.y + r.height / 2),
      hits: hits.length,
    };
  }, { lbl: label, useLast: last });
  if (!target) throw new Error(`BotFather button not found: ${label}`);
  await page.mouse.click(target.x, target.y);
  await sleep(CFG.replyWaitMs);
  note("click", { label, hits: target.hits });
}

/** All leaf texts currently rendered, newest last. Used to read BotFather's reply. */
async function leafTexts(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("*")]
      .filter((el) => el.children.length === 0)
      .map((el) => el.textContent.trim())
      .filter(Boolean)
  );
}

/** Last leaf text matching `re`, or null. */
async function lastMatching(page, re) {
  const texts = await leafTexts(page);
  for (let i = texts.length - 1; i >= 0; i--) {
    if (re.test(texts[i])) return texts[i];
  }
  return null;
}

/**
 * Send a local image file as a photo attachment.
 *
 * The attach menu's labels are UI-locale dependent ("Photo or Video", "Photo ou
 * vidéo", …), so the menu entry is located by its icon class, and the send
 * affordance is the composer's `main-button` (the same control that turns into
 * "send" once there is content).
 */
async function sendPhoto(page, filePath) {
  const attach = await page.evaluate(() => {
    const el = document.querySelector(
      'button[aria-label*="Add attachment"], button[aria-label*="pièce jointe"], .AttachMenu--button'
    );
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  });
  if (!attach) throw new Error("attach button not found");

  // The attach menu is a popup that may already be open, or left half-closed by
  // an earlier step. Only a *visible* entry is usable: a stale node still has a
  // rectangle, but clicking it opens nothing and the file chooser never fires.
  const visiblePhotoEntry = () =>
    page.evaluate(() => {
      const icon = document.querySelector(".MenuItem i.icon-media");
      if (!icon || !icon.offsetParent) return null;
      const r = icon.closest(".MenuItem").getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
    });

  let entry = await visiblePhotoEntry();
  if (!entry) {
    await page.mouse.click(attach.x, attach.y);
    for (let i = 0; i < 12 && !entry; i++) {
      await sleep(300);
      entry = await visiblePhotoEntry();
    }
  }
  if (!entry) throw new Error("attach menu: photo entry not found");

  let chooser = null;
  for (let attempt = 0; attempt < 2 && !chooser; attempt++) {
    const chooserPromise = page.waitForFileChooser({ timeout: 8000 }).catch(() => null);
    await page.mouse.click(entry.x, entry.y);
    chooser = await chooserPromise;
    if (!chooser) {
      if (!(await visiblePhotoEntry())) {
        await page.mouse.click(attach.x, attach.y);
        await sleep(800);
      }
      entry = (await visiblePhotoEntry()) || entry;
    }
  }
  if (!chooser) throw new Error("file chooser did not open after clicking the photo entry");

  await chooser.setFiles(filePath);
  await sleep(CFG.uploadWaitMs);

  // A pending attachment is sent by the preview's own button ("smaller primary
  // inline"), not by the composer's main-button — that one only sends typed text
  // and would leave the photo sitting in the composer.
  const sendBtn = await page.evaluate(() => {
    const candidate = [...document.querySelectorAll("button.primary.inline, button.inline.primary")]
      .filter((b) => b.offsetParent)
      .map((b) => ({ b, r: b.getBoundingClientRect() }))
      .filter(({ r }) => r.y > innerHeight * 0.5 && r.width < 120)
      .pop();
    const el = candidate?.b || document.querySelector("button.main-button");
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  });
  if (!sendBtn) throw new Error("send button not found");
  await page.mouse.click(sendBtn.x, sendBtn.y);
  await sleep(CFG.photoWaitMs);
  note("sendPhoto", { file: filePath });
}

/** Print the result and, unless asked to keep it, close the space. */
async function finish(task, payload) {
  console.log(JSON.stringify({ ...payload, steps: log }, null, 1));
  if (!CFG.keepSpace) await task.finish({ keep: [] });
}
