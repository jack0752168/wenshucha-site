'use strict';

const $ = id => document.getElementById(id);
const api = '/api/mcp-trial/';
const wechatStep = 'wsc-trial-wechat-continued';
const panels = ['start', 'verification', 'wechat', 'waiting', 'result'];
let panel = 'start';
let current;
let pollTimer;
let revision = 0;

function message(text) {
    $('message').textContent = text;
}

function show(id) {
    if (id === panel) return;
    for (const name of panels) $(name).hidden = name !== id;
    panel = id;
    $(id).querySelector('h2[tabindex]')?.focus();
}

function continued() {
    try { return sessionStorage.getItem(wechatStep) === '1'; } catch { return false; }
}
let wechatContinued = continued();

function setContinued(value) {
    wechatContinued = value;
    try {
        if (value) sessionStorage.setItem(wechatStep, '1');
        else sessionStorage.removeItem(wechatStep);
    } catch { /* Continue in memory if the browser disables session storage. */ }
}

async function request(path, body) {
    const sending = body !== undefined;
    const response = await fetch(api + path, {
        method: sending ? 'POST' : 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: sending ? {'Content-Type': 'application/json'} : {},
        body: sending ? JSON.stringify(body) : undefined,
    });
    let data;
    try { data = await response.json(); } catch {
        throw Error('服务暂不可用，请稍后再试。');
    }
    if (!response.ok) {
        const error = Error(data.error || '暂时无法完成，请稍后重试。');
        error.status = response.status;
        throw error;
    }
    return data;
}

const guides = {
    workbuddy: ['connect/#workbuddy', 'WorkBuddy'],
    claude: ['connect/#claude', 'Claude'],
    chatgpt: ['connect/#chatgpt', 'ChatGPT'],
    cursor: ['quickstart/#cursor', 'Cursor'],
    'claude-code': ['quickstart/#claude-code', 'Claude Code'],
    desktop: ['quickstart/#claude-desktop', 'Claude Desktop'],
    other: ['connect/#more', '其他客户端'],
};
let suggested = false;
function config() {
    if (panel !== 'result' || current?.state !== 'active') return;
    if (!suggested) {
        // A channel is a hint only. Never change the submitted attribution.
        const hint = $('mcp-market')?.value;
        if (!$('client').value && Object.hasOwn(guides, hint)) $('client').value = hint;
        suggested = true;
    }
    const choice = $('client').value;
    for (const part of document.querySelectorAll('[data-help]')) {
        part.hidden = !part.dataset.help.split(' ').includes(choice);
    }
    const [path, name] = guides[choice] || ['connect/#where', '各客户端'];
    $('client-guide').href = '/mcp/' + path;
    $('client-guide').textContent = '查看 ' + name + ' 接入步骤 ↗';
    $('copy-feedback').textContent = '';
    $('private-key').open = $('private-config').open = false;
    const {key} = current;
    const url = 'https://mcp.wenshucha.com/mcp';
    const headers = {'x-api-key': key};
    let server;
    switch (choice) {
        case 'workbuddy':
            server = {type: 'streamableHttp', url, headers: {Authorization: 'Bearer ' + key}, timeout: 60000};
            break;
        case 'desktop':
            server = {command: 'npx', args: ['-y', 'mcp-remote', url, '--header', 'x-api-key:' + key]};
            break;
        case 'claude-code':
            server = {type: 'http', url, headers};
            break;
        case 'cursor':
            server = {url, headers};
            break;
    }
    $('config').value = server ? JSON.stringify({mcpServers: {wenshucha: server}}, null, 2) : '';
    $('private-config').hidden = $('copy-config').hidden = !server;
    const direct = !server || choice === 'workbuddy';
    $('copy-key').classList.toggle('secondary', !direct);
    $('copy-config').classList.toggle('secondary', direct);
    $('copy-config').textContent = direct ? '复制手动配置' : '复制完整配置';
}

