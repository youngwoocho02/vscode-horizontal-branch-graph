import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, openGraph } from './vscode.mjs';

const temporary = mkdtempSync(join(tmpdir(), 'branch-graph-search-'));
const repo = join(temporary, 'repo');
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();

// Put two matches beyond both the initial 50 revisions and the first search batch.
function createRepository() {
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
  createRepository();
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
  console.log('History search passed');
} finally {
  await app?.close();
  rmSync(temporary, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
