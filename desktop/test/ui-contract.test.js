'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-devteam-desktop-'));
process.env.LOCALAPPDATA = tmp;

const { Accounts } = require('../src/accounts');
const { hostAllowed } = require('../src/platforms');

test('account role defaults to advisory and is persisted', () => {
  const accounts = new Accounts();
  const account = accounts.ensure('chatgpt-work', 'chatgpt');
  assert.equal(account.role, 'advisory');
  assert.equal(account.partition, 'persist:acct-chatgpt-work');
  assert.equal(new Accounts().get('chatgpt-work').role, 'advisory');
});

test('same account id cannot be reused across platforms', () => {
  const accounts = new Accounts();
  accounts.ensure('shared-id', 'chatgpt');
  assert.throws(
    () => accounts.ensure('shared-id', 'gemini'),
    /cross-platform reuse would share a session partition/,
  );
});

test('web account cannot self-select required role', () => {
  const accounts = new Accounts();
  assert.throws(() => accounts.ensure('bad-role', 'chatgpt', 'required'), /web accounts are advisory only/);
});

test('navigation whitelist still rejects insecure and unrelated hosts', () => {
  assert.equal(hostAllowed('https://chatgpt.com/', 'chatgpt'), true);
  assert.equal(hostAllowed('http://chatgpt.com/', 'chatgpt'), false);
  assert.equal(hostAllowed('https://example.com/', 'chatgpt'), false);
  assert.equal(hostAllowed('https://127.0.0.1/', 'chatgpt'), false);
});

test('shell UI exposes sidebar, inspector, alert and status regions', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  for (const id of ['sidebar', 'topbar', 'alert', 'webview-slot', 'inspector', 'statusbar']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
});
