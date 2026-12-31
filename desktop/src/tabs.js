'use strict';
// 标签管理：每个标签 = 一个 WebContentsView + 独立 session partition（同站点多账号隔离）
let WebContentsView = null;
let electronSession = null;
try { ({ WebContentsView, session: electronSession } = require('electron')); } catch { /* plain-node tests: rejection paths run before any view is created */ }
const crypto = require('crypto');
const { PLATFORMS, hostAllowed } = require('./platforms');
const { assertResolvesPublic } = require('./netguard');
const { applySessionGuard } = require('./session-guard');

const TAB_BAR_H = 48;
const HEALTH_LABELS = {
  AUTH_OK: '已登录',
  AUTH_EXPIRED: '登录失效',
  CHALLENGE: '需验证',
  UI_CHANGED: '界面变化',
  NETWORK_ERROR: '网络错误',
  UNKNOWN: '未检查',
};

class TabManager {
  constructor(win, accounts, opts = {}) {
    this.win = win;
    this.accounts = accounts;
    this.tabs = new Map();
    this.activeId = null;
    this.layout = opts.layout || { x: 208, y: TAB_BAR_H, width: 912, height: 824 };
    this.onChange = opts.onChange || (() => {});
    this.resolveHost = opts.resolveHost || null; // injectable for tests
  }

  setLayout(bounds) {
    if (!bounds) return;
    this.layout = {
      x: Math.max(0, Math.round(bounds.x || 0)),
      y: Math.max(0, Math.round(bounds.y || 0)),
      width: Math.max(0, Math.round(bounds.width || 0)),
      height: Math.max(0, Math.round(bounds.height || 0)),
    };
    for (const tab of this.tabs.values()) tab.view.setBounds(this.layout);
  }

  create(accountId, platform, opts = {}) {
    const pdef = PLATFORMS[platform];
    if (!pdef) throw new Error(`unknown platform: ${platform}`);
    if (platform === 'custom' && !opts.url) throw new Error('custom platform requires url');
    if (opts.role && opts.role !== 'advisory') {
      throw new Error('web accounts are advisory only; required reviewers must be local CLI/API agents');
    }

    // extraHosts is never taken from the caller (renderer IPC / control API):
    // a caller-supplied list would let any renderer whitelist arbitrary hosts.
    // The only extra host is derived here, in the main process, from the
    // custom platform's own URL.
    let extraHosts = [];
    if (platform === 'custom') {
      try { extraHosts = [new URL(opts.url).hostname.toLowerCase()]; }
      catch { throw new Error('invalid url'); }
    }

    // Validate the initial URL against the whitelist BEFORE creating the
    // account or the view, so a blocked navigation leaves no side effects.
    const target = opts.url || pdef.url;
    if (target && target !== 'about:blank' && !hostAllowed(target, platform, extraHosts)) {
      throw new Error(`navigation blocked by platform whitelist: ${target}`);
    }

    const account = this.accounts.ensure(accountId, platform, opts.role || 'advisory');
    const existing = [...this.tabs.values()].find(
      (tab) => tab.accountId === accountId && tab.platform === platform,
    );
    if (existing) {
      if (opts.role && opts.role !== existing.role) {
        throw new Error(
          `tab for account ${accountId} already exists with role ${existing.role}; ` +
          `requested role ${opts.role} does not apply`,
        );
      }
      this.activate(existing.id);
      return this.describe(existing);
    }

    if (!WebContentsView) throw new Error('WebContentsView unavailable outside Electron');
    const partition = this.accounts.partitionOf(accountId);
    // Deny-by-default permissions + private-target request blocking on this
    // account's session, installed before the first load.
    if (electronSession) applySessionGuard(electronSession.fromPartition(partition));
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
    view.setBounds(this.layout);

    const tab = {
      id,
      accountId,
      platform,
      platformLabel: pdef.label,
      role: account.role,
      view,
      partition,
      extraHosts,
      health: { state: 'UNKNOWN', label: HEALTH_LABELS.UNKNOWN, checkedAt: null },
      createdAt: Date.now(),
    };
    this.tabs.set(id, tab);
    this._bindEvents(tab);
    this.activate(id);

    if (target && target !== 'about:blank') {
      this._loadGuarded(tab, target).catch((err) => {
        tab.health = {
          state: 'NETWORK_ERROR',
          label: HEALTH_LABELS.NETWORK_ERROR,
          error: err.message,
          checkedAt: new Date().toISOString(),
        };
        this.onChange();
      });
    }
    this.onChange();
    return this.describe(tab);
  }

