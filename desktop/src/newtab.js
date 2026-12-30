'use strict';
const $ = (s) => document.querySelector(s);
const sel = $('#platform');
const urlRow = $('#url-row');
const urlInput = $('#url');
const acct = $('#account');
const errEl = $('#err');

function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

(async () => {
  const list = await window.nt.platforms();
  const groups = {};
  for (const p of list) (groups[p.group || '其他'] ||= []).push(p);
  sel.innerHTML = Object.entries(groups).map(([g, items]) =>
    `<optgroup label="${esc(g)}">` + items.map(p => `<option value="${esc(p.key)}">${esc(p.label)}</option>`).join('') + '</optgroup>'
  ).join('');
  sel.value = 'chatgpt';
  sync();
  acct.focus();
})();

function sync() {
  urlRow.style.display = sel.value === 'custom' ? 'block' : 'none';
}
sel.addEventListener('change', sync);
$('#cancel').addEventListener('click', () => window.nt.cancel());

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  errEl.textContent = '';
  const platform = sel.value;
  const accountId = acct.value.trim().toLowerCase();
  const url = urlInput.value.trim();
  if (!accountId) { errEl.textContent = '请填写账号标识'; return; }
  if (platform === 'custom' && !/^https:\/\//.test(url)) { errEl.textContent = '自定义平台需要 https:// 开头的 URL'; return; }
  try {
    await window.nt.create({ platform, accountId, url: platform === 'custom' ? url : undefined });
  } catch (err) {
    errEl.textContent = '创建失败: ' + (err && err.message ? err.message : err);
  }
});
