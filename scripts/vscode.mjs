import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';

const executablePath = process.env.VSCODE_PATH ?? join(process.env.LOCALAPPDATA ?? '', 'Programs/Microsoft VS Code/Code.exe');

export function launch(temporary, folder, ...extensions) {
  const profile = join(temporary, 'profile');
  mkdirSync(join(profile, 'User'), { recursive: true });
  writeFileSync(join(profile, 'User/settings.json'), JSON.stringify({
    'window.dialogStyle': 'custom', 'workbench.startupEditor': 'none', 'telemetry.telemetryLevel': 'off', 'update.mode': 'none',
  }));
  return _electron.launch({ executablePath, args: ['--user-data-dir=' + profile, '--extensions-dir=' + join(temporary, 'extensions'),
    ...[resolve(import.meta.dirname, '..'), ...extensions].map(folder => '--extensionDevelopmentPath=' + folder),
    '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', folder] });
}

export async function openGraph(window) {
  await window.locator('.statusbar').getByText('main').first().waitFor();
  await window.keyboard.press('Control+Shift+P');
  await window.locator('.quick-input-widget input').first().fill('>Open Horizontal Branch Graph');
  await window.locator('.quick-input-list .monaco-list-row').first().waitFor();
  await window.keyboard.press('Enter');
  return findGraph(window);
}

export function findGraph(window) {
  return waitFor(async () => {
    for (const candidate of window.frames()) if (await candidate.locator('.dot').count().catch(() => 0)) return candidate;
  });
}

export async function select(frame, id) {
  await frame.locator('#search').fill(id);
  await frame.locator('#search').press('Enter');
  await frame.locator('#switch', { hasText: id }).waitFor();
}

export async function waitFor(test) {
  const deadline = Date.now() + 30000;
  for (;;) {
    const result = await test();
    if (result) return result;
    if (Date.now() > deadline) throw new Error('Timed out waiting for ' + test);
    await new Promise(done => setTimeout(done, 200));
  }
}
