// Static anchors work without JS. Add only fixed route names on activation.
// The project form stores the campaign on explicit, consented submission.
(() => {
  'use strict';
  const paths = {
    data_local: '/solutions/legal-data-integrators/',
    data_api: '/solutions/legal-data-integration/',
    data_trial: '/mcp/claim/',
    claim_team: '/solutions/legal-data-integration/',
    claim_product: '/solutions/legal-data-integrators/',
    claim_local: '/solutions/legal-data-integrators/',
    claim_bulk: '/solutions/legal-data-integration/'
  };
  const sourceNames = new Set('wechat baidu bing google zhihu baijiahao deepseek kimi doubao yuanbao qwen chatgpt workbuddy so sogou 360 quark xiaohongshu'.split(' '));
  const domains = { 'deepseek.com':'deepseek', 'kimi.com':'kimi', 'doubao.com':'doubao',
    'yuanbao.tencent.com':'yuanbao', 'qianwen.com':'qwen', 'workbuddy.cn':'workbuddy',
    'workbuddy.qq.com':'workbuddy', 'chatgpt.com':'chatgpt', 'quark.cn':'quark' };
  const incoming = new URLSearchParams(location.search);
  let source = (incoming.get('utm_source') || '').toLowerCase();
  if (!source && document.referrer) {
    try {
      const host = new URL(document.referrer).hostname;
      const domain = Object.keys(domains).find(d => host === d || host.endsWith('.' + d));
      if (domain) source = domains[domain];
    } catch {}
  }
  function mark(e) {
    if (!e.isTrusted || e.defaultPrevented || (e.type === 'auxclick' && e.button !== 1)) return;
    const a = e.target.closest?.('a[data-route]');
    if (!a || !a.getClientRects().length) return;
    const route = a.dataset.route;
    const target = new URL(a.href);
    if (target.origin !== location.origin || paths[route] !== target.pathname) return;
    let ctx;
    try { ctx = window.WSCFunnel?.context(); } catch {}
    const qa = incoming.get('wsc_qa') === '1' || ctx?.qa === true;
    const previous = a.getAttribute('href');
    if (qa) target.searchParams.set('wsc_qa','1');
    if (sourceNames.has(source)) target.searchParams.set('utm_source',source);
    if (route !== 'data_trial') {
      // Do not replace a pre-existing external campaign with an internal one.
      const campaign = incoming.get('utm_campaign') || ctx?.campaign;
      if (!campaign || campaign.startsWith('dc30_')) target.searchParams.set('utm_campaign','dc30_' + route);
    } else {
      window.WSCFunnel?.event('cta_mcp',{surface:'inline'});
    }
    a.href = target.href;
    setTimeout(() => a.setAttribute('href',previous),0);
    if (!qa && window._hmt) window._hmt.push(['_trackEvent','buyer_routes','select',route]);
  }
  document.addEventListener('click',mark);
  document.addEventListener('auxclick',mark);
})();
