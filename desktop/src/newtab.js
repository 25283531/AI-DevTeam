'use strict';

const $ = (selector) => document.querySelector(selector);
const sel = $('#platform');
const urlRow = $('#url-row');
const urlInput = $('#url');
const acct = $('#account');
const errEl = $('#err');
let accounts = [];
let role = 'advisory';

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function sync() {
  urlRow.hidden = sel.value !== 'custom';
  const accountId = acct.value.trim().toLowerCase();
  $('#partition-preview').textContent = `persist:acct-${accountId || 'account-id'}`;
  const existing = accounts.find((account) => account.id === accountId);
  if (existing && existing.platform !== sel.value) {
    errEl.textContent = `账号标识 ${accountId} 已用于 ${existing.platform}，跨平台复用会共用分区，已阻止。`;
  } else if (existing) {
    errEl.textContent = '该账号已存在，创建将打开已有会话，不会重复创建分区。';
  } else {
    errEl.textContent = '';
  }
}

(async () => {
  document.documentElement.dataset.theme = localStorage.getItem('ai-devteam-theme') || 'dark';
  const [list, existingAccounts, initialPlatform] = await Promise.all([
    window.nt.platforms(),
    window.nt.accounts(),
    window.nt.initialPlatform(),
  ]);
  accounts = existingAccounts || [];

  const core = ['chatgpt', 'gemini', 'doubao'];
  const ordered = [...list].sort((a, b) => {
    const ai = core.indexOf(a.key);
    const bi = core.indexOf(b.key);
    if (ai !== -1 || bi !== -1) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    return 0;
  });
  const groups = {};
  for (const platform of ordered) {
    const group = core.includes(platform.key) ? '核心平台' : (platform.group || '其他');
    (groups[group] ||= []).push(platform);
  }
  sel.innerHTML = Object.entries(groups).map(([group, items]) =>
    `<optgroup label="${esc(group)}">` +
    items.map((platform) => `<option value="${esc(platform.key)}">${esc(platform.label)}</option>`).join('') +
    '</optgroup>').join('');
  sel.value = initialPlatform && list.some((platform) => platform.key === initialPlatform)
    ? initialPlatform
    : 'chatgpt';
  if (!acct.value) acct.value = `${sel.value}-work`;
  sync();
  acct.focus();
  acct.select();
})();

sel.addEventListener('change', () => {
  if (!acct.value || /^[a-z]+-work$/.test(acct.value)) acct.value = `${sel.value}-work`;
  sync();
});
acct.addEventListener('input', sync);
$('#cancel').addEventListener('click', () => window.nt.cancel());
document.querySelectorAll('#role-seg button').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelectorAll('#role-seg button').forEach((item) => item.classList.remove('active'));
    button.classList.add('active');
    role = button.dataset.role;
  });
});

$('#form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const platform = sel.value;
  const accountId = acct.value.trim().toLowerCase();
  const url = urlInput.value.trim();
  if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(accountId)) {
    errEl.textContent = '账号标识格式不正确。';
    return;
  }
  const existing = accounts.find((account) => account.id === accountId);
  if (existing && existing.platform !== platform) {
    errEl.textContent = `账号标识 ${accountId} 已用于 ${existing.platform}，跨平台复用会共用分区，已阻止。`;
    return;
  }
  if (platform === 'custom' && !/^https:\/\//.test(url)) {
    errEl.textContent = '自定义平台需要 https:// 开头的 URL。';
    return;
  }
  try {
    await window.nt.create({
      platform,
      accountId,
      role,
      url: platform === 'custom' ? url : undefined,
    });
  } catch (err) {
    errEl.textContent = '创建失败：' + (err?.message || err);
  }
});
