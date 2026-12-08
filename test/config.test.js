import { describe, it, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { rmSync, readFileSync, existsSync } from "node:fs";
import {
  config,
  DEFAULT_CONFIG,
  DATA_DIR,
  CONFIG_PATH,
  loadConfig,
  updateConfig,
  publicConfig,
} from "../src/config.js";

function clean() {
  rmSync(DATA_DIR, { recursive: true, force: true });
  delete process.env.LLM_API_KEY;
  delete process.env.LLM_BASE_URL;
  delete process.env.LLM_MODEL;
}

describe("config", () => {
  beforeEach(() => {
    clean();
  });

  after(() => {
    clean();
  });

  it("无配置文件时用默认值", () => {
    const c = loadConfig();
    assert.equal(c.provider, "siliconflow");
    assert.equal(c.myNick, "");
    assert.equal(c.delayMin, 3);
    assert.equal(c.delayMax, 8);
    assert.equal(c.maxPerHour, 20);
    assert.equal(c.maxPerDay, 100);
  });

  it("updateConfig 写入磁盘，loadConfig 能读回", () => {
    updateConfig({ myNick: "测试昵称", maxPerHour: 33 });
    assert.equal(config.myNick, "测试昵称");
    const onDisk = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
    assert.equal(onDisk.myNick, "测试昵称");
    assert.equal(onDisk.maxPerHour, 33);
    const reloaded = loadConfig();
    assert.equal(reloaded.myNick, "测试昵称");
    assert.equal(reloaded.maxPerHour, 33);
  });

  it("publicConfig 不返回 Key 明文", () => {
    updateConfig({ apiKey: "sk-real-key-do-not-leak" });
    const pub = publicConfig();
    assert.equal(pub.apiKey, "***已填写***");
    assert.ok(!JSON.stringify(pub).includes("sk-real-key-do-not-leak"));
    updateConfig({ apiKey: "" });
    assert.equal(publicConfig().apiKey, "");
  });

  it("环境变量 LLM_API_KEY 覆盖配置", () => {
    process.env.LLM_API_KEY = "env-key-123";
    const c = loadConfig();
    assert.equal(c.apiKey, "env-key-123");
    assert.ok(!existsSync(CONFIG_PATH) || !JSON.parse(readFileSync(CONFIG_PATH, "utf8")).apiKey?.includes("env-key-123"));
  });

  it("环境变量 Key 不会因保存其他配置而写入磁盘", () => {
    process.env.LLM_API_KEY = "env-secret-must-not-persist";
    loadConfig();
    updateConfig({ myNick: "保存其他配置" });
    const onDisk = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
    assert.notEqual(onDisk.apiKey, "env-secret-must-not-persist");
    assert.equal(config.apiKey, "env-secret-must-not-persist");
  });

  it("默认值与 DEFAULT_CONFIG 一致", () => {
    assert.deepEqual(
      { delayMin: 3, delayMax: 8, maxPerHour: 20, maxPerDay: 100 },
      { delayMin: DEFAULT_CONFIG.delayMin, delayMax: DEFAULT_CONFIG.delayMax, maxPerHour: DEFAULT_CONFIG.maxPerHour, maxPerDay: DEFAULT_CONFIG.maxPerDay }
    );
  });
});
