// Opens a modified, an added and a deleted image from the graph and checks that VS Code draws them.
// Then checks that a window reload restores the graph.
// Uses a temporary Git repository, or an existing workspace whose revision changes the same three files:
//   node scripts/test-images.mjs <workspace> <revision> <extension folder>...
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findGraph, launch, openGraph, select, waitFor } from './vscode.mjs';

const pictures = { 'edit.png': 2, 'fresh.png': 1, 'lost.png': 1 };
const temporary = mkdtempSync(join(tmpdir(), 'branch-graph-images-'));
const red = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
const blue = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADAgH/p9sJ8wAAAABJRU5ErkJggg==';

function createRepository() {
  const repo = join(temporary, 'repo');
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  const write = (name, image) => writeFileSync(join(repo, name), Buffer.from(image, 'base64'));
  const commit = name => { git('add', '.'); git('commit', '-q', '-m', name); };
  mkdirSync(repo);
  git('init', '-q', '-b', 'main');
  for (const [key, value] of [['user.name', 'Sample'], ['user.email', 'sample@example.com']]) git('config', key, value);
  write('edit.png', red); write('lost.png', red); commit('Before');
  write('edit.png', blue); write('fresh.png', blue); rmSync(join(repo, 'lost.png')); commit('After');
  return [repo, git('rev-parse', '--short=8', 'HEAD')];
}

let app, window;
try {
  const [folder, revision, ...extensions] = process.argv.length > 2 ? process.argv.slice(2) : createRepository();
  app = await launch(temporary, folder, ...extensions);
  window = await app.firstWindow();
  const frame = await openGraph(window);
  await select(frame, revision);
  for (const [name, count] of Object.entries(pictures)) {
    await frame.locator('#review').getByText(name, { exact: true }).click();
    await window.locator('.breadcrumbs-control', { hasText: name }).waitFor();
    await waitFor(() => window.evaluate(count => {
      const images = [...document.querySelectorAll('.editor-group-container img')].filter(image => image.offsetParent);
      return images.length === count && images.every(image => image.naturalWidth);
    }, count));
    assert.equal(await window.locator('.editor-group-container').count(), 2);
  }
  await window.evaluate(() => { globalThis.beforeReload = true; });
  await window.keyboard.press('Control+Shift+P');
  await window.locator('.quick-input-widget input').first().fill('>Developer: Reload Window');
  await window.locator('.quick-input-list .monaco-list-row').first().waitFor();
  await window.keyboard.press('Enter');
  await waitFor(() => window.evaluate(() => !globalThis.beforeReload).catch(() => false));
  await select(await findGraph(window), revision);
  console.log('Image comparison and window reload passed');
} catch (error) {
  await window?.screenshot({ path: join(tmpdir(), 'branch-graph-images-failure.png') });
  throw error;
} finally {
  await app?.close();
  rmSync(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
