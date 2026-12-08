import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(__dirname, "../data");
export const CONFIG_PATH = path.join(DATA_DIR, "config.json");

export const DEFAULT_CONFIG = {
  provider: "siliconflow",
  baseUrl: "",
  apiKey: "",
  model: "",
  myNick: "",
  containerSelector: "",
  delayMin: 3,
  delayMax: 8,
  maxPerHour: 20,
  maxPerDay: 100,
  systemPrompt: `你正在参与一个抖音群聊。请像真实群友一样自然接话，短、机灵、带一点损友式幽默，适当使用中文互联网梗。不要客服腔、不要长篇分析、不要堆砌模板句。只输出一条可以直接发到群里的回复，不要解释、不要加引号。`,
};

export let config = { ...DEFAULT_CONFIG };
let envApiKey = "";

export function loadConfig() {
  try {
    if (existsSync(CONFIG_PATH)) {
      const raw = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
      config = { ...DEFAULT_CONFIG, ...raw };
    }
  } catch (e) {
    console.warn("[config] 读取失败，用默认值：", e.message);
  }

  envApiKey = process.env.LLM_API_KEY || "";
  if (envApiKey) config.apiKey = envApiKey;
  if (process.env.LLM_BASE_URL) config.baseUrl = process.env.LLM_BASE_URL;
  if (process.env.LLM_MODEL) config.model = process.env.LLM_MODEL;

  return config;
}

function persist() {
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    const persisted = { ...config };
    if (envApiKey) {
      let savedApiKey = "";
      try {
        if (existsSync(CONFIG_PATH)) savedApiKey = JSON.parse(readFileSync(CONFIG_PATH, "utf8")).apiKey || "";
      } catch (_) {}
      persisted.apiKey = savedApiKey;
    }
    writeFileSync(CONFIG_PATH, JSON.stringify(persisted, null, 2), "utf8");
  } catch (e) {
    console.warn("[config] 写入失败：", e.message);
  }
}

export function updateConfig(patch) {
  config = { ...config, ...patch };
  persist();
  return config;
}

export function publicConfig() {
  return { ...config, apiKey: config.apiKey ? "***已填写***" : "" };
}
