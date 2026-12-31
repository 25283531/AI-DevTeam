'use strict';

const $ = (selector) => document.querySelector(selector);
const tabsEl = $('#tabs');
const emptyEl = $('#empty');
const slotEl = $('#webview-slot');
const alertEl = $('#alert');

let state = { tabs: [], accounts: [], activeId: null };

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function activeTab() {
  return state.tabs.find((tab) => tab.id === state.activeId) || null;
}

function healthTone(tab) {
  const stateName = tab?.health?.state || '';
  if (stateName === 'AUTH_OK') return '';
  if (stateName === 'AUTH_EXPIRED' || stateName === 'CHALLENGE' || stateName === 'UI_CHANGED') return 'warn';
  if (stateName === 'NETWORK_ERROR') return 'bad';
  return 'muted';
}

function healthLabel(tab) {
  if (!tab) return '未选择';
  if (tab.loading) return '加载中';
  return tab.health?.label || '未检查';
}

function domainOf(tab) {
  if (!tab?.url || tab.url === 'about:blank') return '尚未打开';
  try { return new URL(tab.url).hostname; } catch { return tab.url; }
}

function renderTabs() {
  tabsEl.innerHTML = '';
  for (const tab of state.tabs) {
    const el = document.createElement('div');
    el.className = 'tab' + (tab.id === state.activeId ? ' active' : '');
    el.setAttribute('role', 'tab');
    el.setAttribute('aria-selected', String(tab.id === state.activeId));
    el.tabIndex = 0;
    el.title = `${tab.platformLabel || tab.platform} · ${tab.accountId}\n${tab.partition}`;
    el.innerHTML = `
      <span class="platform-dot dot p-${esc(tab.platform)}"></span>
      <span class="tab-main">
        <span class="tab-title">${esc(tab.platformLabel || tab.platform)} · ${esc(tab.accountId)}</span>
        <span class="tab-sub">${esc(healthLabel(tab))} · ${esc(domainOf(tab))}</span>
      </span>
      <span class="role ${esc(tab.role || 'advisory')}">${esc(tab.role || 'advisory')}</span>
      <button class="tab-close" type="button" title="关闭标签" aria-label="关闭 ${esc(tab.accountId)} 标签">×</button>`;
    el.addEventListener('click', (event) => {
      if (event.target.closest('.tab-close')) {
        window.api.close(tab.id);
        return;
      }
      window.api.activate(tab.id);
    });
    el.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        window.api.activate(tab.id);
      }
    });
    tabsEl.appendChild(el);
  }
  $('#session-count').textContent = String(state.tabs.length);
}

