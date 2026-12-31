'use strict';
const { app, BrowserWindow, ipcMain, session } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Accounts, baseDir } = require('./accounts');
const { TabManager, TAB_BAR_H } = require('./tabs');
const { PLATFORMS } = require('./platforms');
const { applySessionGuard } = require('./session-guard');

const SMOKE = process.argv.includes('--smoke');
let win = null;
let tabs = null;
let accounts = null;
let controlServer = null;
let controlInfo = null;
let initialNewTabPlatform = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: !SMOKE,
    title: 'AI DevTeam',
    backgroundColor: '#101418',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  // WebContentsView bounds are reported by the renderer from #webview-slot,
  // so sidebar/inspector/alert layout changes stay in sync with the shell UI.
  win.on('closed', () => { win = null; });
}

function broadcast() {
  if (win && !win.isDestroyed()) {
    win.webContents.send('tabs:changed', {
      tabs: tabs ? tabs.list() : [],
      accounts: accounts ? accounts.list() : [],
      activeId: tabs ? tabs.activeId : null,
    });
  }
}

function openNewTabDialog(platform = null) {
  initialNewTabPlatform = platform;
  const dlg = new BrowserWindow({
    width: 560, height: 640, parent: win, modal: true, resizable: false,
    title: '新建账号会话', backgroundColor: '#1a2027',
    webPreferences: {
      preload: path.join(__dirname, 'newtab-preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  dlg.setMenuBarVisibility(false);
  dlg.loadFile(path.join(__dirname, 'newtab.html'));
  return true;
}

function registerIpc() {
  ipcMain.handle('tabs:list', () => ({ tabs: tabs.list(), accounts: accounts.list(), activeId: tabs.activeId }));
  ipcMain.handle('tabs:create', (_e, { accountId, platform, url, role }) => {
    // extraHosts is deliberately not accepted from the renderer: the main
    // process derives any extra host itself (custom platform URL only).
    const d = tabs.create(accountId, platform, { url, role });
    broadcast();
    return d;
  });
  ipcMain.handle('tabs:close', (_e, id) => { const ok = tabs.close(id); broadcast(); return ok; });
  ipcMain.handle('tabs:activate', (_e, id) => { const ok = tabs.activate(id); broadcast(); return ok; });
  ipcMain.handle('tabs:reload', (_e, id) => tabs.reload(id));
  ipcMain.handle('tabs:probe', async (_e, id) => { const result = await tabs.probe(id); broadcast(); return result; });
  ipcMain.on('layout:update', (_e, bounds) => { if (tabs) tabs.setLayout(bounds); });
  ipcMain.handle('accounts:list', () => accounts.list());
  ipcMain.handle('app:info', () => ({ baseDir: baseDir(), platforms: Object.fromEntries(Object.entries(PLATFORMS).map(([k, v]) => [k, { label: v.label, url: v.url, group: v.group || '' }])) }));
  // 新建标签弹窗（独立窗口，避免被 WebContentsView 盖住）
  ipcMain.handle('newtab:open', (_e, platform) => openNewTabDialog(platform));
  ipcMain.handle('newtab:initial-platform', () => initialNewTabPlatform);
  ipcMain.handle('newtab:platforms', () => Object.entries(PLATFORMS).map(([k, v]) => ({ key: k, label: v.label, group: v.group || '', url: v.url })));
  ipcMain.handle('newtab:create', (e, payload) => {
    const d = tabs.create(payload.accountId, payload.platform, { url: payload.url, role: payload.role });
    broadcast();
    const w = require('electron').BrowserWindow.fromWebContents(e.sender);
    if (w && !w.isDestroyed()) w.close();
    return d;
  });
  ipcMain.handle('newtab:cancel', (e) => {
    const w = require('electron').BrowserWindow.fromWebContents(e.sender);
    if (w && !w.isDestroyed()) w.close();
    return true;
  });
}

// ---------------- 本地控制 API（127.0.0.1 + token，M-10） ----------------
function startControlApi() {
  const token = crypto.randomBytes(24).toString('hex');
  controlServer = http.createServer(async (req, res) => {
    const host = String(req.headers.host || '').toLowerCase();
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) { res.writeHead(403); return res.end(JSON.stringify({ error: 'forbidden host' })); }
    const auth = req.headers['authorization'] || '';
    if (auth !== `Bearer ${token}`) { res.writeHead(401); return res.end(JSON.stringify({ error: 'unauthorized' })); }
    const url = new URL(req.url, 'http://127.0.0.1');
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (Buffer.byteLength(body) > 1024 * 1024) return send(413, { error: 'request body too large' });
    }
    let payload = {};
    if (body) { try { payload = JSON.parse(body); } catch { return send(400, { error: 'bad json' }); } }
    const seg = url.pathname.split('/').filter(Boolean); // e.g. ['tabs','tab-xxx','eval']
    try {
      if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true, tabs: tabs.list().length, accounts: accounts.list().length });
      if (req.method === 'GET' && url.pathname === '/tabs') return send(200, { tabs: tabs.list() });
      if (req.method === 'POST' && url.pathname === '/tabs') {
        const d = tabs.create(payload.accountId, payload.platform, { url: payload.url, role: payload.role });
        broadcast();
        return send(200, d);
      }
      if (seg[0] === 'tabs' && seg[1]) {
        const id = seg[1];
        if (req.method === 'DELETE' && seg.length === 2) { tabs.close(id); broadcast(); return send(200, { ok: true }); }
        if (req.method === 'POST' && seg[2] === 'activate') { tabs.activate(id); broadcast(); return send(200, { ok: true }); }
        if (req.method === 'POST' && seg[2] === 'navigate') {
          return send(200, await tabs.navigate(id, payload.url));
        }
        if (req.method === 'POST' && seg[2] === 'eval') {
          const t = tabs.get(id);
          const v = await t.view.webContents.executeJavaScript(payload.js, true);
          return send(200, { result: v });
        }
        if (req.method === 'POST' && seg[2] === 'text') {
          const t = tabs.get(id);
          const v = await t.view.webContents.executeJavaScript('document.body ? document.body.innerText : ""', true);
          return send(200, { text: v });
        }
        if (req.method === 'POST' && seg[2] === 'screenshot') {
          const dir = path.join(baseDir(), 'screenshots');
          fs.mkdirSync(dir, { recursive: true });
          const name = path.basename(String(payload.path || `${id}-${Date.now()}.png`));
          const target = path.join(dir, name.endsWith('.png') ? name : `${name}.png`);
          const r = await tabs.screenshot(id, target);
          return send(200, r);
        }
        if (req.method === 'POST' && seg[2] === 'type') {
          // 用 CDP Input.insertText 输入（会触发 beforeinput/input，前端框架可感知）
          const t = tabs.get(id);
          const wc = t.view.webContents;
          wc.focus();
          if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
          await wc.debugger.sendCommand('Input.insertText', { text: payload.text || '' });
          return send(200, { ok: true, chars: (payload.text || '').length });
        }
        if (req.method === 'POST' && seg[2] === 'enter') {
          const t = tabs.get(id);
          const wc = t.view.webContents;
          wc.focus();
          if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
          await wc.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'rawKeyDown', windowsVirtualKeyCode: 13, key: 'Enter', code: 'Enter', text: '\r' });
          await wc.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'char', text: '\r' });
          await wc.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', windowsVirtualKeyCode: 13, key: 'Enter', code: 'Enter' });
          return send(200, { ok: true });
        }
        if (req.method === 'POST' && seg[2] === 'key') {
          const t = tabs.get(id);
          const wc = t.view.webContents;
          wc.focus();
          const key = payload.key || 'Enter';
          const code = payload.code || key;
          wc.sendInputEvent({ type: 'keyDown', keyCode: key });
          if (key === 'Enter') wc.sendInputEvent({ type: 'char', keyCode: '\r' });
          wc.sendInputEvent({ type: 'keyUp', keyCode: key });
          return send(200, { ok: true, key, code });
        }
        if (req.method === 'POST' && seg[2] === 'probe') {
          const t = tabs.get(id);
          const r = await tabs.probe(id, payload.selectors || {});
          return send(200, r);
        }
        if (req.method === 'GET' && seg[2] === 'state') {
          const t = tabs.get(id);
          return send(200, tabs.describe(t));
        }
      }
      return send(404, { error: 'not found' });
    } catch (e) {
      return send(500, { error: e.message });
    }
  });
  return new Promise(resolve => {
    controlServer.listen(0, '127.0.0.1', () => {
      const port = controlServer.address().port;
      controlInfo = { port, token, pid: process.pid, started_at: new Date().toISOString() };
      const dir = baseDir();
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'control.json'), JSON.stringify(controlInfo, null, 2), { encoding: 'utf8', mode: 0o600 });
      console.log(`[control] http://127.0.0.1:${port} (token written to control.json)`);
      resolve(controlInfo);
    });
  });
}

