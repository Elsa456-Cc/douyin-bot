import { createServer } from "node:http";
import { config, loadConfig, updateConfig, publicConfig } from "./config.js";
import { start, stop, state } from "./bot.js";
import { chat, resolveProvider } from "./llm.js";

loadConfig();

const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT) || 3000;
const MAX_BODY = 1024 * 1024;

const PAGE = String.raw`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>douyin-bot 控制台</title>
<style>
:root{color-scheme:dark;--bg:#111214;--panel:#1b1d20;--line:#30343a;--text:#e8e9eb;--muted:#9b9fa7;--accent:#c6d3ff;--danger:#ff9b9b}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:900px;margin:32px auto;padding:0 18px 48px}h1{font-size:23px;margin:0 0 5px}h2{font-size:16px;margin:0 0 14px}
.sub{color:var(--muted);margin-bottom:22px}.panel{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:19px;margin:14px 0}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px}
label{display:block;color:#c9cbd0;font-size:13px;margin-bottom:6px}
input,select,textarea{width:100%;background:#111315;border:1px solid #3a3e45;color:var(--text);border-radius:7px;padding:10px;font:inherit;min-width:0}
textarea{min-height:150px;resize:vertical}input:focus,select:focus,textarea:focus{outline:1px solid var(--accent);border-color:var(--accent)}
.field.full{grid-column:1/-1}.hint{font-size:12px;color:var(--muted);margin-top:5px}
.actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:15px}
button{border:1px solid #50555e;border-radius:7px;background:#292d33;color:var(--text);padding:9px 15px;font:inherit;cursor:pointer}
button.primary{background:#d5ddf7;color:#17191d;border-color:#d5ddf7}button.stop{border-color:#754949;color:#ffc1c1}
button:disabled{opacity:.5;cursor:wait}
.status{display:flex;gap:10px;align-items:center}.dot{width:9px;height:9px;border-radius:50%;background:#858b94}.dot.on{background:#83d5a0}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#111315;border:1px solid var(--line);border-radius:8px;padding:12px;max-height:300px;overflow:auto;margin:10px 0 0}
.log{border-bottom:1px solid #2a2d32;padding:7px 0}.log:last-child{border:0}.time{color:var(--muted);font-size:11px;margin-right:8px}.error{color:var(--danger)}
.notice{color:var(--muted);font-size:12px;margin-top:18px}
@media(max-width:620px){.grid{grid-template-columns:1fr}.field.full{grid-column:auto}main{margin-top:20px}.panel{padding:15px}}
</style>
</head>
<body><main>
<h1>douyin-bot</h1><div class="sub">本机控制台 · 仅监听 127.0.0.1</div>
<section class="panel">
<h2>模型与群聊设置</h2>
<form id="configForm"><div class="grid">
<div class="field"><label for="myNick">我在群里的昵称</label><input id="myNick" autocomplete="off" placeholder="必须与群内显示一致"></div>
<div class="field"><label for="provider">服务商</label><select id="provider">
<option value="siliconflow">硅基流动（SiliconFlow）</option><option value="deepseek">DeepSeek</option><option value="openai">OpenAI</option><option value="moonshot">月之暗面（Kimi）</option><option value="custom">自定义 / 其他</option>
</select></div>
<div class="field full"><label for="baseUrl">接口地址（可选；填写后优先于内置地址）</label><input id="baseUrl" placeholder="https://api.example.com/v1"></div>
<div class="field"><label for="apiKey">API Key</label><input id="apiKey" type="password" autocomplete="new-password" placeholder="留空表示保留本机已保存的 Key"></div>
<div class="field"><label for="model">模型名</label><input id="model" placeholder="例如 deepseek-chat"></div>
<div class="field full"><label for="containerSelector">消息区 CSS 选择器（可选）</label><input id="containerSelector" placeholder="留空则自动识别"></div>
<div class="field"><label for="delayMin">最短回复延迟（秒）</label><input id="delayMin" type="number" min="0" step="0.1"></div>
<div class="field"><label for="delayMax">最长回复延迟（秒）</label><input id="delayMax" type="number" min="0" step="0.1"></div>
<div class="field"><label for="maxPerHour">每小时最多回复</label><input id="maxPerHour" type="number" min="1" step="1"></div>
<div class="field"><label for="maxPerDay">每天最多回复</label><input id="maxPerDay" type="number" min="1" step="1"></div>
<div class="field full"><label for="persona">人设预设</label><select id="persona"><option value="default">自然群友（默认）</option><option value="short">极简短句</option><option value="witty">机灵损友</option><option value="custom">自定义 Prompt</option></select></div>
<div class="field full"><label for="systemPrompt">System Prompt</label><textarea id="systemPrompt"></textarea><div class="hint">只输出一条可直接发送的群聊回复。选择预设会填入对应文本，也可以继续手动修改。</div></div>
</div><div class="actions"><button type="button" id="testBtn">测试连接</button><button type="submit" class="primary">保存配置</button></div></form>
<div id="message" class="hint" role="status"></div>
</section>
<section class="panel">
<h2>运行控制</h2><div class="status"><span id="dot" class="dot"></span><strong id="status">读取中…</strong><span id="lastError" class="hint"></span></div><div id="lastReply" class="hint">最近回复：暂无</div>
<div class="actions"><button type="button" class="primary" id="startBtn">启动监听</button><button type="button" class="stop" id="stopBtn">停止</button></div>
</section>
<section class="panel"><h2>最近日志</h2><div id="logs" class="hint">暂无日志</div></section>
<p class="notice">注意：群聊原文会发送给所选模型服务商；自动发送消息可能违反平台用户协议并带来账号风险。登录态与 API Key 保存在本机 data/ 目录，请勿提交或分享该目录。</p>
</main>
<script>
const $=id=>document.getElementById(id);
const fields=["myNick","provider","baseUrl","model","containerSelector","delayMin","delayMax","maxPerHour","maxPerDay","systemPrompt"];
const prompts={
 default:"你正在参与一个抖音群聊。请像真实群友一样自然接话，短、机灵、带一点损友式幽默，适当使用中文互联网梗。不要客服腔、不要长篇分析、不要堆砌模板句。只输出一条可以直接发到群里的回复，不要解释、不要加引号。",
 short:"你正在参与一个抖音群聊。回复尽量简短、自然，像真实群友一样接话。只输出一条可以直接发送的回复，不要解释，不要加引号。",
 witty:"你正在参与一个普通抖音群聊。像熟悉网络语境的损友一样自然接话，机灵、轻微毒舌、偶尔玩梗，但不要刻意表演、不要长篇分析。只输出一条可以直接发送的回复，不要解释，不要加引号。"
};
let hasSavedKey=false;
function setMessage(text,isError=false){$("message").textContent=text;$("message").className=isError?"hint error":"hint";}
function formData(){
 const data={};
 const numericDefaults={delayMin:3,delayMax:8,maxPerHour:20,maxPerDay:100};
 for(const id of fields){
  const el=$(id);
  if(Object.hasOwn(numericDefaults,id)){
   const raw=el.value.trim();
   data[id]=raw===""?numericDefaults[id]:Number(raw);
  }else data[id]=el.value;
 }
 if($("apiKey").value.trim())data.apiKey=$("apiKey").value.trim();
 return data;
}
async function request(url,options={}){const r=await fetch(url,{...options,headers:{"Content-Type":"application/json",...(options.headers||{})}});const data=await r.json().catch(()=>({}));if(!r.ok&&!data.error)throw new Error("HTTP "+r.status);return data;}
async function loadConfig(){
 const data=await request("/api/config");
 for(const id of fields){if(data[id]!==undefined)$(id).value=data[id]??"";}
 hasSavedKey=Boolean(data.apiKey);$("apiKey").value="";$("apiKey").placeholder=hasSavedKey?"已保存 Key；留空则继续使用":"请输入服务商提供的 API Key";
}
$("persona").addEventListener("change",()=>{const p=$("persona").value;if(prompts[p])$("systemPrompt").value=prompts[p];});
$("configForm").addEventListener("submit",async e=>{e.preventDefault();try{const data=await request("/api/config",{method:"POST",body:JSON.stringify(formData())});hasSavedKey=Boolean(data.config?.apiKey);$("apiKey").value="";setMessage("配置已保存到本机 data/config.json。");}catch(err){setMessage(err.message,true);}});
$("testBtn").addEventListener("click",async()=>{const btn=$("testBtn");btn.disabled=true;setMessage("正在测试模型连接…");try{const result=await request("/api/test",{method:"POST",body:JSON.stringify(formData())});setMessage(result.ok?"连接成功："+(result.reply||"模型已响应"):"连接失败："+result.error,!result.ok);}catch(err){setMessage("测试失败："+err.message,true);}finally{btn.disabled=false;}});
$("startBtn").addEventListener("click",async()=>{try{const result=await request("/api/start",{method:"POST",body:"{}"});setMessage(result.state?.lastError||"已请求启动，请查看状态和日志。",Boolean(result.state?.lastError));await refreshStatus();}catch(err){setMessage(err.message,true);}});
$("stopBtn").addEventListener("click",async()=>{try{await request("/api/stop",{method:"POST",body:"{}"});setMessage("已请求停止。");await refreshStatus();}catch(err){setMessage(err.message,true);}});
async function refreshStatus(){try{const s=await request("/api/status");$("status").textContent=(s.status||"unknown")+(s.running?"（运行中）":"");$("dot").className="dot"+(s.running?" on":"");$("lastError").textContent=s.lastError?"· "+s.lastError:"";$("lastReply").textContent=s.lastReply?"最近回复："+s.lastReply:"最近回复：暂无";const logs=Array.isArray(s.log)?s.log:[];$("logs").replaceChildren();if(!logs.length){$("logs").textContent="暂无日志";return;}for(const item of logs.slice(0,30)){const row=document.createElement("div");row.className="log";const time=document.createElement("span");time.className="time";time.textContent=item.time?new Date(item.time).toLocaleTimeString():"";const msg=document.createElement("span");msg.textContent="["+String(item.level||"info")+"] "+String(item.msg||"");if(item.level==="error")msg.className="error";row.append(time,msg);$("logs").append(row);}}catch(err){$("status").textContent="状态读取失败："+err.message;}}
loadConfig().catch(err=>setMessage("读取配置失败："+err.message,true));refreshStatus();setInterval(refreshStatus,2000);
</script></body></html>`;

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (Buffer.byteLength(raw) > MAX_BODY) throw Object.assign(new Error("请求内容过大"), { statusCode: 413 });
  }
  if (!raw.trim()) return {};
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("JSON 必须是对象");
    return value;
  } catch (error) {
    throw Object.assign(new Error("请求 JSON 格式错误：" + error.message), { statusCode: 400 });
  }
}

