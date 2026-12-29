// Keep only allowlisted channel labels in this tab. Never store raw URLs, queries or credentials.
(function () {
    'use strict';
    const names = {"workbuddy": "WorkBuddy", "tencentcloud": "腾讯云 MCP 广场", "wps": "WPS Comate", "trae": "TRAE Work", "xiaohuanxiong": "商汤小浣熊", "yoyo": "荣耀 YOYO Claw", "autoclaw": "智谱 AutoClaw", "dumate": "百度搭子", "mcpworld": "百度 MCP World", "qwenwork": "千问办公", "doubao": "豆包", "coze": "扣子", "qoder": "QoderWork", "teleagent": "天翼 TeleAgent", "skillhub": "腾讯 SkillHub", "modelscope": "魔搭", "dify": "Dify", "kimi": "Kimi", "minimax_code": "MiniMax Code", "deepseek_harness": "DeepSeek Harness", "openclaw": "OpenClaw", "smithery": "Smithery", "claude": "Claude", "chatgpt": "ChatGPT", "codex": "Codex", "cursor": "Cursor", "antigravity": "Antigravity", "hermes": "Hermes", "cherry_studio": "Cherry Studio", "bailian": "阿里云百炼", "huawei": "华为云", "volcengine": "火山引擎", "yuanbao": "腾讯元宝", "github": "GitHub", "case_skill": "案例研究技能（平台未知）", "skill_bundle": "技能包（平台未知）", "zcode": "Zcode", "myagents": "MyAgents", "glama": "Glama", "mcpmarket_cn": "中文 MCP 市场", "mcp_registry": "MCP Registry", "remotemcp": "RemoteMCP", "maaslink": "MaaSLink", "awesome_china_mcp": "Awesome China MCP", "awesome_mcp_zh": "Awesome MCP ZH"};
    const aliases = {mcpmarket:'mcpmarket_cn',registry:'mcp_registry',remote_mcp:'remotemcp',baidu_dumate:'dumate',baidu_mcp:'mcpworld',mcp_world:'mcpworld',baidu_mcpworld:'mcpworld',tencent_cloud:'tencentcloud',wps_comate:'wps',trae_work:'trae',qwen_work:'qwenwork',qoderwork:'qoder',teleai:'teleagent',dsh:'deepseek_harness',minimax:'minimax_code',kimi_work:'kimi',claude_code:'claude',cherrystudio:'cherry_studio',smithery_ai:'smithery'};
    const referrals = {'glama.ai':'glama','registry.modelcontextprotocol.io':'mcp_registry','mcpmarket.cn':'mcpmarket_cn','remotemcp.net':'remotemcp','rightmaas.com':'maaslink','workbuddy.cn':'workbuddy','developer.cloud.tencent.com':'tencentcloud','comate.wps.cn':'wps','trae.cn':'trae','xiaohuanxiong.com':'xiaohuanxiong','autoclaw.zhipuai.cn':'autoclaw','mcpworld.com':'mcpworld','qwenwork.cn':'qwenwork','doubao.com':'doubao','coze.cn':'coze','qoder.com':'qoder','teleai.com.cn':'teleagent','skillhub.cn':'skillhub','modelscope.cn':'modelscope','marketplace.dify.ai':'dify','kimi.com':'kimi','code.minimax.cn':'minimax_code','smithery.ai':'smithery','github.com':'github','chatgpt.com':'chatgpt','claude.ai':'claude','yuanbao.tencent.com':'yuanbao'};
    const valid = v => typeof v === 'string' && Object.hasOwn(names,v);
    const key='wsc-market-session-v1';
    const params=new URLSearchParams(location.search);
    let touch=null;
    const qa=params.get('wsc_qa')==='1';
    try {
        const prev=JSON.parse(sessionStorage.getItem(key));
        if (prev && valid(prev.source) && ['tag','referrer'].includes(prev.via) && prev.until>Date.now()) touch=prev;
    } catch {}
    const tag=(params.get('utm_source')||'').toLowerCase().replaceAll('-','_');
    let referred='';
    try {
        const host=new URL(document.referrer).hostname;
        referred=Object.keys(referrals).find(d=>host===d||host.endsWith('.'+d))||'';
    } catch {}
    if (qa || (tag && !valid(tag) && !Object.hasOwn(aliases,tag))) touch=null;
    else if (tag) touch={source:valid(tag)?tag:aliases[tag],via:'tag',until:Date.now()+1800000};
    else if (referred) touch={source:referrals[referred],via:'referrer',until:Date.now()+1800000};
    try {
        if (touch) sessionStorage.setItem(key,JSON.stringify(touch));
        else sessionStorage.removeItem(key);
    } catch {}
    const select=document.getElementById('mcp-market');
    if (select) {
        for(const [id,name] of Object.entries(names)) select.add(new Option(name,id));
        select.value=touch?.source||'';
        const method=document.getElementById('mcp-market-method');
        method.value=touch?.via||'manual';
        select.addEventListener('change',()=>{method.value='manual';});
    }
    const memo=document.getElementById('mcp-market-memo');
    if (memo && touch) {
        memo.textContent='通过 '+names[touch.source]+' 了解文书查？联系商务时可备注 MCP-'+touch.source+'，方便核对开通来源。';
        memo.hidden=false;
    }
})();
