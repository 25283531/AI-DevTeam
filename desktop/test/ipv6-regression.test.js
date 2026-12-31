'use strict';
// PR #1 小江复审残留回归：extraHosts 精确匹配误拒公网 IPv6 字面量
// custom 地址（URL.hostname 带方括号，规范化后须放行；私网与冒充仍拒）。

const test = require('node:test');
const assert = require('node:assert/strict');

const { hostAllowed } = require('../src/platforms');

test('public IPv6 literal custom host is allowed (bracket normalization)', () => {
  const pub = '2606:4700:4700::1111';
  // extraHosts as derived in tabs.js from URL.hostname (brackets kept),
  // bare form, and expanded spelling must all match exactly.
  assert.equal(hostAllowed(`https://[${pub}]/`, 'custom', [`[${pub}]`]), true);
  assert.equal(hostAllowed(`https://[${pub}]/`, 'custom', [pub]), true);
  assert.equal(
    hostAllowed(`https://[${pub}]/`, 'custom', ['2606:4700:4700:0:0:0:0:1111']),
    true);
  assert.equal(
    hostAllowed('https://[2606:4700:4700:0:0:0:0:1111]/', 'custom', [pub]),
    true);
  assert.equal(hostAllowed('https://[2001:4860:4860::8888]/', 'custom',
    ['[2001:4860:4860::8888]']), true);
  // A different public IPv6 literal does not inherit the whitelist.
  assert.equal(hostAllowed('https://[2606:4700:4700::2222]/', 'custom', [pub]), false);
});

test('private IPv6 literal custom host is still rejected', () => {
  for (const h of ['::1', 'fd00::1', 'fe80::1', 'fec0::1', '2001:db8::1',
    '::ffff:127.0.0.1']) {
    assert.equal(hostAllowed(`https://[${h}]/`, 'custom', [`[${h}]`]), false, h);
    assert.equal(hostAllowed(`https://[${h}]/`, 'custom', [h]), false, h);
  }
});

test('subdomain / suffix impersonation still rejected after normalization', () => {
  for (const url of [
    'https://sub.example.com/',
    'https://example.com.evil.com/',
    'https://notexample.com/',
    'https://example.com@evil.com/',
  ]) {
    assert.equal(hostAllowed(url, 'custom', ['example.com']), false, url);
  }
  assert.equal(hostAllowed('https://example.com/', 'custom', ['example.com']), true);
});
