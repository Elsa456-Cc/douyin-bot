// 内置 OpenAI 兼容服务商。新增服务商只需在此增加一项。
export const PROVIDERS = {
  siliconflow: {
    name: "硅基流动（SiliconFlow）",
    baseUrl: "https://api.siliconflow.cn/v1",
    model: "Qwen/Qwen3-8B",
  },
  deepseek: {
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
  },
  openai: {
    name: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  },
  moonshot: {
    name: "月之暗面（Kimi）",
    baseUrl: "https://api.moonshot.cn/v1",
    model: "moonshot-v1-8k",
  },
};

export default PROVIDERS;
