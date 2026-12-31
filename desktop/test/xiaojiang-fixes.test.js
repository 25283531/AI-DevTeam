'use strict';
// PR #1 小江 review must-fix regression tests.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { Accounts } = require('../src/accounts');
const { TabManager } = require('../src/tabs');
const { hostAllowed } = require('../src/platforms');
const { isBlockedHost, assertResolvesPublic } = require('../src/netguard');
const { applySessionGuard } = require('../src/session-guard');

// must-fix 1: Electron permissions deny by default
test('session guard denies every permission request/check/device/display-media', () => {
  const handlers = {};
  const ses = {
    setPermissionRequestHandler: (fn) => { handlers.request = fn; },
    setPermissionCheckHandler: (fn) => { handlers.check = fn; },
    setDevicePermissionHandler: (fn) => { handlers.device = fn; },
    setDisplayMediaRequestHandler: (fn) => { handlers.display = fn; },
    webRequest: { onBeforeRequest: (fn) => { handlers.beforeRequest = fn; } },
  };
  applySessionGuard(ses);
  for (const perm of ['media', 'geolocation', 'notifications', 'midi', 'pointerLock',
    'fullscreen', 'clipboard-read', 'openExternal', 'unknown-future-permission']) {
    let granted = null;
    handlers.request({}, perm, (v) => { granted = v; });
    assert.equal(granted, false, perm);
    assert.equal(handlers.check({}, perm), false, perm);
  }
  assert.equal(handlers.device({}), false);
  let display = null;
  handlers.display({}, (v) => { display = v; });
  assert.deepEqual(display, {});
});

test('session guard webRequest cancels private targets and non-https main frame', () => {
  let handler = null;
  const ses = { webRequest: { onBeforeRequest: (fn) => { handler = fn; } } };
  applySessionGuard(ses);
  const check = (url, resourceType = 'subFrame') => {
    let out = null;
    handler({ url, resourceType }, (v) => { out = v.cancel; });
    return out;
  };
  assert.equal(check('https://127.0.0.1/admin'), true);
  assert.equal(check('https://192.168.1.1/'), true);
  assert.equal(check('https://[::1]/'), true);
  assert.equal(check('http://chatgpt.com/', 'mainFrame'), true);
  assert.equal(check('https://chatgpt.com/', 'mainFrame'), false);
  assert.equal(check('https://oaistatic.com/x.js', 'script'), false);
});

test('main.js and tabs.js install the session guard', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  const tabs = fs.readFileSync(path.join(__dirname, '..', 'src', 'tabs.js'), 'utf8');
  assert.match(main, /applySessionGuard\(session\.defaultSession\)/);
  assert.match(tabs, /applySessionGuard\(electronSession\.fromPartition\(partition\)\)/);
});

// must-fix 2: custom platform private-address rejection is complete
test('blocked hosts cover private/loopback/link-local/reserved/local names', () => {
  const blocked = [
    '127.0.0.1', '127.1.2.3', '0.0.0.0', '0.1.2.3', '10.0.0.5', '172.16.0.1',
    '172.31.255.1', '192.168.0.1', '169.254.1.1', '100.64.0.1', '100.127.0.1',
    '192.0.0.1', '192.0.2.1', '198.51.100.1', '203.0.113.1', '198.18.0.1',
    '224.0.0.1', '240.0.0.1', '255.255.255.255',
    '::1', '::', 'fe80::1', 'febf::1', 'fc00::1', 'fd12::1', 'ff02::1',
    '2001:db8::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:192.168.0.1',
    '64:ff9b::a9fe:101', '2002:7f00:1::1',
    'localhost', 'localhost.', 'foo.localhost', 'router.local', 'nas.lan',
    'svc.internal', 'host.home.arpa', 'box.corp',
  ];
  for (const h of blocked) assert.equal(isBlockedHost(h), true, h);
  const publicHosts = ['chatgpt.com', '8.8.8.8', '1.1.1.1', '172.32.0.1',
    '100.128.0.1', '2606:4700:4700::1111', '::ffff:808:808'];
  for (const h of publicHosts) assert.equal(isBlockedHost(h), false, h);
});

test('custom platform cannot whitelist private targets via extraHosts derivation', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-devteam-acct-'));
  const accounts = new Accounts({ dir });
  const win = { contentView: { addChildView() {}, removeChildView() {} } };
  const tabs = new TabManager(win, accounts, {});
  for (const url of ['https://127.0.0.1/', 'https://0x7f.1/', 'https://2130706433/',
    'https://0177.0.0.1/', 'https://[::1]/', 'https://[::ffff:7f00:1]/',
    'https://169.254.169.254/latest/meta-data/', 'https://foo.localhost/',
    'https://router.local/', 'https://100.64.0.1/']) {
    assert.throws(() => tabs.create('c1', 'custom', { url }), /whitelist/, url);
  }
  assert.equal(accounts.get('c1'), null); // zero side effects
  assert.equal(hostAllowed('https://example.com/', 'custom', ['example.com']), true);
  assert.equal(hostAllowed('https://127.0.0.1/', 'custom', ['127.0.0.1']), false);
});

test('assertResolvesPublic rejects private/mixed/failed DNS answers', async () => {
  const priv = async () => [{ address: '192.168.1.10', family: 4 }];
  await assert.rejects(() => assertResolvesPublic('https://rebind.example.com/', priv), /non-public/);
  const mixed = async () => [{ address: '93.184.216.34', family: 4 }, { address: '::1', family: 6 }];
  await assert.rejects(() => assertResolvesPublic('https://rebind.example.com/', mixed), /non-public/);
  const failing = async () => { const e = new Error('nope'); e.code = 'ENOTFOUND'; throw e; };
  await assert.rejects(() => assertResolvesPublic('https://nope.example.com/', failing), /cannot resolve/);
  const pub = async () => [{ address: '93.184.216.34', family: 4 }];
  await assertResolvesPublic('https://example.com/', pub); // resolves: no throw
});

test('custom navigate is blocked when DNS resolves private, loadURL never called', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-devteam-acct-'));
  const accounts = new Accounts({ dir });
  const win = { contentView: { addChildView() {}, removeChildView() {} } };
  const tabs = new TabManager(win, accounts, {
    resolveHost: async () => [{ address: '10.0.0.9', family: 4 }],
  });
  let loaded = null;
  tabs.tabs.set('tab-c', {
    id: 'tab-c', accountId: 'c2', platform: 'custom', role: 'advisory',
    extraHosts: ['rebind.example.com'], health: { state: 'UNKNOWN' },
    view: { webContents: {
      loadURL: async (u) => { loaded = u; },
      getURL: () => loaded || '', getTitle: () => '', isLoading: () => false,
    } },
  });
  await assert.rejects(() => tabs.navigate('tab-c', 'https://rebind.example.com/'), /non-public/);
  assert.equal(loaded, null);
});
