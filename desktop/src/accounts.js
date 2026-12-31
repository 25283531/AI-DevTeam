'use strict';
// 账号注册表：accountId → partition（persist:acct-<id>）
// 落盘在 %LOCALAPPDATA%/ai-devteam/accounts.json（仓库外，M-01/S0-01）

const fs = require('fs');
const path = require('path');

const ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const ROLES = new Set(['advisory']); // desktop web accounts only; required is reserved for local CLI/API reviewers

function baseDir() {
  const base = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '.', 'AppData', 'Local');
  return path.join(base, 'ai-devteam');
}

class Accounts {
  constructor(opts = {}) {
    this.dir = opts.dir || baseDir();
    this.file = path.join(this.dir, 'accounts.json');
    this.data = { accounts: {} };
    this.loadError = null;      // set when accounts.json is corrupt; blocks ensure()/save()
    this.corruptBackup = null;  // path the corrupt file was preserved at
    this.load();
  }

  load() {
    if (!fs.existsSync(this.file)) return;
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!raw || !raw.accounts || typeof raw.accounts !== 'object' || Array.isArray(raw.accounts)) {
        throw new Error('accounts.json has unexpected shape (missing accounts object)');
      }
    } catch (e) {
      // Never silently start empty over a corrupt registry: that would let the
      // next save() overwrite the only copy of the account list. Preserve the
      // corrupt file and refuse to create/save until a human fixes it.
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      this.corruptBackup = `${this.file}.corrupt-${stamp}`;
      try { fs.copyFileSync(this.file, this.corruptBackup); } catch {}
      this.loadError = new Error(
        `accounts file is corrupt (${e.message}); original preserved at ${this.corruptBackup}; ` +
        'refusing to create accounts or overwrite it — fix or remove the file and restart',
      );
      console.error('[accounts]', this.loadError.message);
      return;
    }
    this.data = raw;
    let downgraded = false;
    for (const account of Object.values(this.data.accounts)) {
      if (account && account.role && account.role !== 'advisory') {
        account.role_downgraded_from = account.role;
        account.role = 'advisory';
        downgraded = true;
      }
    }
    if (downgraded) this.save(); // persist the downgrade, don't just fix it in memory
  }

  save() {
    if (this.loadError) throw this.loadError;
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }

  partitionOf(accountId) {
    return `persist:acct-${accountId}`;
  }

  ensure(accountId, platform, role = 'advisory') {
    if (this.loadError) throw this.loadError;
    if (!ID_RE.test(accountId)) throw new Error(`invalid account id: ${accountId}`);
    if (!ROLES.has(role)) throw new Error('web accounts are advisory only; required reviewers must be local CLI/API agents');

    const existing = this.data.accounts[accountId];
    if (existing && existing.platform !== platform) {
      throw new Error(
        `account id ${accountId} is already used by ${existing.platform}; ` +
        'cross-platform reuse would share a session partition',
      );
    }
    if (!existing) {
      this.data.accounts[accountId] = {
        id: accountId,
        platform,
        role,
        partition: this.partitionOf(accountId),
        created_at: new Date().toISOString(),
      };
      this.save();
    } else if (!existing.role) {
      existing.role = role;
      this.save();
    } else if (existing.role !== role) {
      // Do not silently swallow a role mismatch: report the effective role.
      throw new Error(
        `account ${accountId} already exists with role ${existing.role}; ` +
        `requested role ${role} does not apply (web accounts are advisory only)`,
      );
    }
    return this.data.accounts[accountId];
  }

  get(accountId) {
    return this.data.accounts[accountId] || null;
  }

  list() {
    return Object.values(this.data.accounts);
  }
}

module.exports = { Accounts, ID_RE, ROLES, baseDir };
