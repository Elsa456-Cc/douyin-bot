import { PROVIDERS } from "./providers.js";

function normalizeEndpoint(value) {
  const input = String(value || "").trim();
  if (!input) return "";

  const clean = input.replace(/\/+$/, "");
  if (/\/chat\/completions$/i.test(clean)) return clean;
  if (/\/v1$/i.test(clean)) return clean + "/chat/completions";
  return clean + "/v1/chat/completions";
}

export function resolveProvider(config = {}) {
  const providerKey = String(config.provider || "").trim().toLowerCase();
  const preset = PROVIDERS[providerKey] || {
    name: providerKey === "custom" ? "自定义服务商" : (config.provider ? String(config.provider) : "自定义服务商"),
    baseUrl: "",
    model: "",
  };

  const configuredBase = String(config.baseUrl || "").trim();
  const base = normalizeEndpoint(configuredBase || preset.baseUrl);
  const model = String(config.model || "").trim() || preset.model || "";

  return { base, model, preset };
}

export async function chat({
  base,
  apiKey,
  model,
  system = "",
  user = "",
  maxTokens = 200,
  temperature = 0.9,
  timeoutMs = 30000,
} = {}) {
  const endpoint = normalizeEndpoint(base);
  if (!endpoint) throw new Error("接口地址为空：请选择服务商或填写接口地址。");
  if (!apiKey) throw new Error("API Key 未填写：请在控制台填写服务商提供的密钥。");
  if (!model) throw new Error("模型名为空：请填写模型名称。");

  const controller = new AbortController();
  const timeout = Math.max(1, Number(timeoutMs) || 30000);
  const timer = setTimeout(() => controller.abort(), timeout);

  try {
    let response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: String(system ?? "") },
            { role: "user", content: String(user ?? "") },
          ],
          max_tokens: maxTokens,
          temperature,
        }),
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted || error?.name === "AbortError") {
        throw new Error(`请求超时（${timeout}ms）：请检查网络连接、代理或服务商状态。`, { cause: error });
      }
      throw new Error(`网络请求失败：${error?.message || String(error)}。请检查网络、接口地址及服务商状态。`, { cause: error });
    }

    const raw = await response.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch (_) {}

    if (!response.ok) {
      const detail = String(data?.error?.message || data?.message || raw || response.statusText || "无详细错误").trim().slice(0, 1000);
      if (response.status === 401) {
        throw new Error(`401：API Key 错误或无效。服务商返回：${detail}`);
      }
      if (response.status === 404) {
        throw new Error(`404：模型名或接口路径错误。请检查模型名称和 /v1/chat/completions 地址。服务商返回：${detail}`);
      }
      throw new Error(`模型服务请求失败（HTTP ${response.status}）：${detail}`);
    }

    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new Error("模型返回成功，但 choices[0].message.content 为空或格式不正确。");
    }
    return content.trim();
  } finally {
    clearTimeout(timer);
  }
}
