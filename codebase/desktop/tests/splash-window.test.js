const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createSplashWindow } = require('../lib/splash-window');

test('desktop startup uses the exact theme surface for each supported window', () => {
  const { themes, splash } = require('../lib/window-backgrounds').readWindowBackgrounds(false);
  assert.equal(splash, '#000000');
  assert.equal(themes.get('modern-dark'), '#0c0c0c');
  assert.equal(themes.get('default-light'), '#eaeaea');
  assert.equal(themes.get('studio-gray'), '#2e2e2e');
});

test('an unavailable splash is diagnosed, but normal splash teardown is quiet', async t => {
  const warnings = t.mock.method(console, 'warn', () => {});
  class FailedWindow extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler() {} });
    destroyed = false;
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; }
    loadFile() { return Promise.reject(new Error('failed to load')); }
  }
  const open = () => createSplashWindow({ BrowserWindow: FailedWindow, app: { getVersion: () => '1.0.0' } });
  const failed = open();
  await Promise.resolve();
  assert.equal(warnings.mock.callCount(), 1);
  assert.equal(failed.isOpen(), true);
  failed.close();
  open().close();
  await Promise.resolve();
  assert.equal(warnings.mock.callCount(), 1);
});