  // Load after the custom-platform DNS check: a public name resolving to a
  // private address (rebinding) is rejected before Chromium navigates.
  async _loadGuarded(tab, url) {
    if (tab.platform === 'custom') await assertResolvesPublic(url, this.resolveHost || undefined);
    await tab.view.webContents.loadURL(url);
  }

  _bindEvents(tab) {
    const wc = tab.view.webContents;
    const guardNav = (event, url) => {
      if (!hostAllowed(url, tab.platform, tab.extraHosts)) {
        console.warn(`[nav] blocked ${url} (platform=${tab.platform})`);
        event.preventDefault();
        return;
      }
      if (tab.platform === 'custom') {
        // Redirect / in-page navigation hops only got the synchronous
        // literal-host check above; a whitelisted name can still resolve
        // (or rebind) to a private address. Cancel the hop and re-run
        // the DNS check before loading it ourselves. Programmatic
        // loadURL does not fire will-navigate, so this cannot loop.
        event.preventDefault();
        this._loadGuarded(tab, url).catch((err) => {
          console.warn(`[nav] blocked ${url} (platform=custom): ${err.message}`);
        });
      }
    };
    wc.on('will-navigate', guardNav);
    wc.on('will-redirect', guardNav); // server redirects don't fire will-navigate
    wc.setWindowOpenHandler(({ url }) => {
      if (hostAllowed(url, tab.platform, tab.extraHosts)) this._loadGuarded(tab, url).catch(() => {});
      return { action: 'deny' };
    });
    wc.on('did-start-loading', () => this.onChange());
    wc.on('did-stop-loading', () => this.onChange());
    wc.on('did-navigate', () => this.onChange());
    wc.on('did-navigate-in-page', () => this.onChange());
    wc.on('page-title-updated', () => this.onChange());
    wc.on('did-fail-load', (_event, errorCode, errorDescription, _url, isMainFrame) => {
      if (!isMainFrame || errorCode === -3) return;
      tab.health = {
        state: 'NETWORK_ERROR',
        label: HEALTH_LABELS.NETWORK_ERROR,
        error: `${errorCode} ${errorDescription}`,
        checkedAt: new Date().toISOString(),
      };
      this.onChange();
    });
  }

  describe(tab) {
    const wc = tab.view.webContents;
    return {
      id: tab.id,
      accountId: tab.accountId,
      platform: tab.platform,
      platformLabel: tab.platformLabel,
      role: tab.role,
      partition: tab.partition,
      url: wc.getURL(),
      title: wc.getTitle(),
      loading: wc.isLoading(),
      active: tab.id === this.activeId,
      health: tab.health,
    };
  }

  list() {
    return [...this.tabs.values()].map((tab) => this.describe(tab));
  }

  get(id) {
    const tab = this.tabs.get(id);
    if (!tab) throw new Error(`no such tab: ${id}`);
    return tab;
  }

  activate(id) {
    if (!this.tabs.has(id)) return false;
    this.activeId = id;
    for (const [tabId, tab] of this.tabs) tab.view.setVisible(tabId === id);
    this.onChange();
    return true;
  }

