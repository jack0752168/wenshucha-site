(() => {
  const form = document.querySelector("[data-project-inquiry]");
  const params = new URLSearchParams(window.location.search);
  const sources = new Set("direct internal unknown referral wechat baidu bing google zhihu baijiahao deepseek kimi doubao yuanbao qwen chatgpt workbuddy so sogou 360 quark xiaohongshu".split(" "));
  const tagged = params.get("utm_source")?.toLowerCase();
  const campaignTag = params.get("utm_campaign");
  const qaTag = params.get("wsc_qa");
  for (const link of document.querySelectorAll("[data-project-link]")) {
    const target = new URL(link.href);
    if (sources.has(tagged)) target.searchParams.set("utm_source", tagged);
    if (/^[A-Za-z0-9_-]{1,48}$/.test(campaignTag || "")) target.searchParams.set("utm_campaign", campaignTag);
    if (qaTag === "1") target.searchParams.set("wsc_qa", qaTag);
    link.href = target.href;
  }
  if (!form) return;
  const button = form.querySelector("button");
  const status = form.querySelector("output");
  const context = window.WSCFunnel?.context();
  const hosts = {
    "baijiahao.baidu.com": "baijiahao", "baidu.com": "baidu", "bing.com": "bing",
    "google.com": "google", "google.com.hk": "google", "google.cn": "google",
    "zhihu.com": "zhihu", "wechat.com": "wechat", "weixin.qq.com": "wechat",
    "deepseek.com": "deepseek", "kimi.com": "kimi", "moonshot.cn": "kimi",
    "doubao.com": "doubao", "yuanbao.tencent.com": "yuanbao", "qwen.com": "qwen",
    "chatgpt.com": "chatgpt", "workbuddy.cn": "workbuddy", "workbuddy.qq.com": "workbuddy",
    "so.com": "360",
    "sogou.com": "sogou", "quark.cn": "quark", "xiaohongshu.com": "xiaohongshu",
  };

  function attribution() {
    let host = "";
    try { host = new URL(document.referrer).hostname; } catch {}
    const campaign = campaignTag || context?.campaign || "";
    const referrer = Object.entries(hosts).find(([domain]) => host === domain || host.endsWith("." + domain))?.[1];
    const previous = context?.source === "weixin" ? "wechat" : context?.source;
    const source = sources.has(tagged) ? tagged : referrer ||
      (previous && previous !== "direct" && sources.has(previous) ? previous : "") ||
      (host ? (host === window.location.hostname ? "internal" : "referral") : "direct");
    return { source, campaign, qa: qaTag === "1" };
  }

  window.WSCFunnel?.page();

  let pending;
  let completed = false;
  form.addEventListener("input", () => {
    if (completed) {
      completed = false;
      button.disabled = false;
      status.textContent = "";
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    const formData = Object.fromEntries(new FormData(form));
    const data = { ...formData, project: form.dataset.projectInquiry, ...attribution(), consent: formData.consent === "on" };
    button.disabled = true;
    status.removeAttribute("data-error");
    status.textContent = "正在提交…";
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 12000);
    try {
      const signature = JSON.stringify(data);
      if (signature !== pending?.signature) pending = { signature, id: crypto.randomUUID() };
      const response = await fetch(form.action, {
        method: "POST", mode: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, request_id: pending.id }), signal: abort.signal,
      });
      const result = await response.json();
      if (!response.ok || !/^WSC-[A-F0-9]{16}$/.test(result.inquiry_id || "")) {
        if (response.status === 429) {
          status.textContent = "提交过于频繁，请稍后重试，或用下方邮箱联系。";
          status.setAttribute("data-error", "");
          return;
        }
        throw new Error("inquiry submission failed");
      }
      pending = undefined;
      completed = true;
      form.reset();
      status.textContent = "已收到。请保留询价编号 " + result.inquiry_id + "，后续沟通时请提供此编号。";
    } catch {
      status.textContent = "暂未收到提交确认。请保持内容不变后重试，或用下方邮箱联系。";
      status.setAttribute("data-error", "");
    } finally {
      clearTimeout(timer);
      button.disabled = completed;
    }
  });
})();
