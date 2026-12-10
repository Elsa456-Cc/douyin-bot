import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { chat, resolveProvider } from "../src/llm.js";

describe("resolveProvider", () => {
  it("默认 siliconflow", () => {
    const r = resolveProvider({ provider: "siliconflow" });
    assert.equal(r.base, "https://api.siliconflow.cn/v1/chat/completions");
    assert.equal(r.model, "Qwen/Qwen3-8B");
    assert.match(r.preset.name, /SiliconFlow/);
  });

  it("自定义 baseUrl 优先于内置地址", () => {
    const r = resolveProvider({ provider: "siliconflow", baseUrl: "https://api.example.com" });
    assert.equal(r.base, "https://api.example.com/v1/chat/completions");
  });

  it("三种地址写法归一化", () => {
    assert.equal(
      resolveProvider({ provider: "siliconflow", baseUrl: "https://api.example.com/v1" }).base,
      "https://api.example.com/v1/chat/completions"
    );
    assert.equal(
      resolveProvider({ provider: "siliconflow", baseUrl: "https://api.example.com/v1/chat/completions" }).base,
      "https://api.example.com/v1/chat/completions"
    );
    assert.equal(
      resolveProvider({ provider: "siliconflow", baseUrl: "https://api.example.com/v1/" }).base,
      "https://api.example.com/v1/chat/completions"
    );
  });

  it("显式模型优先于预设模型", () => {
    assert.equal(resolveProvider({ provider: "deepseek", model: "my-model" }).model, "my-model");
  });

  it("未知厂商且无 baseUrl 时 base 为空", () => {
    assert.equal(resolveProvider({ provider: "unknown-thing" }).base, "");
  });

  it("custom 厂商显示为“自定义服务商”", () => {
    const r = resolveProvider({ provider: "custom", baseUrl: "https://x.test/v1", model: "m1" });
    assert.equal(r.preset.name, "自定义服务商");
    assert.equal(r.base, "https://x.test/v1/chat/completions");
    assert.equal(r.model, "m1");
  });

  it("空配置返回空 base", () => {
    const r = resolveProvider({});
    assert.equal(r.base, "");
    assert.equal(r.model, "");
  });
});

describe("chat", () => {
  let server;
  let port;

  before(async () => {
    server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        if (req.url !== "/v1/chat/completions") {
          res.writeHead(404);
          res.end("nf");
          return;
        }
        const j = JSON.parse(body);
        if (j.model === "bad-key-model") {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { message: "Incorrect API key" } }));
          return;
        }
        if (j.model === "no-such-model") {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { message: "Model not found" } }));
          return;
        }
        if (j.model === "empty-model") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ choices: [{ message: { content: "   " } }] }));
          return;
        }
        if (j.model === "slow-model") {
          setTimeout(() => {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ choices: [{ message: { content: "too late" } }] }));
          }, 3000);
          return;
        }
        const okShape =
          j.messages?.length === 2 &&
          j.messages[0].role === "system" &&
          j.messages[1].role === "user" &&
          j.max_tokens === 200 &&
          j.temperature === 0.9 &&
          req.headers.authorization === "Bearer test-key-123";
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ choices: [{ message: { content: okShape ? "  hello 回复  " : "SHAPE WRONG" } }] }));
      });
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = server.address().port;
  });

  after(() => server.close());

  const base = () => `http://127.0.0.1:${port}/v1`;

  it("成功返回去空白的回复，且请求形状正确", async () => {
    const reply = await chat({ base: base(), apiKey: "test-key-123", model: "ok-model", system: "sys", user: "usr", maxTokens: 200, temperature: 0.9, timeoutMs: 5000 });
    assert.equal(reply, "hello 回复");
  });

  it("401 抛错含 401", async () => {
    await assert.rejects(
      chat({ base: base(), apiKey: "test-key-123", model: "bad-key-model", timeoutMs: 5000 }),
      (e) => e.message.startsWith("401")
    );
  });

  it("404 抛错含 404", async () => {
    await assert.rejects(
      chat({ base: base(), apiKey: "test-key-123", model: "no-such-model", timeoutMs: 5000 }),
      (e) => e.message.startsWith("404")
    );
  });

  it("空 content 抛错", async () => {
    await assert.rejects(
      chat({ base: base(), apiKey: "test-key-123", model: "empty-model", timeoutMs: 5000 }),
      /为空/
    );
  });

  it("超时抛错含“超时”", async () => {
    await assert.rejects(
      chat({ base: base(), apiKey: "test-key-123", model: "slow-model", timeoutMs: 500 }),
      /超时/
    );
  });

  it("空 base / 空 Key / 空模型名各自抛明确错误", async () => {
    await assert.rejects(chat({ base: "", apiKey: "k", model: "m" }), /接口地址为空/);
    await assert.rejects(chat({ base: base(), apiKey: "", model: "m" }), /API Key/);
    await assert.rejects(chat({ base: base(), apiKey: "k", model: "" }), /模型名为空/);
  });
});
