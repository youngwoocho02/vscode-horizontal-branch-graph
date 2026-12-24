import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';

const executablePath = process.env.VSCODE_PATH ?? join(process.env.LOCALAPPDATA ?? '', 'Programs/Microsoft VS Code/Code.exe');
const temporary = mkdtempSync(join(tmpdir(), 'branch-graph-switch-'));
const repo = join(temporary, 'repo');
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
const write = (name, content) => writeFileSync(join(repo, name), content);
const read = name => readFileSync(join(repo, name), 'utf8');
const commits = {};

function record(name, day, ...args) {
  const date = '2026-02-0' + day + 'T09:00:00';
  execFileSync('git', [...args, '-q', '-m', name], { cwd: repo, env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
  commits[name] = git('rev-parse', 'HEAD');
}

function commit(name, day) {
  git('add', '.');
  record(name, day, 'commit');
}

function createRepository() {
  mkdirSync(repo);
  git('init', '-q', '-b', 'main');
  for (const [key, value] of [['user.name', 'Sample'], ['user.email', 'sample@example.com'], ['core.autocrlf', 'false']]) git('config', key, value);
  write('notes.txt', 'notes\n');
  write('app.txt', 'a\n'); commit('A', 1);
  git('switch', '-q', '-c', 'topic');
  write('topic.txt', 'x\n'); commit('X', 2);
  write('topic.txt', 'x\ny\n'); commit('Y', 3);
  git('switch', '-q', 'main');
  write('app.txt', 'a\nb\n'); commit('B', 4);
  record('M', 5, 'merge', '--no-ff', 'topic');
  write('app.txt', 'a\nb\nc\n'); commit('C', 6);
  write('app.txt', 'a\nb\nc\nd\n'); commit('D', 7);
  git('switch', '-q', '-c', 'remote-only', commits.B);
  write('remote.txt', 'r\n'); commit('R', 8);
  git('switch', '-q', '-c', 'feature', commits.B);
  write('feature.txt', 'f\n'); commit('F', 9);
  git('init', '-q', '--bare', '../remote.git');
  git('remote', 'add', 'origin', '../remote.git');
  git('push', '-q', 'origin', 'main', 'remote-only');
  git('branch', '-q', '-f', 'main', commits.C);
  git('branch', '-q', '-D', 'remote-only');
  git('switch', '-q', 'main');
}

async function launch() {
  const profile = join(temporary, 'profile');
  mkdirSync(join(profile, 'User'), { recursive: true });
  writeFileSync(join(profile, 'User/settings.json'), JSON.stringify({
    'window.dialogStyle': 'custom', 'workbench.startupEditor': 'none', 'telemetry.telemetryLevel': 'off', 'update.mode': 'none',
  }));
  return _electron.launch({ executablePath, args: ['--user-data-dir=' + profile, '--extensions-dir=' + join(temporary, 'extensions'),
    '--extensionDevelopmentPath=' + resolve(import.meta.dirname, '..'), '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', repo] });
}

async function openGraph(window) {
  await window.locator('.statusbar').getByText('main').first().waitFor();
  await window.keyboard.press('Control+Shift+P');
  await window.locator('.quick-input-widget input').first().fill('>Open Horizontal Branch Graph');
  await window.locator('.quick-input-list .monaco-list-row').first().waitFor();
  await window.keyboard.press('Enter');
  return waitFor(async () => {
    for (const candidate of window.frames()) if (await candidate.locator('.dot').count().catch(() => 0)) return candidate;
  });
}

async function waitFor(test) {
  const deadline = Date.now() + 30000;
  for (;;) {
    const result = await test();
    if (result) return result;
    if (Date.now() > deadline) throw new Error('Timed out waiting for ' + test);
    await new Promise(done => setTimeout(done, 200));
  }
}

const short = name => commits[name].slice(0, 8);
let app, window, frame, choices, dialog;

async function select(name) {
  await frame.locator('#search').fill(short(name));
  await frame.locator('#search').press('Enter');
  await frame.locator('#switch', { hasText: short(name) }).waitFor();
}

async function rows() {
  const result = {};
  for (const name of ['A', 'X', 'Y', 'B', 'M', 'C', 'F']) {
    await select(name);
    result[name] = await frame.locator('#summary > b').innerText();
  }
  return result;
}

async function offer(name) {
  await select(name);
  await frame.locator('#switch').click();
  await choices.first().waitFor();
  return choices.evaluateAll(items => items.map(item => item.getAttribute('aria-label')));
}

async function pick(label) {
  await choices.filter({ hasText: label }).first().click();
}

async function at(name) {
  await waitFor(() => git('rev-parse', 'HEAD') === commits[name]);
  await frame.locator('.dot.current .caption').getByText(name, { exact: true }).waitFor();
}

try {
  createRepository();
  app = await launch();
  window = await app.firstWindow();
  choices = window.locator('.quick-input-list .monaco-list-row');
  dialog = window.locator('.monaco-dialog-box');
  frame = await openGraph(window);
  const expectedRows = { A: 'main', X: 'topic', Y: 'topic', B: 'main', M: 'main', C: 'main', F: 'feature' };
  assert.deepEqual(await rows(), expectedRows);

  assert.deepEqual(await offer('B'), [
    short('B') + ', This commit without a branch (detached HEAD)', 'main, Branch · latest commit ' + short('C'),
    'feature, Branch · latest commit ' + short('F'), 'remote-only, New local branch from origin/remote-only · latest commit ' + short('R')]);
  await pick(short('B'));
  await at('B');
  assert.equal(git('branch', '--show-current'), '');
  assert.deepEqual(await rows(), expectedRows);

  await frame.locator('#search').fill('file:app.txt');
  await frame.locator('#search').press('Enter');
  await frame.locator('#scope').getByText('app.txt').waitFor();
  assert.ok(!(await frame.locator('#lanes button').allInnerTexts()).includes('HEAD'));
  await frame.locator('#scope button').click();
  await frame.locator('#scope').waitFor({ state: 'hidden' });

  await offer('Y');
  await pick('topic');
  await waitFor(() => git('branch', '--show-current') === 'topic');
  await at('Y');
  const topicRows = await rows();
  assert.deepEqual([topicRows.X, topicRows.Y, topicRows.C, topicRows.F], ['topic', 'topic', 'main', 'feature']);
  for (const name of ['Y', 'X']) {
    await offer(name);
    await pick(short(name));
    await waitFor(() => git('branch', '--show-current') === '');
    await at(name);
    assert.deepEqual(await rows(), topicRows);
  }

  assert.deepEqual(await offer('D'), [short('D') + ', This commit without a branch (detached HEAD)', 'main, Branch · latest commit ' + short('C')]);
  await window.keyboard.press('Escape');

  await offer('R');
  await pick('remote-only');
  await at('R');
  assert.equal(git('rev-parse', '--abbrev-ref', 'remote-only@{upstream}'), 'origin/remote-only');

  write('app.txt', 'local edit\n');
  await offer('C');
  await pick('main');
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /Could not switch to main[\s\S]*app\.txt/);
  await dialog.locator('.dialog-buttons .monaco-button').first().click();
  assert.equal(git('branch', '--show-current'), 'remote-only');
  assert.equal(read('app.txt'), 'local edit\n');

  git('checkout', '--', 'app.txt');
  write('notes.txt', 'local notes\n');
  await offer('C');
  await pick('main');
  await at('C');
  assert.equal(git('branch', '--show-current'), 'main');
  assert.equal(read('notes.txt'), 'local notes\n');

  await select('F');
  await frame.locator('#summary details summary').click();
  await frame.getByText('Merge into current').click();
  await dialog.getByText('Merge', { exact: true }).click();
  await waitFor(() => git('log', '-1', '--format=%P') === commits.C + ' ' + commits.F);
  console.log('Workspace switching passed');
} catch (error) {
  await window?.screenshot({ path: join(tmpdir(), 'branch-graph-switch-failure.png') });
  throw error;
} finally {
  await app?.close();
  rmSync(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
