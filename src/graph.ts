import './graph.css';
import type { Revision, Update } from './history';

declare function acquireVsCodeApi(): { postMessage(data: object): void };
const api = acquireVsCodeApi();
const element = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const canvas = element('#canvas');
const viewport = element('section');
const search = document.querySelector('input')!;
const status = element('footer');
const open = document.querySelector<HTMLButtonElement>('#open')!;
let rows: Revision[] = [];
let current: string | undefined;
let selected: Revision | undefined;
let spacing = 58;
const height = 88;
const positions = new Map<string, { x: number; y: number }>();

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text = '') {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  node.textContent = text;
  return node;
}

function label(parent: HTMLElement, tag: string, text: string) {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}

function focus(id?: string) {
  const point = id && positions.get(id);
  if (!point) return;
  const visibleWidth = viewport.clientWidth - element('.lanes').offsetWidth;
  viewport.scrollTo(point.x - visibleWidth / 2, point.y - viewport.clientHeight / 2);
}

function select(item: Revision, center = false) {
  selected = item;
  for (const dot of canvas.querySelectorAll('.dot')) {
    dot.classList.toggle('selected', dot.getAttribute('data-id') === item.id);
  }
  const summary = element('#summary');
  summary.replaceChildren();
  label(summary, 'h2', item.displayId);
  label(summary, 'strong', item.branch);
  label(summary, 'p', item.author + ' · ' + new Date(item.timestamp).toLocaleString());
  label(summary, 'article', item.message);
  element('#files').textContent = 'Loading files…';
  open.disabled = true;
  api.postMessage({ type: 'select', id: item.id });
  if (center) focus(item.id);
}

function render() {
  const branches = [...new Set(rows.map(item => item.branch))].sort((a, b) =>
    a.split('/').length - b.split('/').length || a.localeCompare(b));
  const lane = new Map(branches.map((b, index) => [b, 74 + index * height]));
  const width = 100 + spacing * rows.length;
  const graph = svg('svg', { width, height: branches.length * height + 40 });
  const ordered = rows.slice().reverse();
  positions.clear();
  const spans = new Map<string, { start: number; end: number }>();
  let day = '';
  for (const [index, item] of ordered.entries()) {
    const x = 56 + index * spacing;
    const y = lane.get(item.branch)!;
    positions.set(item.id, { x, y });
    const start = spans.get(item.branch)?.start ?? x;
    spans.set(item.branch, { start, end: x });
    const date = new Date(item.timestamp).toLocaleDateString();
    if (date !== day) {
      graph.append(svg('line', { x1: x - 24, x2: x - 24, y1: 0, y2: '100%', class: 'day' }),
        svg('text', { x: x - 16, y: 16, class: 'date' }, date));
      day = date;
    }
  }
  const labels = document.createElement('div');
  labels.className = 'lanes';
  for (const branch of branches) {
    const { start, end } = spans.get(branch)!;
    const y = lane.get(branch)!;
    graph.append(svg('rect', { x: start - 18, y: y - 5, width: end - start + 36, height: 10, rx: 5, class: 'rail' }));
    const name = label(labels, 'div', branch.split('/').pop() || branch);
    name.title = branch;
  }
  for (const item of ordered) {
    const to = positions.get(item.id)!;
    item.parentIds.forEach((id, index) => {
      const from = positions.get(id);
      if (!from || from.y === to.y) return;
      const mid = (to.x + from.x) / 2;
      graph.append(svg('path', {
        d: `M${from.x} ${from.y} C${mid} ${from.y}, ${mid} ${to.y}, ${to.x} ${to.y}`,
        class: index === 0 ? 'fork' : 'merge',
      }));
    });
  }
  for (const item of ordered) {
    const { x, y } = positions.get(item.id)!;
    const title = item.displayId + ' · ' + item.subject + '\n' + item.author + ' · ' + item.branch;
    const dot = svg('g', { transform: `translate(${x} ${y})`, class: 'dot', tabindex: 0, role: 'button',
      'aria-label': title, 'data-id': item.id });
    dot.classList.toggle('selected', selected?.id === item.id);
    dot.append(svg('title', {}, title));
    if (current === item.id) dot.append(svg('circle', { r: 18, class: 'workspace' }));
    const initials = item.author.split('@')[0].split(/[ ._-]+/).map(s => s[0]).join('').slice(0, 2).toUpperCase();
    const color = Array.from(item.author).reduce((sum, letter) => sum + letter.charCodeAt(0), 0) % 4;
    dot.append(svg('circle', { r: 13, class: 'avatar author' + color }),
      svg('text', { y: 4, class: 'initials' }, initials || '·'));
    const max = Math.floor(spacing / 11);
    const caption = item.subject.length > max ? item.subject.slice(0, max - 1) + '…' : item.subject;
    dot.append(svg('text', { y: -23, class: 'id' }, item.displayId),
      svg('text', { y: 31, class: 'caption' }, caption));
    dot.onclick = () => select(item);
    dot.ondblclick = () => api.postMessage({ type: 'open', id: item.id });
    dot.onkeydown = e => { if (e.key === 'Enter') select(item); };
    graph.append(dot);
  }
  canvas.replaceChildren(labels, graph);
  highlight();
}

