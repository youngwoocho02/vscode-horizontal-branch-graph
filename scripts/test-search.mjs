import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, openGraph, waitFor } from './vscode.mjs';

const temporary = mkdtempSync(join(tmpdir(), 'branch-graph-search-'));
const repo = join(temporary, 'repo');
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();

function createMultiBatchRepository() {
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  let input = '';
  for (let i = 1; i <= 2120; i++) {
    const title = i <= 2 ? '이전 제목 ' + i : 'Update ' + i;
    const path = i === 2 ? 'other.txt' : 'sample.txt';
    input += 'commit refs/heads/main\ncommitter Sample <sample@example.com> ' + (1735800000 + i) + ' +0000\n' +
      'data ' + Buffer.byteLength(title) + '\n' + title + '\nM 100644 inline ' + path + '\ndata ' + String(i).length + '\n' + i + '\n\n';
  }
  execFileSync('git', ['fast-import', '--quiet'], { cwd: repo, input });
  git('checkout', '-q', 'main');
}

let app;
try {
  createMultiBatchRepository();
  const head = git('rev-parse', 'HEAD');
  const first = git('rev-list', '--max-parents=0', 'HEAD');
  app = await launch(temporary, repo);
  const frame = await openGraph(await app.firstWindow());
  const search = frame.locator('#search');
  const results = frame.locator('#results');
  const enter = async term => { await search.fill(term); await search.press('Enter'); };
  const expectTitle = title => frame.locator('#summary').getByText(title, { exact: true }).waitFor();
  assert.match(await frame.locator('footer').innerText(), /50 revisions/);

  await search.fill('이전 제목');
  await results.getByText('이전 제목 2', { exact: false }).waitFor();
  assert.equal(await results.locator('button').count(), 2);
  assert.match(await frame.locator('footer').innerText(), /50 revisions/);
  await search.press('Escape');
  await frame.evaluate(() => {
    window.addEventListener('message', ({ data }) => {
      if (data.type === 'graph' && !data.append) window.refreshSize = data.items.length;
    });
  });
  await frame.locator('#refresh').click();
  assert.equal(await waitFor(() => frame.evaluate(() => window.refreshSize)), 50);
  await search.fill('이전 제목');
  await search.press('Enter');
  await expectTitle('이전 제목 2');
  await frame.locator('#review').getByText('other.txt', { exact: true }).waitFor();
  await search.press('Enter');
  await expectTitle('이전 제목 1');
  await frame.locator('.dot.selected[data-id="' + first + '"]').waitFor();
  await frame.locator('#back').click();
  await expectTitle('이전 제목 2');
  await enter(first.slice(0, 10));
  await expectTitle('이전 제목 1');
  await search.fill('author:Sample branch:main "이전 제목"');
  await results.locator('button').first().click();
  await expectTitle('이전 제목 2');
  await search.fill('missing phrase');
  await results.getByText('No matches in visible history').waitFor();
  await search.press('Escape');
  await frame.locator('#home').click();
  await expectTitle('Update 2120');
  await enter('file:sample.txt');
  await frame.locator('#scope').getByText('sample.txt').waitFor();
  await enter('이전 제목');
  await expectTitle('이전 제목 1');
  await search.fill('"이전 제목 2"');
  await results.getByText('No matches in visible history').waitFor();
  assert.equal(git('rev-parse', 'HEAD'), head);

  await search.press('Escape');
  await frame.evaluate(function simulatePlasticSearchDuringFailure() {
    const item = (id, message, branch = '/main') => ({
      id: String(id), displayId: 'cs:' + id, parentIds: [], subject: message, message, branch, author: 'Sample', timestamp: 0,
    });
    const reply = data => window.dispatchEvent(new MessageEvent('message', { data }));
    const graph = { type: 'graph', current: '300', branch: '/main', more: true };
    reply({ ...graph, items: [item(300, 'Latest'), item(298, 'Other', '/hidden')] });
    const input = document.querySelector('#search');
    function submit(term) {
      input.value = term;
      input.dispatchEvent(new InputEvent('input'));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    }
    submit('first query');
    submit('2026');
    reply({ type: 'error', scan: true, message: 'Earlier query failed' });
    reply({ ...graph, scan: true, append: true, more: false,
      items: [item(240, 'Release 2026'), item(230, 'Fix 298'), item(150, 'See 120'), item(120, 'Exact')] });
  });
  await expectTitle('Release 2026');
  await enter('120');
  await expectTitle('Exact');
  await frame.locator('#filters').click();
  await frame.locator('#filtersMenu').getByText('/hidden', { exact: true }).click();
  await search.fill('298');
  await results.getByText('cs:298 hidden by branch filters').waitFor();
  await results.getByText(/Fix 298/).click();
  await expectTitle('Fix 298');
  await search.fill('cs:298');
  await results.getByText('cs:298 hidden by branch filters').waitFor();
  assert.equal(await results.locator('button').count(), 0);
  console.log('History search passed');
} finally {
  await app?.close();
  rmSync(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