function display(data) {
    clearTimeout(pollTimer);
    current = data;
    const ref = /^WS-[0-9A-F]{12}$/.test(data.trial_ref || '') ? data.trial_ref : '';
    $('trial-ref').textContent = ref ? ' ' + ref : '';
    $('receipt-ref').hidden = !ref;
    $('receipt-ref').textContent = ref ? '开通或续费时可向商务提供试用编号 ' + ref + '，无需发送 Key。' : '';
    if (data.state === 'pending' || data.state === 'active') {
        if (!wechatContinued) {
            if (panel !== 'wechat') message('');
            show('wechat');
        } else if (data.state === 'pending') {
            message('');
            show('waiting');
        } else {
            $('key').value = data.key;
            $('expiry').textContent = data.expires;
            show('result');
            config();
            message('每次工具返回中的 _quota 可查看余量。');
        }
        if (data.state === 'pending') schedulePoll(3500);
    } else if (data.state === 'verification') {
        show('verification');
    } else if (data.state === 'expired') {
        show('start');
        message(data.message + '原到期日：' + data.expires);
    }
}

function schedulePoll(delay) {
    clearTimeout(pollTimer);
    const version = revision;
    pollTimer = setTimeout(() => refreshStatus(version, true), delay);
}

async function refreshStatus(version, retry) {
    try {
        const data = await request('status');
        if (version === revision) display(data);
    } catch (error) {
        if (version !== revision || !retry) return;
        if (error.status === 401) {
            current = undefined;
            show('start');
            message('验证会话已过期。请用原邮箱重新验证，以取回同一把 Key。');
            return;
        }
        message(error.message + ' 无需重复领取，可以稍后刷新。');
        schedulePoll(12000);
    }
}

$('profile-form').addEventListener('submit', async event => {
    event.preventDefault();
    ++revision;
    $('send').disabled = true;
    message('正在发送验证码…');
    try {
        const body = Object.fromEntries(new FormData(event.currentTarget));
        body.consent = $('consent').checked;
        await request('request', body);
        setContinued(false);
        current = undefined;
        $('email-display').textContent = body.email;
        $('code').value = '';
        show('verification');
        $('code').focus();
        message('请查看验证码邮件。');
    } catch (error) {
        message(error.message);
    } finally {
        $('send').disabled = false;
    }
});

$('code-form').addEventListener('submit', async event => {
    event.preventDefault();
    const version = ++revision;
    $('verify').disabled = true;
    message('正在验证…');
    try {
        const data = await request('verify', {code: $('code').value.trim()});
        if (version === revision) display(data);
    } catch (error) {
        if (version === revision) message(error.message);
    } finally {
        $('verify').disabled = false;
    }
});

$('continue-claim').addEventListener('click', () => {
    if (!current) return;
    setContinued(true);
    display(current);
});

$('back').addEventListener('click', () => {
    ++revision;
    clearTimeout(pollTimer);
    show('start');
    message('如需重新发送，请与上次发送间隔至少一分钟。');
});

$('client').addEventListener('change', config);
async function copyField(id) {
    if (panel !== 'result' || current?.state !== 'active' || !$(id).value) return;
    const choice = $('client').value;
    try {
        await navigator.clipboard.writeText($(id).value);
        if (choice !== $('client').value) return;
        $('copy-feedback').textContent = id === 'config'
            ? '已复制含密钥的配置，请只粘贴到本机 MCP 配置中。'
            : choice === 'workbuddy' ? '已复制。请粘贴到「连接文书查」的 API Key 栏。'
            : '密钥已复制。请粘贴到授权或配置窗口，勿发到聊天中。';
    } catch {
        if (choice !== $('client').value) return;
        $('private-' + id).open = true;
        $(id).focus();
        $(id).select();
        $('copy-feedback').textContent = '自动复制不可用，请长按或使用复制快捷键复制所选内容。';
    }
}
$('copy-key').addEventListener('click', () => copyField('key'));
$('copy-config').addEventListener('click', () => copyField('config'));
$('copy-wechat').addEventListener('click', async () => {
    const number = $('wechat-number').textContent.trim();
    try {
        await navigator.clipboard.writeText(number);
        message('已复制。请在微信搜索该号码。');
    } catch {
        message('请长按复制号码 ' + number + '，或直接在微信搜索。');
    }
});

refreshStatus(revision, false);
