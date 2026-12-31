'use strict';
// PR #1 小江复审残留 2 条 regression tests:
// 1. extraHosts 子域/重定向私网绕过 + IPv6 非公网段缺失
// (timeout_s 校验在 batch0/tests/test_stage_contract.py)

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { Accounts } = require('../src/accounts');
const { TabManager } = require('../src/tabs');
const { hostAllowed } = require('../src/platforms');
const { isBlockedHost, isBlockedAddress } = require('../src/netguard');

test('extraHosts matches exactly: subdomains do not inherit the whitelist', () => {
  assert.equal(hostAllowed('https://example.com/', 'custom', ['example.com']), true);
  assert.equal(hostAllowed('https://example.com./', 'custom', ['example.com']), true);
  for (const url of [
    'https://sub.example.com/',           // subdomain of the custom host
    'https://deep.sub.example.com/',
    'https://example.com.evil.com/',     // suffix impersonation
    'https://notexample.com/',
    'https://example.com@evil.com/',     // userinfo impersonation
  ]) {
    assert.equal(hostAllowed(url, 'custom', ['example.com']), false, url);
  }
  // Named-platform and auth hosts keep their intended subdomain behaviour.
  assert.equal(hostAllowed('https://chat.openai.com/', 'chatgpt', []), true);
});

test('IPv6 non-public ranges are complete (fail-closed outside 2000::/3)', () => {
  const blocked = [
    // previously missing segments
    'fec0::1', 'feff::1',                 // fec0::/10 site-local (deprecated)
    '2001::1', '2001:0:4136:e378:8000:63bf:3fff:fdd2', // 2001::/32 Teredo
    '64:ff9b:1::a9fe:101',                // 64:ff9b:1::/48 local-use NAT64
    // other special-purpose ranges inside/outside global unicast
    '2001:2::1',                          // benchmarking
    '2001:20::1', '2001:2f::1',           // ORCHIDv2 2001:20::/28
    '2001:db8::1', '3fff::1',             // documentation
    '2002:808:808::1',                    // 6to4 even embedding a public IPv4
    '5f00::1',                            // SRv6 SIDs
    '100::1', '64:ff9b::808:808',         // discard-only / NAT64 public embed
    '::ffff:808:808',                     // IPv4-mapped, even public
    '::', '::1', 'fc00::1', 'fd00::1', 'fe80::1', 'ff02::1',
  ];
  for (const h of blocked) {
    assert.equal(isBlockedHost(h), true, h);
    assert.equal(isBlockedAddress(h), true, h);
    assert.equal(hostAllowed(`https://[${h}]/`, 'custom', [h]), false, h);
  }
  const publicHosts = ['2606:4700:4700::1111', '2001:4860:4860::8888',
    '2400:3200::1', '2a00:1450:4000::1'];
  for (const h of publicHosts) assert.equal(isBlockedHost(h), false, h);
});

// Build a TabManager with one fake custom tab whose webContents records
// event handlers and loadURL calls, so will-navigate / will-redirect
// guard behaviour can be exercised without Electron.
function fakeCustomTab(resolveHost) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-devteam-acct-'));
  const accounts = new Accounts({ dir });
  const win = { contentView: { addChildView() {}, removeChildView() {} } };
  const tabs = new TabManager(win, accounts, { resolveHost });
  const handlers = {};
  const loaded = [];
  const tab = {
    id: 'tab-c', accountId: 'c9', platform: 'custom', role: 'advisory',
    extraHosts: ['example.com'], health: { state: 'UNKNOWN' },
    view: { webContents: {
      on: (name, fn) => { handlers[name] = fn; },
      setWindowOpenHandler: (fn) => { handlers.windowOpen = fn; },
      loadURL: async (u) => { loaded.push(u); },
      getURL: () => loaded[loaded.length - 1] || 'https://example.com/',
      getTitle: () => '', isLoading: () => false,
      reload: () => { loaded.push('RELOAD'); },
    } },
  };
  tabs.tabs.set(tab.id, tab);
  tabs._bindEvents(tab);
  return { tabs, tab, handlers, loaded };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('custom redirect/navigate hops are DNS-rechecked: private target never loads', async () => {
  const priv = async () => [{ address: '192.168.1.10', family: 4 }];
  const { handlers, loaded } = fakeCustomTab(priv);
  for (const eventName of ['will-redirect', 'will-navigate']) {
    let prevented = false;
    handlers[eventName]({ preventDefault: () => { prevented = true; } },
      'https://example.com/login');
    assert.equal(prevented, true, eventName);
    await tick(); await tick();
    assert.deepEqual(loaded, [], eventName);
  }
});

test('custom redirect to a subdomain is blocked before any DNS/load', async () => {
  let resolved = false;
  const resolver = async () => { resolved = true; return [{ address: '93.184.216.34', family: 4 }]; };
  const { handlers, loaded } = fakeCustomTab(resolver);
  let prevented = false;
  handlers['will-redirect']({ preventDefault: () => { prevented = true; } },
    'https://sub.example.com/');
  assert.equal(prevented, true);
  await tick();
  assert.equal(resolved, false);
  assert.deepEqual(loaded, []);
});

test('custom redirect to the exact host with public DNS loads after recheck', async () => {
  const pub = async () => [{ address: '93.184.216.34', family: 4 }];
  const { handlers, loaded } = fakeCustomTab(pub);
  let prevented = false;
  handlers['will-redirect']({ preventDefault: () => { prevented = true; } },
    'https://example.com/home');
  assert.equal(prevented, true); // hop is cancelled and re-issued guarded
  await tick(); await tick();
  assert.deepEqual(loaded, ['https://example.com/home']);
});

test('custom reload rechecks DNS and refuses a rebound private address', async () => {
  const priv = async () => [{ address: '10.0.0.9', family: 4 }];
  const { tabs, loaded } = fakeCustomTab(priv);
  await assert.rejects(() => tabs.reload('tab-c'), /non-public/);
  assert.deepEqual(loaded, []);
});