  async navigate(id, url) {
    const tab = this.get(id);
    if (!hostAllowed(url, tab.platform, tab.extraHosts)) {
      throw new Error(`navigation blocked by platform whitelist: ${url}`);
    }
    if (tab.platform === 'custom') await assertResolvesPublic(url, this.resolveHost || undefined);
    await tab.view.webContents.loadURL(url);
    this.onChange();
    return this.describe(tab);
  }

  async reload(id) {
    const tab = this.get(id);
    if (tab.platform === 'custom') {
      // Re-check resolution before reloading: DNS may have rebound to a
      // private address since the page first loaded.
      const url = tab.view.webContents.getURL();
      if (url && url !== 'about:blank') {
        if (!hostAllowed(url, tab.platform, tab.extraHosts)) {
          throw new Error(`navigation blocked by platform whitelist: ${url}`);
        }
        await assertResolvesPublic(url, this.resolveHost || undefined);
      }
    }
    tab.view.webContents.reload();
    return true;
  }

  close(id) {
    const tab = this.tabs.get(id);
    if (!tab) return false;
    try { this.win.contentView.removeChildView(tab.view); } catch {}
    try { tab.view.webContents.close(); } catch {}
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
    const tab = this.get(id);
    const img = await tab.view.webContents.capturePage();
    require('fs').writeFileSync(filePath, img.toPNG());
    return { path: filePath, bytes: img.toPNG().length };
  }

  // 健康探针：五态（AUTH_OK / AUTH_EXPIRED / CHALLENGE / UI_CHANGED / NETWORK_ERROR）
  async probe(id, selectors = {}) {
    const tab = this.get(id);
    const wc = tab.view.webContents;
    const defaults = PLATFORMS[tab.platform]?.selectors || {
      input: ['textarea', "div[contenteditable='true']"],
      send: ["button[type='submit']"],
    };
    const merged = {
      input: selectors.input?.length ? selectors.input : defaults.input,
      send: selectors.send?.length ? selectors.send : defaults.send,
    };

    if (wc.isLoading()) {
      await Promise.race([
        new Promise((resolve) => wc.once('did-stop-loading', resolve)),
        new Promise((resolve) => setTimeout(resolve, 10000)),
      ]);
    }

    const url = wc.getURL();
    let info;
    try {
      info = await wc.executeJavaScript(`(() => {
        const q = (sels) => (sels || []).some((s) => {
          try { return !!document.querySelector(s); } catch { return false; }
        });
        return {
          href: location.href,
          title: document.title,
          ready: document.readyState,
          text: (document.body ? document.body.innerText : '').slice(0, 4000),
          hasPassword: !!document.querySelector('input[type=password]'),
          hasInput: q(${JSON.stringify(merged.input || [])}),
          hasSend: q(${JSON.stringify(merged.send || [])}),
        };
      })()`, true);
    } catch (e) {
      return this._setHealth(tab, {
        state: 'NETWORK_ERROR', url, error: e.message,
        hasInput: false, hasSend: false,
      });
    }

    const text = (info.text || '').toLowerCase();
    let state;
    if (/captcha|verify you are human|人机验证|请完成验证/.test(text) || /\/challenge|\/captcha/.test(url)) {
      state = 'CHALLENGE';
    } else if (info.hasPassword || /\/(auth|login)\b/.test(url) || (/sign in|登录/.test(text.slice(0, 300)) && !info.hasInput)) {
      state = 'AUTH_EXPIRED';
    } else if (info.hasInput) {
      state = 'AUTH_OK';
    } else {
      state = 'UI_CHANGED';
    }
    return this._setHealth(tab, {
      state,
      url,
      title: info.title,
      hasInput: !!info.hasInput,
      hasSend: !!info.hasSend,
    });
  }

  _setHealth(tab, result) {
    tab.health = {
      ...result,
      label: HEALTH_LABELS[result.state] || result.state,
      checkedAt: new Date().toISOString(),
    };
    this.onChange();
    return tab.health;
  }
}

module.exports = { TabManager, TAB_BAR_H, HEALTH_LABELS };
