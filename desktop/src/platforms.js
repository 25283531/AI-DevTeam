'use strict';
const { isBlockedHost } = require('./netguard');
// 平台注册表（ADR-009：导航白名单 M-11）
// 允许登录流程所需的认证域名；其余站点一律拦截。
// 新增平台：在 PLATFORMS 里加一项即可（hosts 为该平台及其登录/静态资源域名）。

const AUTH_HOSTS = [
  'accounts.google.com', 'myaccount.google.com', 'accounts.youtube.com',
  'appleid.apple.com', 'login.microsoftonline.com', 'login.live.com',
  'auth.openai.com', 'auth0.openai.com',
];

const PLATFORMS = {
  chatgpt: {
    label: 'ChatGPT', group: '国际',
    url: 'https://chatgpt.com/',
    hosts: ['chatgpt.com', 'chat.openai.com', 'platform.openai.com', 'oaistatic.com', 'oaiusercontent.com'],
    selectors: { input: ['#prompt-textarea', "div[contenteditable='true']", 'textarea'], send: ["button[data-testid='send-button']", "button[aria-label*='Send']"] },
  },
  gemini: {
    label: 'Gemini', group: '国际',
    url: 'https://gemini.google.com/app',
    hosts: ['gemini.google.com', 'google.com', 'gstatic.com', 'googleusercontent.com', 'googleapis.com'],
    selectors: { input: ["div.ql-editor[contenteditable='true']", "rich-textarea div[contenteditable='true']", "div[contenteditable='true']"], send: ['button.send-button', "button[aria-label*='Send']"] },
  },
  claude: {
    label: 'Claude', group: '国际',
    url: 'https://claude.ai/',
    hosts: ['claude.ai', 'anthropic.com', 'claudeusercontent.com'],
  },
  grok: {
    label: 'Grok', group: '国际',
    url: 'https://grok.com/',
    hosts: ['grok.com', 'x.ai', 'x.com', 'twitter.com'],
  },
  deepseek: {
    label: 'DeepSeek', group: '国内',
    url: 'https://chat.deepseek.com/',
    hosts: ['deepseek.com', 'deepseek.ai'],
  },
  qwen: {
    label: '通义千问', group: '国内',
    url: 'https://www.tongyi.com/',
    hosts: ['tongyi.com', 'tongyi.aliyun.com', 'qianwen.com', 'chat.qwen.ai', 'aliyun.com', 'alicdn.com', 'taobao.com'],
  },
  doubao: {
    label: '豆包', group: '国内',
    url: 'https://www.doubao.com/chat/',
    hosts: ['doubao.com', 'bytedance.com', 'byteimg.com', 'volccdn.com', 'bytegoofy.com'],
    selectors: { input: ["textarea[data-testid='chat_input_input']", "div[contenteditable='true']", 'textarea'], send: ["button[data-testid='chat_input_send_button']", "button[aria-label*='发送']"] },
  },
  kimi: {
    label: 'Kimi', group: '国内',
    url: 'https://www.kimi.com/',
    hosts: ['kimi.com', 'kimi.moonshot.cn', 'moonshot.cn', 'moonshot.ai'],
  },
  yuanbao: {
    label: '腾讯元宝', group: '国内',
    url: 'https://yuanbao.tencent.com/',
    hosts: ['yuanbao.tencent.com', 'tencent.com', 'qq.com', 'weixin.qq.com', 'gtimg.com', 'qpic.cn'],
  },
  yiyan: {
    label: '文心一言', group: '国内',
    url: 'https://yiyan.baidu.com/',
    hosts: ['yiyan.baidu.com', 'baidu.com', 'bdstatic.com'],
  },
  chatglm: {
    label: '智谱清言', group: '国内',
    url: 'https://chatglm.cn/',
    hosts: ['chatglm.cn', 'zhipuai.cn', 'bigmodel.cn', 'zhipuai.com'],
  },
  xinghuo: {
    label: '讯飞星火', group: '国内',
    url: 'https://xinghuo.xfyun.cn/',
    hosts: ['xfyun.cn', 'sparkdesk.cn'],
  },
  tiangong: {
    label: '天工', group: '国内',
    url: 'https://www.tiangong.cn/',
    hosts: ['tiangong.cn', 'tiangong.net.cn'],
  },
  scnet: {
    label: '超算互联网', group: '国内',
    url: 'https://www.scnet.cn/',
    hosts: ['scnet.cn'],
  },
  muse: {
    label: 'Muse (Meta)', group: '国际',
    url: 'https://muse.ai/',
    hosts: ['muse.ai', 'meta.com', 'facebook.com', 'instagram.com', 'fbcdn.net'],
  },
  custom: {
    label: '自定义 URL', group: '自定义',
    url: '',
    hosts: [],
  },
};

// Canonical host form for exact matching: lowercase, no trailing root dot,
// no IPv6 brackets (URL.hostname keeps them: '[2606:...]'), and IPv6
// literals compressed via the URL parser so expanded and compressed
// spellings of the same address compare equal.
function normalizeHost(raw) {
  let h = String(raw).trim().toLowerCase().replace(/\.$/, '');
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
  if (h.includes(':')) {
    try { h = new URL(`https://[${h}]/`).hostname.replace(/^\[|\]$/g, ''); }
    catch { /* unparseable: keep as-is, exact match will simply fail */ }
  }
  return h;
}

function hostAllowed(urlStr, platform, extraHosts = []) {
  let u;
  try { u = new URL(urlStr); } catch { return false; }
  if (u.protocol === 'about:') return true;
  if (u.protocol !== 'https:') return false;           // 拒绝 http / file / chrome 等
  const host = normalizeHost(u.hostname);
  // 拒绝内网/回环/链路本地/保留地址与本地域名（custom 平台同样适用，
  // extraHosts 不能放行私网目标）。完整范围见 netguard.js。
  if (isBlockedHost(host)) return false;
  if (AUTH_HOSTS.some(h => host === h || host.endsWith('.' + h))) return true;
  // extraHosts (custom platform's own host, derived in the main process)
  // matches EXACTLY only: allowing subdomains would let any subdomain of
  // the custom site (possibly attacker- or tenant-controlled, possibly
  // resolving to a private address) inherit the whitelist.
  const extra = (extraHosts || []).map(normalizeHost);
  if (extra.some(h => host === h)) return true;
  const p = PLATFORMS[platform];
  if (!p) return false;
  return p.hosts.some(h => host === h || host.endsWith('.' + h));
}

module.exports = { PLATFORMS, AUTH_HOSTS, hostAllowed };
