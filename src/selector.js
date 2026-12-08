// ============================================================
// 消息区识别与解析。整份文件就是这一个职责。
//
// 想换识别逻辑：改 pickList()。
// 想调阈值：改 DEFAULTS，Node 侧直接生效，不用碰页面内代码。
// 想彻底绕开打分：配置里填 containerSelector。
//
// 注意：scanPage() 会被序列化送进浏览器执行，所以它内部
// 不能引用这个模块里的任何其他变量，所有参数都靠 args 传入。
// ============================================================

export const DEFAULTS = {
  minRows: 4,             // 容器至少有几个子元素才考虑
  maxRows: 600,           // 上限，超过认为不是消息区
  minRowWidth: 40,        // 子元素宽度下限（px）
  minRowHeight: 8,        // 子元素高度下限（px）
  minAvgLen: 4,           // 平均文本长度低于此值直接跳过
  hardMinAvgLen: 6,       // 硬门槛，配 containerSelector 时同样生效
  scrollBonus: 15,        // 可滚动加分
  cvCap: 1.5,             // 高度变异系数封顶，防止个别怪值抢分
  cvWeight: 60,           // 变异系数权重：会话列表≈0，消息区明显>0
  lenCap: 80,             // 平均文本长度封顶
  lenWeight: 1.2,         // 平均文本长度权重
  rowCap: 60,             // 条数权重封顶
  nickMaxLen: 24,         // 超过这个长度就不当成昵称
  bodyMaxLen: 240,        // 正文截断长度
  atMePattern: "",        // 自定义 @ 识别正则，留空用 "@昵称" 匹配
  containerSelector: "",  // 填了就跳过打分，直接用这个选择器
};

// 送进浏览器执行。必须自包含。
export function scanPage(args) {
  const cfg = args.cfg;
  const myNick = args.myNick || "";

  function rowMetrics(el) {
    const kids = [...el.children];
    if (kids.length < cfg.minRows || kids.length > cfg.maxRows) return null;

    const rows = [];
    for (const k of kids) {
      const r = k.getBoundingClientRect();
      if (r.width < cfg.minRowWidth || r.height < cfg.minRowHeight) continue;
      rows.push({ r, len: (k.textContent || "").trim().length });
    }
    if (rows.length < cfg.minRows) return null;

    const heights = rows.map(o => o.r.height);
    const avgH = heights.reduce((a, b) => a + b, 0) / heights.length;
    const variance = heights.reduce((a, h) => a + (h - avgH) * (h - avgH), 0) / heights.length;
    const cv = avgH > 0 ? Math.sqrt(variance) / avgH : 0;
    const avgLen = rows.reduce((a, o) => a + o.len, 0) / rows.length;

    return { rows: rows.length, cv, avgLen, scrollable: el.scrollHeight > el.clientHeight + 20 };
  }

  function pickList() {
    // 手动指定优先
    if (cfg.containerSelector) {
      const fixed = document.querySelector(cfg.containerSelector);
      if (fixed) {
        const m = rowMetrics(fixed);
        return { el: fixed, info: m ? { rows: m.rows, cv: +m.cv.toFixed(2), avgLen: +m.avgLen.toFixed(1), manual: true } : { manual: true } };
      }
      return { el: null, info: { manual: true, error: "selector-not-found" } };
    }

    let best = null;
    let bestScore = -1;
    let bestInfo = null;

    for (const el of document.querySelectorAll("div, ul, main")) {
      const m = rowMetrics(el);
      if (!m) continue;
      if (m.avgLen < cfg.minAvgLen) continue;

      let score = 0;
      score += Math.min(m.rows, cfg.rowCap);
      score += Math.min(m.cv, cfg.cvCap) * cfg.cvWeight;
      score += Math.min(m.avgLen, cfg.lenCap) * cfg.lenWeight;
      if (m.scrollable) score += cfg.scrollBonus;

      if (score > bestScore) {
        bestScore = score;
        best = el;
        bestInfo = { rows: m.rows, cv: +m.cv.toFixed(2), avgLen: +m.avgLen.toFixed(1) };
      }
    }
    return { el: best, info: bestInfo };
  }

  function parseNode(k) {
    const raw = (k.textContent || "").trim().replace(/\s+/g, " ");
    if (!raw) return null;

    const leaves = [...k.querySelectorAll("*")]
      .filter(x => x.childElementCount === 0)
      .map(x => (x.textContent || "").trim())
      .filter(Boolean);

    const nick = leaves.find(t => t.length <= cfg.nickMaxLen) || "";
    const rest = leaves.filter(t => t !== nick);
    const body = (rest.join(" ") || raw).slice(0, cfg.bodyMaxLen);

    let atMe;
    if (cfg.atMePattern) {
      try { atMe = new RegExp(cfg.atMePattern).test(raw); }
      catch (_) { atMe = false; }
    } else {
      atMe = !!myNick && (raw.includes("@" + myNick) || raw.includes("@ " + myNick));
    }

    const quote = !!k.querySelector(
      '[class*="reply"],[class*="quote"],[class*="mention"],[class*="Replay"],[class*="refer"]'
    );

    const id = k.getAttribute("data-message-id") || k.getAttribute("data-msg-id") || k.id || "";
    return { id, nick, body, raw: raw.slice(0, cfg.bodyMaxLen), atMe, quote };
  }

  const { el, info } = pickList();
  if (!el) return { ok: false, reason: "no-container", info };
  if (!info) return { ok: false, reason: "no-metrics" };
  if (info.avgLen !== undefined && info.avgLen < cfg.hardMinAvgLen) {
    return { ok: false, reason: "container-too-empty", info };
  }

  const items = [...el.children].map(parseNode).filter(Boolean);
  if (items.length === 0) return { ok: false, reason: "no-items", info };

  return { ok: true, info, items };
}

// Node 侧调用入口
export async function snapshot(page, options = {}) {
  const cfg = { ...DEFAULTS, ...options };
  delete cfg.myNick;
  const myNick = options.myNick || "";

  try {
    return await page.evaluate(scanPage, { myNick, cfg });
  } catch (e) {
    return { ok: false, reason: "evaluate-failed: " + e.message };
  }
}
