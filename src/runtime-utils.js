import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

function hashCode(value) {
  let hash = 5381;
  for (let i = 0; i < value.length; i++) hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
  return (hash >>> 0).toString(36);
}

export function getMessageKey(message, index) {
  const id = message.id || message.messageId || message.rawId;
  if (id) return "id:" + String(id);
  const fingerprint = [message.nick || "", message.body || "", message.raw || ""].join("|");
  return "fallback:" + hashCode(fingerprint) + ":" + index;
}

export function loadReplyTimes(filePath, now = Date.now()) {
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8"));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(value => Number.isFinite(value) && value > now - 86400_000 && value <= now)
      .sort((a, b) => a - b);
  } catch (_) {
    return [];
  }
}

export function saveReplyTimes(filePath, times) {
  try {
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, JSON.stringify(times), "utf8");
  } catch (error) {
    console.warn("[reply-history] 保存失败：", error.message);
  }
}

export function pruneReplyTimes(times, now = Date.now()) {
  const retained = times.filter(value => Number.isFinite(value) && value > now - 86400_000 && value <= now);
  const changed = retained.length !== times.length;
  if (changed) times.splice(0, times.length, ...retained);
  return changed;
}
