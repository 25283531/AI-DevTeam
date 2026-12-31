'use strict';
// Session guard: deny-by-default Electron permissions + private-target
// request blocking. Applied to the default session (shell windows) and to
// every account partition session before any page loads.
//
// The desktop shell only embeds AI chat pages for a human-supervised login
// and advisory review. No web permission is required for that: camera,
// microphone, geolocation, notifications, MIDI, pointer lock, fullscreen,
// clipboard read, device access and display capture are all denied. If a
// future feature genuinely needs one, allowlist it here explicitly per
// permission name — never flip the default.
const { isBlockedHost } = require('./netguard');

const guarded = new WeakSet();

function applySessionGuard(ses) {
  if (!ses || guarded.has(ses)) return ses;
  guarded.add(ses);

  if (typeof ses.setPermissionRequestHandler === 'function') {
    ses.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false);
    });
  }
  if (typeof ses.setPermissionCheckHandler === 'function') {
    ses.setPermissionCheckHandler(() => false);
  }
  if (typeof ses.setDevicePermissionHandler === 'function') {
    ses.setDevicePermissionHandler(() => false);
  }
  if (typeof ses.setDisplayMediaRequestHandler === 'function') {
    ses.setDisplayMediaRequestHandler((_request, callback) => {
      callback({}); // no video/audio source granted
    });
  }

  // Block requests (including subresources and redirect hops Chromium makes
  // itself) to private / loopback / link-local / reserved literal hosts,
  // and non-https main-frame loads. This is the layer that still applies
  // even if a public name rebinds after our pre-load DNS check.
  if (ses.webRequest && typeof ses.webRequest.onBeforeRequest === 'function') {
    ses.webRequest.onBeforeRequest((details, callback) => {
      let cancel = false;
      try {
        const u = new URL(details.url);
        if (u.protocol !== 'about:' && isBlockedHost(u.hostname)) cancel = true;
        if (details.resourceType === 'mainFrame' &&
            u.protocol !== 'https:' && u.protocol !== 'about:') cancel = true;
      } catch {
        cancel = details.resourceType === 'mainFrame';
      }
      callback({ cancel });
    });
  }
  return ses;
}

module.exports = { applySessionGuard };
