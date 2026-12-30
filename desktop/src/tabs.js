'use strict';
// 标签管理：每个标签 = 一个 WebContentsView + 独立 session partition（同站点多账号隔离）
const { WebContentsView, session } = require('electron');
const crypto = require('crypto');
const { PLATFORMS, hostAllowed } = require('./platforms');

const TAB_BAR_H = 44;

class TabManager {
  constructor(win, accounts, opts = {}) {
    this.win = win;
    this.accounts = accounts;
    this.tabs = new Map();       // tabId -> {id, accountId, platform, view, createdAt}
    this.activeId = null;
    this.layout = opts.layout || { x: 0, y: TAB_BAR_H, width: 0, height: 0 };
    this.onChange = opts.onChange || (() => {});
  }

  setLayout(bounds) {
    this.layout = bounds;
    for (const t of this.tabs.values()) t.view.setBounds(bounds);
  }

  _bounds() {
    const [w, h] = this.win.getContentSize();
    return { x: 0, y: TAB_BAR_H, width: w, height: Math.max(0, h - TAB_BAR_H) };
  }

  create(accountId, platform, opts = {}) {
    const pdef = PLATFORMS[platform];
    if (!pdef) throw new Error(`unknown platform: ${platform}`);
    if (platform === 'custom' && !opts.url) throw new Error('custom platform requires url');
    let extraHosts = opts.extraHosts || [];
    if (platform === 'custom') {
      try { extraHosts = [new URL(opts.url).hostname.toLowerCase()]; } catch { throw new Error('invalid url'); }
    }
    this.accounts.ensure(accountId, platform);
    const partition = this.accounts.partitionOf(accountId);
    const id = 'tab-' + crypto.randomBytes(4).toString('hex');

    const view = new WebContentsView({
      webPreferences: {
        partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
      },
    });
    this.win.contentView.addChildView(view);
    view.setBounds(this._bounds());

    // 导航白名单（M-11）
    view.webContents.on('will-navigate', (e, url) => {
      if (!hostAllowed(url, platform, extraHosts)) {
        console.warn(`[nav] blocked ${url} (platform=${platform})`);
        e.preventDefault();
      }
    });
    view.webContents.setWindowOpenHandler(({ url }) => {
      if (hostAllowed(url, platform, extraHosts)) {
        view.webContents.loadURL(url);
      }
      return { action: 'deny' };
    });

    const tab = { id, accountId, platform, view, partition, extraHosts, createdAt: Date.now() };
    this.tabs.set(id, tab);
    this.activate(id);

    const target = opts.url || pdef.url;
    if (target && target !== 'about:blank') {
      view.webContents.loadURL(target).catch(err => console.warn('[nav] load error:', err.message));
    }
    this.onChange();
    return this.describe(tab);
  }

  describe(tab) {
    const wc = tab.view.webContents;
    return {
      id: tab.id, accountId: tab.accountId, platform: tab.platform, partition: tab.partition,
      url: wc.getURL(), title: wc.getTitle(), loading: wc.isLoading(), active: tab.id === this.activeId,
    };
  }

  list() {
    return [...this.tabs.values()].map(t => this.describe(t));
  }

  get(id) {
    const t = this.tabs.get(id);
    if (!t) throw new Error(`no such tab: ${id}`);
    return t;
  }

  activate(id) {
    if (!this.tabs.has(id)) return;
    this.activeId = id;
    for (const [tid, t] of this.tabs) t.view.setVisible(tid === id);
    this.onChange();
  }

  close(id) {
    const t = this.tabs.get(id);
    if (!t) return false;
    try { this.win.contentView.removeChildView(t.view); } catch {}
    try { t.view.webContents.close(); } catch {}
    this.tabs.delete(id);
    if (this.activeId === id) {
      const next = [...this.tabs.keys()][0] || null;
      this.activeId = null;
      if (next) this.activate(next);
    }
    this.onChange();
    return true;
  }

  async screenshot(id, filePath) {
    const t = this.get(id);
    const img = await t.view.webContents.capturePage();
    require('fs').writeFileSync(filePath, img.toPNG());
    return { path: filePath, bytes: img.toPNG().length };
  }

  // 健康探针：五态（AUTH_OK / AUTH_EXPIRED / CHALLENGE / UI_CHANGED / NETWORK_ERROR）
  async probe(id, selectors = {}) {
    const t = this.get(id);
    const wc = t.view.webContents;
    if (wc.isLoading()) await new Promise(r => wc.once('did-stop-loading', r));
    const url = wc.getURL();
    let info;
    try {
      info = await wc.executeJavaScript(`(() => {
        const q = (sels) => (sels || []).some(s => { try { return !!document.querySelector(s) } catch { return false } });
        return {
          href: location.href,
          title: document.title,
          ready: document.readyState,
          text: (document.body ? document.body.innerText : '').slice(0, 4000),
          hasPassword: !!document.querySelector('input[type=password]'),
          hasInput: q(${JSON.stringify(selectors.input || [])}),
          hasSend: q(${JSON.stringify(selectors.send || [])}),
        };
      })()`, true);
    } catch (e) {
      return { state: 'NETWORK_ERROR', url, error: e.message };
    }
    const text = (info.text || '').toLowerCase();
    if (/captcha|verify you are human|人机验证|请完成验证|challenge/.test(text) || /\/challenge|\/captcha/.test(url)) {
      return { state: 'CHALLENGE', url, title: info.title };
    }
    if (info.hasPassword || /\/(auth|login)\b/.test(url) || /sign in|登录/.test(text.slice(0, 300)) && !info.hasInput) {
      return { state: 'AUTH_EXPIRED', url, title: info.title };
    }
    if (info.hasInput) return { state: 'AUTH_OK', url, title: info.title };
    return { state: 'UI_CHANGED', url, title: info.title };
  }
}

module.exports = { TabManager, TAB_BAR_H };
