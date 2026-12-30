import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, openGraph } from './vscode.mjs';

const temporary = mkdtempSync(join(tmpdir(), 'branch-graph-lanes-'));
const repo = join(temporary, 'repo');
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();

function createRepository() {
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  git('config', 'user.name', 'Sample');
  git('config', 'user.email', 'sample@example.com');
  git('commit', '-q', '--allow-empty', '-m', 'Start');
  for (const name of ['menu', 'search', 'panel']) {
    git('switch', '-q', '-c', name);
    git('commit', '-q', '--allow-empty', '-m', name);
    git('switch', '-q', 'main');
    git('merge', '-q', '--no-ff', '-m', 'Merge ' + name, name);
  }
}

let app;
try {
  createRepository();
  app = await launch(temporary, repo);
  const frame = await openGraph(await app.firstWindow());
  await frame.locator('#details').click();
  await frame.locator('#fit').click();
  const rails = frame.locator('.rail');
  const laneCount = () => rails.evaluateAll(nodes => new Set(nodes.map(node => node.getAttribute('y'))).size);
  const label = name => frame.locator('#lanes button[title="' + name + '"]');
  const dot = name => frame.locator('.dot').filter({ has: frame.getByText(name, { exact: true }) });
  assert.equal(await rails.count(), 4);
  assert.equal(await laneCount(), 2);
  assert.equal(await frame.locator('.fork').count(), 3);
  assert.equal(await frame.locator('.merge').count(), 3);
  await label('search').click();
  assert.equal(await frame.locator('.fork:not(.dim)').count(), 1);
  assert.equal(await frame.locator('.merge:not(.dim)').count(), 1);
  await label('search').click();
  await dot('search').click();
  await frame.locator('section').press('ArrowLeft');
  assert.equal(await frame.locator('.dot.selected .caption').innerText(), 'search');
  await frame.locator('section').press('ArrowUp');
  assert.equal(await frame.locator('#summary > b').innerText(), 'main');
  await frame.locator('#filters').click();
  const entry = frame.locator('#filtersMenu div').filter({ has: frame.getByText('search', { exact: true }) }).last();
  await entry.locator('.pin').click();
  assert.equal(await laneCount(), 3);
  assert.ok((await label('search').boundingBox()).y < (await label('main').boundingBox()).y);
  await entry.locator('.pin').click();
  assert.equal(await laneCount(), 2);
  await frame.locator('#filters').click();
  await frame.evaluate(function showConsecutiveBranches() {
    const items = Array.from({ length: 300 }, (_, index) => ({
      id: String(index), displayId: 'cs:' + index, branch: '/main/task-' + index,
      parentIds: index ? [String(index - 1)] : [], subject: 'Task', message: 'Task', author: 'Sample', timestamp: 0,
    }));
    items.reverse();
    for (let offset = 0; offset < items.length; offset += 50) {
      window.dispatchEvent(new MessageEvent('message', { data: {
        type: 'graph', items: items.slice(offset, offset + 50), append: offset > 0, current: '299', branch: '/main/task-299',
      } }));
    }
  });
  await frame.locator('#fit').click();
  assert.equal(await laneCount(), 1);
  assert.equal(await frame.locator('.fork').count(), 299);
  await frame.locator('section').evaluate(section => { section.scrollLeft = 36; });
  await frame.locator('.dot[data-id="0"]').waitFor();
  const first = label('/main/task-0');
  assert.equal(await first.innerText(), 't');
  assert.ok(await first.evaluate(button => button.scrollWidth <= button.clientWidth));
  await first.click();
  assert.equal(await frame.locator('.fork:not(.dim)').count(), 1);
  console.log('Branch packing, links, keyboard navigation, pinning and minimum zoom passed');
} finally {
  await app?.close();
  rmSync(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
