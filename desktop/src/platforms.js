'use strict';
// 平台白名单与入口 URL（ADR-009：导航白名单 M-11）
// 允许登录流程所需的认证域名；其余 https 站点一律拦截。

const PLATFORMS = {
  chatgpt: {
    label: 'ChatGPT',
    url: 'https://chatgpt.com/',
    hosts: ['chatgpt.com', 'chat.openai.com', 'auth.openai.com', 'auth0.openai.com', 'platform.openai.com', 'cdn.oaistatic.com', 'oaistatic.com', 'oaiusercontent.com'],
  },
  gemini: {
    label: 'Gemini',
    url: 'https://gemini.google.com/app',
    hosts: ['gemini.google.com', 'accounts.google.com', 'myaccount.google.com', 'www.google.com', 'google.com', 'gstatic.com', 'googleusercontent.com', 'googleapis.com'],
  },
  doubao: {
    label: '豆包',
    url: 'https://www.doubao.com/chat/',
    hosts: ['doubao.com', 'www.doubao.com', 'sso.doubao.com', 'passport.doubao.com', 'passport.bytedance.com', 'bytedance.com', 'byteimg.com', 'volccdn.com'],
  },
};

function hostAllowed(urlStr, platform) {
  let u;
  try { u = new URL(urlStr); } catch { return false; }
  if (u.protocol === 'about:') return true;
  if (u.protocol !== 'https:') return false;           // 拒绝 http / file / chrome 等
  const host = u.hostname.toLowerCase();
  // 拒绝内网地址
  if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
  const p = PLATFORMS[platform];
  if (!p) return false;
  return p.hosts.some(h => host === h || host.endsWith('.' + h));
}

module.exports = { PLATFORMS, hostAllowed };
