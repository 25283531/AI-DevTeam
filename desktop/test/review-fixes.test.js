'use strict';
// PR #1 review must-fix regression tests (bypass paths, not just happy paths).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { Accounts } = require('../src/accounts');
const { TabManager } = require('../src/tabs');

function tmpAccounts() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-devteam-acct-'));
  return { dir, accounts: new Accounts({ dir }) };
}
function fakeTabs(accounts) {
  const win = { contentView: { addChildView() {}, removeChildView() {} } };
  return new TabManager(win, accounts, {});
}

// must-fix 1: required forced to advisory in main process + stored downgrade
test('stored required role is downgraded to advisory and persisted', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-devteam-acct-'));
  fs.writeFileSync(path.join(dir, 'accounts.json'), JSON.stringify({
    accounts: { 'old-acct': { id: 'old-acct', platform: 'chatgpt', role: 'required', partition: 'persist:acct-old-acct' } },
  }));
  const accounts = new Accounts({ dir });
  assert.equal(accounts.get('old-acct').role, 'advisory');
  assert.equal(accounts.get('old-acct').role_downgraded_from, 'required');
  const onDisk = JSON.parse(fs.readFileSync(path.join(dir, 'accounts.json'), 'utf8'));
  assert.equal(onDisk.accounts['old-acct'].role, 'advisory');
});

test('tabs.create rejects required role before creating account', () => {
  const { accounts } = tmpAccounts();
  const tabs = fakeTabs(accounts);
  assert.throws(() => tabs.create('a1', 'chatgpt', { role: 'required' }), /advisory only/);
  assert.equal(accounts.get('a1'), null);
});

// must-fix 2: initial URL and navigate cannot bypass the whitelist
test('tabs.create rejects off-whitelist initial URL with no side effects', () => {
  const { accounts } = tmpAccounts();
  const tabs = fakeTabs(accounts);
  assert.throws(
    () => tabs.create('a2', 'chatgpt', { url: 'https://example.com/' }),
    /navigation blocked by platform whitelist/,
  );
  assert.equal(accounts.get('a2'), null); // account not created
  assert.equal(tabs.list().length, 0);    // no tab left behind
  assert.throws(() => tabs.create('a2', 'chatgpt', { url: 'http://chatgpt.com/' }), /whitelist/);
  assert.throws(() => tabs.create('a2', 'chatgpt', { url: 'file:///etc/passwd' }), /whitelist/);
});

test('navigate rejects off-whitelist URL and never calls loadURL', async () => {
  const { accounts } = tmpAccounts();
  const tabs = fakeTabs(accounts);
  let loaded = null;
  tabs.tabs.set('tab-x', {
    id: 'tab-x', accountId: 'a3', platform: 'chatgpt', role: 'advisory', extraHosts: [],
    health: { state: 'UNKNOWN' },
    view: { webContents: {
      loadURL: async (u) => { loaded = u; },
      getURL: () => loaded || '', getTitle: () => '', isLoading: () => false,
    } },
  });
  await assert.rejects(() => tabs.navigate('tab-x', 'https://example.com/'), /whitelist/);
  assert.equal(loaded, null);
  const d = await tabs.navigate('tab-x', 'https://chatgpt.com/');
  assert.equal(loaded, 'https://chatgpt.com/');
  assert.equal(d.role, 'advisory');
});

// must-fix 3: extraHosts injected via IPC/caller must not whitelist anything
test('caller-supplied extraHosts is ignored for named platforms', () => {
  const { accounts } = tmpAccounts();
  const tabs = fakeTabs(accounts);
  assert.throws(
    () => tabs.create('a4', 'chatgpt', { url: 'https://evil.example.com/', extraHosts: ['evil.example.com'] }),
    /navigation blocked by platform whitelist/,
  );
  assert.equal(accounts.get('a4'), null);
});

test('main.js IPC handler does not forward extraHosts from renderer', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.doesNotMatch(main, /\{\s*url,\s*extraHosts/);
  assert.doesNotMatch(main, /payload\.extraHosts/);
});

// must-fix 4: role mismatch is reported, not silently swallowed
test('ensure reports role mismatch with the effective role', () => {
  const { accounts } = tmpAccounts();
  accounts.ensure('a5', 'chatgpt', 'advisory');
  // simulate a stored non-advisory role reaching ensure (post-load tampering)
  accounts.data.accounts['a5'].role = 'required';
  assert.throws(() => accounts.ensure('a5', 'chatgpt', 'advisory'), /already exists with role required/);
});

// must-fix 5: corrupt accounts file is preserved and blocks creation
test('corrupt accounts.json is backed up and ensure/save refuse', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-devteam-acct-'));
  const file = path.join(dir, 'accounts.json');
  fs.writeFileSync(file, '{not json!!');
  const accounts = new Accounts({ dir });
  assert.ok(accounts.loadError, 'loadError must be set');
  assert.ok(accounts.corruptBackup && fs.existsSync(accounts.corruptBackup), 'backup must exist');
  assert.equal(fs.readFileSync(accounts.corruptBackup, 'utf8'), '{not json!!');
  assert.throws(() => accounts.ensure('a6', 'chatgpt'), /corrupt/);
  assert.throws(() => accounts.save(), /corrupt/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{not json!!'); // original not overwritten
});

test('wrong-shape accounts.json is treated as corrupt, not empty', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-devteam-acct-'));
  fs.writeFileSync(path.join(dir, 'accounts.json'), JSON.stringify({ nope: true }));
  const accounts = new Accounts({ dir });
  assert.ok(accounts.loadError);
  assert.throws(() => accounts.ensure('a7', 'chatgpt'), /corrupt/);
});
