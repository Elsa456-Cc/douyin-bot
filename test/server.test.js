import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;

async function req(p, options = {}) {
  const res = await fetch(BASE + p, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (_) {}
  return { status: res.status, text, json };
}

async function waitReady() {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    try {
      const r = await req("/api/status");
      if (r.status === 200) return;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("控制台 10 秒内未启动");
}

describe("server 控制台", () => {
  let serverProc;
  let stub;
  let stubPort;

  before(async () => {
    rmSync(path.join(ROOT, "data"), { recursive: true, force: true });

    stub = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { content: "连接成功" } }] }));
      });
    });
    await new Promise((resolve) => stub.listen(0, "127.0.0.1", resolve));
    stubPort = stub.address().port;

    serverProc = spawn(process.execPath, ["src/server.js"], {
      cwd: ROOT,
      env: { ...process.env, PORT: String(PORT) },
      stdio: "ignore",
    });
    await waitReady();
  });

  after(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 500));
      if (!serverProc.killed) serverProc.kill("SIGKILL");
    }
    if (stub) await new Promise((r) => stub.close(r));
    rmSync(path.join(ROOT, "data"), { recursive: true, force: true });
  });

  it("GET / 返回控制台页面", async () => {
    const r = await req("/");
    assert.equal(r.status, 200);
    assert.match(r.text, /douyin-bot 控制台/);
  });

  it("GET /api/config 返回默认配置，Key 为空", async () => {
    const r = await req("/api/config");
    assert.equal(r.status, 200);
    assert.equal(r.json.provider, "siliconflow");
    assert.equal(r.json.apiKey, "");
    assert.equal(r.json.delayMin, 3);
    assert.equal(r.json.maxPerDay, 100);
  });

  it("POST /api/config 保存配置，GET 不再返回 Key 明文", async () => {
    const r = await req("/api/config", {
      method: "POST",
      body: JSON.stringify({
        provider: "siliconflow",
        baseUrl: `http://127.0.0.1:${stubPort}/v1`,
        apiKey: "test-key-123",
        model: "ok-model",
        myNick: "",
      }),
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.config.apiKey, "***已填写***");
    const back = await req("/api/config");
    assert.equal(back.json.apiKey, "***已填写***");
    assert.ok(!JSON.stringify(back.json).includes("test-key-123"));
  });

  it("POST /api/test 用已保存配置调通模型", async () => {
    const r = await req("/api/test", { method: "POST", body: "{}" });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.reply, "连接成功");
  });

  it("空白 Key 保存后原 Key 保留，测试连接仍成功", async () => {
    await req("/api/config", { method: "POST", body: JSON.stringify({ myNick: "测试昵称" }) });
    const cfg = await req("/api/config");
    assert.equal(cfg.json.apiKey, "***已填写***");
    const t = await req("/api/test", { method: "POST", body: "{}" });
    assert.equal(t.json.ok, true);
  });

  it("POST /api/start 在昵称为空时拒绝启动，不启动浏览器", async () => {
    await req("/api/config", { method: "POST", body: JSON.stringify({ myNick: "" }) });
    const r = await req("/api/start", { method: "POST", body: "{}" });
    assert.equal(r.status, 200);
    assert.equal(r.json.state.running, false);
    assert.equal(r.json.state.status, "error");
    assert.match(r.json.state.lastError, /昵称/);
    const s = await req("/api/status");
    assert.equal(s.json.running, false);
  });

  it("未知路由返回 404", async () => {
    const r = await req("/api/nope");
    assert.equal(r.status, 404);
    assert.equal(r.json.error, "接口不存在");
  });
});
