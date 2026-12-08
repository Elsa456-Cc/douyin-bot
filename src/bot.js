import { chromium } from "playwright";
import { readFile, writeFile, mkdir } from "fs/promises";
import { existsSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { chat, resolveProvider } from "./llm.js";
import { config, DATA_DIR } from "./config.js";
import { snapshot } from "./selector.js";
import { loadReplyTimes, saveReplyTimes, pruneReplyTimes, getMessageKey } from "./runtime-utils.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SESSION_PATH = path.join(DATA_DIR, "session.json");
const REPLY_HISTORY_PATH = path.join(DATA_DIR, "reply-times.json");
const SAVE_SESSION_EVERY = 30_000;

export const state = {
  running: false,
  status: "idle",
  lastError: null,
  lastReply: null,
  lastReplyAt: null,
  replyCount: 0,
  log: [],
};

let browser = null;
let context = null;
let page = null;
let stopFlag = false;
let sessionTimer = null;
let seenIds = new Set();

function log(level, msg) {
  const entry = { time: new Date().toISOString(), level, msg };
  state.log.unshift(entry);
  if (state.log.length > 50) state.log.pop();
  console.log(`[${level.toUpperCase()}] ${msg}`);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

function hashCode(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const replyTimes = loadReplyTimes(REPLY_HISTORY_PATH);
state.replyCount = replyTimes.length;
function canReply() {
  if (pruneReplyTimes(replyTimes)) saveReplyTimes(REPLY_HISTORY_PATH, replyTimes);
  const hourAgo = Date.now() - 3600_000;
  const lastHour = replyTimes.filter(t => t >= hourAgo).length;
  return lastHour < config.maxPerHour && replyTimes.length < config.maxPerDay;
}
function recordReply() {
  replyTimes.push(Date.now());
  saveReplyTimes(REPLY_HISTORY_PATH, replyTimes);
  state.replyCount++;
}

function randDelay() {
  const ms = (config.delayMin + Math.random() * (config.delayMax - config.delayMin)) * 1000;
  return sleep(ms);
}

function grab() {
  return snapshot(page, {
    myNick: config.myNick,
    containerSelector: config.containerSelector,
  });
}

async function findComposer() {
  const selectors = ['[contenteditable="true"]', "textarea", '[role="textbox"]'];
  for (const sel of selectors) {
    try {
      const els = page.locator(sel);
      const count = await els.count();
      for (let i = 0; i < count; i++) {
        const el = els.nth(i);
        const box = await el.boundingBox();
        if (box && box.width > 100 && box.height > 20) return el;
      }
    } catch (_) {}
  }
  return null;
}

async function typeHuman(locator, text) {
  await locator.click();
  await sleep(200 + Math.random() * 300);
  for (const char of text) {
    await locator.type(char, { delay: 40 + Math.random() * 80 });
  }
  await sleep(300 + Math.random() * 400);
}

async function clickSend(composer) {
  const selectors = [
    '[class*="send"][class*="btn"]',
    '[class*="SendButton"]',
    '[class*="submit"]',
    'button[type="submit"]',
    '[data-e2e="chat-send-btn"]',
  ];
  for (const sel of selectors) {
    try {
      const btn = page.locator(sel).first();
      if (await btn.isVisible({ timeout: 500 })) {
        await btn.click();
        return "button";
      }
    } catch (_) {}
  }
  try {
    await composer.click();
    await page.keyboard.press("Enter");
    return "enter";
  } catch (_) {
    return "failed";
  }
}

async function scanLoop() {
  while (!stopFlag) {
    try {
      const snap = await grab();

      if (!snap.ok) {
        log("warn", "这轮没抓到消息区：" + snap.reason);
        await sleep(3000);
        continue;
      }

      const msgs = snap.items;
      const ctx = msgs.map(m => {
        const tag = m.atMe ? "[@你] " : m.quote ? "[引用] " : "";
        const who = m.nick ? m.nick + "：" : "";
        return tag + who + m.body;
      }).join("\n");

      const pending = msgs
        .map((message, index) => ({ message, key: getMessageKey(message, index) }))
        .filter(({ message, key }) => message.atMe && !seenIds.has(key));

      if (pending.length === 0) {
        await sleep(1800);
        continue;
      }

      const selected = pending[pending.length - 1];
      const target = selected.message;
      seenIds.add(selected.key);
      if (seenIds.size > 2000) seenIds.delete(seenIds.values().next().value);

      if (!canReply()) {
        log("warn", `到上限了（小时 ${config.maxPerHour} / 天 ${config.maxPerDay}），跳过`);
        await sleep(1800);
        continue;
      }

      log("info", `有人叫你：${target.nick || "?"} — ${target.body.slice(0, 40)}`);
      state.status = "replying";

      const waitSec = (config.delayMin + Math.random() * (config.delayMax - config.delayMin)).toFixed(1);
      log("info", `等 ${waitSec}s 再回…`);
      await randDelay();

      if (stopFlag) break;

      let reply;
      try {
        const { base, model } = resolveProvider(config);
        reply = await chat({
          base,
          apiKey: config.apiKey,
          model,
          system: config.systemPrompt,
          user: "群聊上下文：\n" + ctx + "\n\n请回复那条 @ 我的消息。",
          maxTokens: 200,
          temperature: 0.9,
          timeoutMs: 30000,
        });
        log("info", `生成：${reply.slice(0, 60)}`);
      } catch (e) {
        log("error", "AI 调用失败：" + e.message);
        state.status = "monitoring";
        continue;
      }

      const composer = await findComposer();
      if (!composer) {
        log("error", "没找到输入框，跳过");
        state.status = "monitoring";
        continue;
      }

      await typeHuman(composer, reply);
      const how = await clickSend(composer);
      if (how === "failed") {
        log("error", "发送失败，消息可能还留在输入框里");
        state.status = "monitoring";
        continue;
      }
      await sleep(500);

      recordReply();
      state.lastReply = reply;
      state.lastReplyAt = new Date().toISOString();
      log("info", `已发送（${how}）`);
      state.status = "monitoring";
    } catch (e) {
      log("error", "扫描出错：" + e.message);
    }

    await sleep(1800);
  }
}

async function isLoggedIn() {
  try {
    const cookies = await context.cookies();
    const names = new Set(cookies.filter(c => c.value).map(c => c.name));
    return names.has("sessionid") || names.has("sessionid_ss") || names.has("sid_guard") || names.has("sid_tt");
  } catch (_) {
    return false;
  }
}

async function persistSession() {
  if (!context) return;
  try {
    const s = await context.storageState();
    await writeFile(SESSION_PATH, JSON.stringify(s));
  } catch (_) {}
}

export async function start() {
  if (state.running) return;

  if (!config.myNick || !config.myNick.trim()) {
    state.status = "error";
    state.lastError = "没填群昵称，认不出谁在 @ 你";
    log("error", "启动中止：先填「我在群里的昵称」并保存");
    return;
  }

  const { base, model, preset } = resolveProvider(config);
  if (!base) {
    state.status = "error";
    state.lastError = "接口地址为空";
    log("error", "启动中止：选一个服务商，或手动填接口地址");
    return;
  }
  if (!config.apiKey) {
    state.status = "error";
    state.lastError = "API Key 未填写";
    log("error", "启动中止：先填 key，点「测试连接」确认能通");
    return;
  }

  stopFlag = false;
  state.running = true;
  state.status = "launching";
  state.lastError = null;
  seenIds = new Set();

  log("info", `服务商：${preset.name}`);
  log("info", `接口：${base}  模型：${model}`);
  if (config.containerSelector) log("info", `消息区：手动指定 ${config.containerSelector}`);
  log("info", "正在启动浏览器…");

  try {
    await mkdir(DATA_DIR, { recursive: true });

    let storageState = undefined;
    if (existsSync(SESSION_PATH)) {
      try {
        storageState = JSON.parse(await readFile(SESSION_PATH, "utf8"));
        log("info", "已加载上次登录状态");
      } catch (_) {}
    }

    browser = await chromium.launch({
      headless: false,
      args: ["--no-sandbox", "--disable-blink-features=AutomationControlled"],
    });

    context = await browser.newContext({
      storageState,
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      viewport: { width: 1280, height: 800 },
    });

    page = await context.newPage();

    await page.addInitScript(() => {
      Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    });

    await page.goto("https://www.douyin.com", { waitUntil: "domcontentloaded" });

    state.status = "waiting_login";
    log("info", "请在弹出的浏览器窗口里登录抖音");

    const deadline = Date.now() + 180_000;
    let logged = await isLoggedIn();
    while (!logged && Date.now() < deadline && !stopFlag) {
      await sleep(1500);
      logged = await isLoggedIn();
    }

    if (!logged) throw new Error("等了 3 分钟没检测到登录态（没有 sessionid）");

    await persistSession();
    log("info", "登录态已保存");
    sessionTimer = setInterval(persistSession, SAVE_SESSION_EVERY);

    state.status = "monitoring";

    const probe = await grab();
    if (!probe.ok) {
      log("warn", "抓不到消息区（" + probe.reason + "）。确认群聊窗口已打开。");
    } else {
      const last = probe.items[probe.items.length - 1];
      log("info", `消息区：${probe.info.rows} 条，高度变异 ${probe.info.cv}，平均长度 ${probe.info.avgLen}`);
      log("info", `最后一条：${last ? (last.nick || "?") + "：" + last.body.slice(0, 40) : "（空）"}`);
      log("info", "如果上面这条不是你群里的消息，说明抓错容器了。");
    }

    log("info", "开始监听群聊…");
    scanLoop();
  } catch (e) {
    state.status = "error";
    state.lastError = e.message;
    state.running = false;
    log("error", "启动失败：" + e.message);
    if (sessionTimer) { clearInterval(sessionTimer); sessionTimer = null; }
    if (browser) await browser.close().catch(() => {});
    browser = null;
    context = null;
    page = null;
  }
}

export async function stop() {
  stopFlag = true;
  state.status = "stopped";
  state.running = false;
  log("info", "已停止");
  if (sessionTimer) { clearInterval(sessionTimer); sessionTimer = null; }
  await persistSession();
  if (browser) {
    await browser.close().catch(() => {});
    browser = null;
    context = null;
    page = null;
  }
}
