import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('PWA manifest icons exist on disk', () => {
  for (const iconPath of [
    'public/icon.svg',
    'public/pwa-192x192.png',
    'public/pwa-512x512.png',
    'public/pwa-maskable-512x512.png',
    'public/apple-touch-icon.png',
  ]) {
    assert.equal(fs.existsSync(iconPath), true, `Missing PWA asset: ${iconPath}`);
  }
});

test('Windows engine launcher scripts and core modules exist', () => {
  for (const f of [
    'engine/setup.bat',
    'engine/start.bat',
    'engine/stop.bat',
    'engine/uninstall.bat',
    'engine/requirements.txt',
    'engine/main.py',
    'engine/tray.py',
    'engine/scripts/windows_helpers.ps1',
    'src-tauri/tauri.conf.json',
    'IMPLEMENTATION_STATUS.md',
  ]) {
    assert.equal(fs.existsSync(f), true, `Missing required file: ${f}`);
  }
});