function renderInspector() {
  const tab = activeTab();
  $('#insp-platform').textContent = tab ? (tab.platformLabel || tab.platform) : '未选择';
  $('#insp-account').textContent = tab?.accountId || '—';
  $('#insp-role').textContent = tab?.role || '—';
  $('#insp-partition').textContent = tab?.partition || '—';
  $('#insp-domain').textContent = tab ? domainOf(tab) : '—';
  $('#status-session').textContent = tab
    ? `当前会话：${tab.platformLabel || tab.platform} · ${tab.accountId}`
    : '当前会话：无';

  const health = tab?.health || {};
  const rows = tab ? [
    ['登录状态', health.label || '未检查', healthTone(tab)],
    ['输入框', health.hasInput == null ? '未检查' : (health.hasInput ? '已找到' : '未找到'), health.hasInput ? '' : 'warn'],
    ['发送按钮', health.hasSend == null ? '未检查' : (health.hasSend ? '已找到' : '未确认'), health.hasSend ? '' : 'warn'],
    ['最近检查', health.checkedAt ? new Date(health.checkedAt).toLocaleTimeString('zh-CN', { hour12: false }) : '—', 'muted'],
  ] : [
    ['登录状态', '未选择', 'muted'],
    ['输入框', '—', 'muted'],
    ['发送按钮', '—', 'muted'],
    ['最近检查', '—', 'muted'],
  ];
  $('#health-list').innerHTML = rows.map(([label, value, tone]) => `
    <div class="health-row"><span class="dot ${esc(tone)}"></span>${esc(label)}<strong>${esc(value)}</strong></div>`).join('');

  const blocked = ['AUTH_EXPIRED', 'CHALLENGE', 'UI_CHANGED', 'NETWORK_ERROR'].includes(health.state);
  alertEl.hidden = !blocked;
  if (blocked) {
    const copy = {
      AUTH_EXPIRED: ['登录已失效', '请在当前标签重新登录，自动化已暂停。'],
      CHALLENGE: ['需要人工验证', '当前会话出现验证，自动化已暂停。'],
      UI_CHANGED: ['界面发生变化', '未找到输入框，自动化已暂停，不会猜测发送位置。'],
      NETWORK_ERROR: ['网络或页面错误', '当前页面未能正常加载，请检查网络后重试。'],
    }[health.state];
    $('#alert-title').textContent = copy[0];
    $('#alert-text').textContent = copy[1];
    $('#alert-dot').className = 'dot ' + (health.state === 'NETWORK_ERROR' ? 'bad' : 'warn');
  }

  $('#verdict-text').textContent = blocked ? '当前会话不可用于本轮审查' : '等待 required 审查者';
  $('#next-action').textContent = !tab ? '新建账号会话' : (blocked ? '处理当前会话' : '运行健康检查');
  $('#health-check').disabled = !tab;
}

function render() {
  renderTabs();
  renderInspector();
  emptyEl.hidden = state.tabs.length > 0;
  reportLayout();
}

async function refresh() {
  state = await window.api.list();
  render();
}

function reportLayout() {
  const rect = slotEl.getBoundingClientRect();
  window.api.setLayout({
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  });
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('ai-devteam-theme', theme);
  $('#theme-toggle').textContent = theme === 'dark' ? '切换浅色主题' : '切换深色主题';
  requestAnimationFrame(reportLayout);
}

async function runHealthCheck() {
  const tab = activeTab();
  if (!tab) return;
  $('#health-check').disabled = true;
  $('#health-check').textContent = '检查中…';
  try {
    await window.api.probe(tab.id);
    await refresh();
  } finally {
    $('#health-check').textContent = '健康检查';
    renderInspector();
  }
}

window.api.onChanged((data) => {
  state = { ...state, ...data };
  render();
});

$('#new-tab').addEventListener('click', () => window.api.newtabOpen());
document.querySelectorAll('[data-new-platform]').forEach((button) => {
  button.addEventListener('click', () => window.api.newtabOpen(button.dataset.newPlatform));
});
$('#health-check').addEventListener('click', runHealthCheck);
$('#alert-action').addEventListener('click', runHealthCheck);
$('#next-action').addEventListener('click', () => {
  if (!activeTab()) window.api.newtabOpen();
  else runHealthCheck();
});
$('#theme-toggle').addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});

document.addEventListener('keydown', (event) => {
  const tab = activeTab();
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
    event.preventDefault();
    window.api.newtabOpen();
  } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'w' && tab) {
    event.preventDefault();
    window.api.close(tab.id);
  } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'r' && tab) {
    event.preventDefault();
    window.api.reload(tab.id);
  } else if ((event.ctrlKey || event.metaKey) && event.key === 'Tab' && state.tabs.length > 1) {
    event.preventDefault();
    const index = state.tabs.findIndex((item) => item.id === state.activeId);
    const delta = event.shiftKey ? -1 : 1;
    const next = state.tabs[(index + delta + state.tabs.length) % state.tabs.length];
    window.api.activate(next.id);
  }
});

new ResizeObserver(reportLayout).observe(slotEl);
window.addEventListener('resize', reportLayout);

applyTheme(localStorage.getItem('ai-devteam-theme') || 'dark');
refresh();