async function handle(req, res) {
  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(PAGE);
    return;
  }
  if (req.method === "GET" && url.pathname === "/api/config") {
    sendJson(res, 200, publicConfig());
    return;
  }
  if (req.method === "GET" && url.pathname === "/api/status") {
    sendJson(res, 200, state);
    return;
  }
  if (req.method === "POST") {
    const body = await readJson(req);
    if (url.pathname === "/api/config") {
      const patch = { ...body };
      // 空白 Key 表示保留原值；显式 clearApiKey 才会清除。
      if (!String(patch.apiKey || "").trim()) delete patch.apiKey;
      if (body.clearApiKey === true) patch.apiKey = "";
      delete patch.clearApiKey;
      updateConfig(patch);
      sendJson(res, 200, { ok: true, config: publicConfig() });
      return;
    }
    if (url.pathname === "/api/test") {
      const candidate = { ...config, ...body };
      if (!String(body.apiKey || "").trim()) candidate.apiKey = config.apiKey;
      const { base, model } = resolveProvider(candidate);
      try {
        const reply = await chat({
          base,
          apiKey: candidate.apiKey,
          model,
          system: "你是连接测试助手。",
          user: "请只回复：连接成功",
          maxTokens: 20,
          temperature: 0,
          timeoutMs: 15000,
        });
        sendJson(res, 200, { ok: true, reply });
      } catch (error) {
        sendJson(res, 200, { ok: false, error: error.message });
      }
      return;
    }
    if (url.pathname === "/api/start") {
      await start();
      sendJson(res, 200, { ok: true, state });
      return;
    }
    if (url.pathname === "/api/stop") {
      await stop();
      sendJson(res, 200, { ok: true, state });
      return;
    }
  }
  sendJson(res, 404, { error: "接口不存在" });
}

const server = createServer((req, res) => {
  handle(req, res).catch(error => {
    if (!res.headersSent) sendJson(res, error.statusCode || 500, { error: error.message || "服务器内部错误" });
    else res.destroy();
  });
});

server.listen(PORT, HOST, () => {
  console.log(`douyin-bot 控制台：http://localhost:${PORT}`);
  console.log("服务仅绑定本机回环地址，不对局域网开放。");
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    try { await stop(); } catch (_) {}
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