function highlight() {
  const query = search.value.toLowerCase().trim();
  const matches = rows.filter(item =>
    [item.branch, item.author, item.message, item.displayId, item.id].some(s => s.toLowerCase().includes(query)));
  const ids = new Set(matches.map(item => item.id));
  for (const dot of canvas.querySelectorAll('.dot')) dot.classList.toggle('dim', !ids.has(dot.getAttribute('data-id')!));
  status.textContent = (query ? matches.length + ' matches · ' : '') + rows.length + ' changesets';
  return matches;
}

function request(type: string) {
  status.textContent = 'Loading history…';
  api.postMessage({ type });
}

window.addEventListener('message', ({ data }: MessageEvent<Update>) => {
  if (data.type === 'error') {
    status.textContent = data.message;
    if (open.disabled) element('#files').textContent = '';
    return;
  }
  if (data.type === 'files') {
    if (data.id !== selected?.id) return;
    const list = element('#files');
    list.replaceChildren();
    open.disabled = !data.files.length;
    label(list, 'h3', 'Files · ' + data.files.length);
    data.files.forEach((file, index) => {
      const button = label(list, 'button', file.split(/[\\/]/).pop()!);
      button.title = file;
      button.onclick = () => api.postMessage({ type: 'open', id: data.id, index });
    });
    return;
  }
  rows = data.items;
  current = data.current;
  element('#older').hidden = !data.more;
  const initial = rows.find(item => item.id === selected?.id) ?? rows.find(item => item.id === current) ?? rows[0];
  render();
  if (initial) select(initial, true);
  else {
    selected = undefined;
    open.disabled = true;
    element('#summary').textContent = 'No history';
    element('#files').replaceChildren();
  }
});

search.oninput = () => focus(highlight()[0]?.id);
search.onkeydown = e => {
  if (e.key !== 'Enter') return;
  const matches = highlight();
  if (matches.length) select(matches[(matches.indexOf(selected!) + 1) % matches.length], true);
};
element('#refresh').onclick = () => request('refresh');
element('#older').onclick = () => request('older');
element('#home').onclick = () => {
  const item = rows.find(row => row.id === current);
  if (item) select(item, true);
  else status.textContent = 'Workspace revision outside loaded history';
};
open.onclick = () => api.postMessage({ type: 'open', id: selected?.id });
element('#details').onclick = () => { element('aside').hidden = !element('aside').hidden; };
for (const [key, delta] of [['in', 14], ['out', -14]] as const) {
  element('#' + key).onclick = () => {
    spacing = Math.min(170, Math.max(44, spacing + delta));
    render();
    focus(selected?.id);
  };
}
viewport.onpointerdown = e => {
  if ((e.target as Element).closest('.dot') || e.button !== 0) return;
  viewport.setPointerCapture(e.pointerId);
};
viewport.onpointermove = e => {
  if (viewport.hasPointerCapture(e.pointerId)) viewport.scrollBy(-e.movementX, -e.movementY);
};
request('refresh');
