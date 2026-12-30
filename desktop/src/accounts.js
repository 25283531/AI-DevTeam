'use strict';
// 账号注册表：accountId → partition（persist:acct-<id>）
// 落盘在 %LOCALAPPDATA%/ai-devteam/accounts.json（仓库外，M-01/S0-01）

const fs = require('fs');
const path = require('path');

const ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

function baseDir() {
  const base = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '.', 'AppData', 'Local');
  return path.join(base, 'ai-devteam');
}

class Accounts {
  constructor() {
    this.dir = baseDir();
    this.file = path.join(this.dir, 'accounts.json');
    this.data = { accounts: {} };
    this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.file)) {
        const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        if (raw && typeof raw.accounts === 'object') this.data = raw;
      }
    } catch (e) {
      console.error('[accounts] load failed, starting empty:', e.message);
    }
  }

  save() {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2), 'utf8');
  }

  partitionOf(accountId) {
    return `persist:acct-${accountId}`;
  }

  ensure(accountId, platform) {
    if (!ID_RE.test(accountId)) throw new Error(`invalid account id: ${accountId}`);
    if (!this.data.accounts[accountId]) {
      this.data.accounts[accountId] = {
        id: accountId,
        platform,
        partition: this.partitionOf(accountId),
        created_at: new Date().toISOString(),
      };
      this.save();
    }
    return this.data.accounts[accountId];
  }

  list() {
    return Object.values(this.data.accounts);
  }
}

module.exports = { Accounts, ID_RE, baseDir };
