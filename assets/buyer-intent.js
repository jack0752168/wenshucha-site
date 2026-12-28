(() => {
  "use strict";
  // Only a first interaction. Never pass input values, clipboard contents or contact data to analytics.
  let signaled = false;
  function signal() {
    if (signaled || !window.WSCFunnel) return;
    signaled = true;
    window.WSCFunnel.event("lead_start", {surface: "page"});
  }
  const form = document.querySelector('form[data-project-inquiry], #profile-form');
  if (form) {
    form.addEventListener("input", e => {
      if (e.isTrusted && e.target.name !== "website" && e.target.type !== "hidden") signal();
    });
    const need = form.querySelector('textarea[name="need"]');
    const choices = document.querySelector("[data-need-choices]");
    if (need && choices) {
      choices.hidden = false;
      let last = "";
      function protect() {
        for (const el of choices.querySelectorAll("button")) el.disabled = !!need.value.trim() && need.value !== last;
      }
      protect();
      need.addEventListener("input", protect);
      choices.addEventListener("click", e => {
        const button = e.target.closest("button[data-example]");
        if (!button || (need.value.trim() && need.value !== last)) return;
        need.value = last = button.dataset.example;
        need.dispatchEvent(new Event("input", {bubbles:true}));
        need.focus();
        if (e.isTrusted) signal();
      });
    }
  }
  const button = document.querySelector("[data-copy-business]");
  if (button) {
    const value = button.previousElementSibling?.textContent.match(/微信：\s*(\d{11})/)?.[1];
    const status = document.querySelector("[data-copy-result]");
    if (!value || !status || !navigator.clipboard?.writeText) return;
    button.hidden = false;
    button.addEventListener("click", async e => {
      try {
        await navigator.clipboard.writeText(value);
        status.textContent = " 已复制，请在微信中搜索添加。";
        if (e.isTrusted) signal();
      } catch {
        status.textContent = " 请长按或选中上方微信号复制。";
      }
    });
  }
})();