// ---------------- 冒烟测试（--smoke） ----------------
async function smoke() {
  const out = { started_at: new Date().toISOString(), checks: {} };
  const ok = (name, cond, detail) => { out.checks[name] = { ok: !!cond, detail }; return !!cond; };

  const a = tabs.create('smoke-a', 'chatgpt', { url: 'about:blank' });
  const b = tabs.create('smoke-b', 'chatgpt', { url: 'about:blank' });
  ok('two_tabs_same_platform', tabs.list().length === 2 && a.platform === b.platform, tabs.list().map(t => `${t.id}:${t.accountId}:${t.partition}`));
  ok('distinct_partitions', a.partition !== b.partition && a.partition === 'persist:acct-smoke-a' && b.partition === 'persist:acct-smoke-b', [a.partition, b.partition]);

  const sesA = session.fromPartition(a.partition);
  const sesB = session.fromPartition(b.partition);
  await sesA.cookies.set({ url: 'https://example.com', name: 'iso', value: 'A', expirationDate: Math.floor(Date.now() / 1000) + 3600 });
  const gotA = await sesA.cookies.get({ url: 'https://example.com', name: 'iso' });
  const gotB = await sesB.cookies.get({ url: 'https://example.com', name: 'iso' });
  ok('cookie_isolated', gotA.length === 1 && gotB.length === 0, { A: gotA.length, B: gotB.length });
  await sesA.cookies.remove('https://example.com', 'iso');

  // 控制 API
  if (controlInfo) {
    const res = await fetch(`http://127.0.0.1:${controlInfo.port}/health`, { headers: { authorization: `Bearer ${controlInfo.token}` } });
    const j = await res.json();
    ok('control_api_health', res.status === 200 && j.ok === true, j);
    const res401 = await fetch(`http://127.0.0.1:${controlInfo.port}/health`);
    ok('control_api_requires_token', res401.status === 401, res401.status);
  }

  const pass = Object.values(out.checks).every(c => c.ok);
  out.passed = pass;
  out.finished_at = new Date().toISOString();
  const p = path.join(baseDir(), 'smoke-result.json');
  fs.mkdirSync(baseDir(), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(out, null, 2), 'utf8');
  console.log('SMOKE_RESULT ' + JSON.stringify(out));
  return pass;
}

app.whenReady().then(async () => {
  applySessionGuard(session.defaultSession); // shell windows: deny-by-default
  accounts = new Accounts();
  createWindow();
  tabs = new TabManager(win, accounts, { onChange: broadcast });
  registerIpc();
  await startControlApi();
  broadcast();

  if (SMOKE) {
    let pass = false;
    try { pass = await smoke(); } catch (e) { console.error('SMOKE_ERROR', e); }
    setTimeout(() => app.exit(pass ? 0 : 1), 300);
  }
});

app.on('window-all-closed', () => { app.quit(); });
app.on('before-quit', () => {
  if (controlServer) try { controlServer.close(); } catch {}
  try { fs.unlinkSync(path.join(baseDir(), 'control.json')); } catch {}
});
