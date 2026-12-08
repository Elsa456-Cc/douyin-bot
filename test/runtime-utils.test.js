import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { getMessageKey, loadReplyTimes, saveReplyTimes, pruneReplyTimes } from "../src/runtime-utils.js";

describe("runtime utilities", () => {
  it("相同正文的不同消息行不会互相去重", () => {
    const a = { nick: "群友", body: "@我在吗", raw: "群友 @我在吗" };
    assert.notEqual(getMessageKey(a, 3), getMessageKey(a, 4));
  });

  it("优先使用 DOM 消息 ID，避免列表位置变化造成重复回复", () => {
    const a = { id: "msg-123", nick: "群友", body: "@我在吗" };
    assert.equal(getMessageKey(a, 3), getMessageKey(a, 99));
  });

  it("回复时间写入磁盘并在重启后读取", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "douyin-bot-history-"));
    const file = path.join(dir, "reply-times.json");
    const now = Date.now();
    try {
      saveReplyTimes(file, [now - 1000, now - 2000]);
      assert.deepEqual(loadReplyTimes(file, now), [now - 2000, now - 1000]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("加载与清理时剔除超过 24 小时或未来的时间戳", () => {
    const now = Date.now();
    const times = [now - 86400_001, now - 1000, now + 1000];
    assert.equal(pruneReplyTimes(times, now), true);
    assert.deepEqual(times, [now - 1000]);
  });
});
