'use strict';
const $ = (s) => document.querySelector(s);
const tabsEl = $('#tabs');
const emptyEl = $('#empty');
const dlg = $('#dlg');
const fPlatform = $('#f-platform');
const fAccount = $('#f-account');

let state = { tabs: [], accounts: [], activeId: null };
let platforms = {};

function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function render() {
  tabsEl.innerHTML = '';
  for (const t of state.tabs) {
    const el = document.createElement('div');
    el.className = 'tab' + (t.id === state.activeId ? ' active' : '');
    el.title = `${t.platform} · ${t.accountId}\n${t.partition}`;
    el.innerHTML = `<span class="dot p-${esc(t.platform)}"></span>
      <span class="t-label">${esc(t.accountId)}<em>@${esc(t.platform)}</em></span>
      <button class="x" title="关闭">×</button>`;
    el.addEventListener('click', (e) => {
      if (e.target.classList.contains('x')) { window.api.close(t.id); return; }
      window.api.activate(t.id);
    });
    tabsEl.appendChild(el);
  }
  emptyEl.style.display = state.tabs.length ? 'none' : 'flex';
}

async function refresh() {
  state = await window.api.list();
  render();
}

window.api.onChanged((data) => { state = { ...state, ...data }; render(); });

$('#new-tab').addEventListener('click', async () => {
  const info = await window.api.info();
  platforms = info.platforms;
  fPlatform.innerHTML = Object.entries(platforms).map(([k, v]) => `<option value="${esc(k)}">${esc(v.label)}</option>`).join('');
  fAccount.value = '';
  dlg.showModal();
});

$('#newtab-form').addEventListener('submit', async (e) => {
  if (e.submitter && e.submitter.value === 'cancel') return;
  e.preventDefault();
  const platform = fPlatform.value;
  const accountId = fAccount.value.trim().toLowerCase();
  if (!accountId) return;
  try {
    await window.api.create(accountId, platform);
    dlg.close();
    await refresh();
  } catch (err) {
    alert('创建失败: ' + err.message);
  }
});

refresh();
