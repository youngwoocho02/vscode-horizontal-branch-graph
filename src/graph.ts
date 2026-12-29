import './graph.css';
import { chart } from './chart';
import { review } from './details';
import { Request, Revision, Update, PanelRequest, contextSize, pageSize } from './history';

interface Preferences {
  /** The repository and file of this graph, so its tab can be restored. */
  source?: string;
  file?: string;
  pins: string[];
  hidden: string[];
  hideMerged: boolean;
  zoom: number;
  width?: number;
  details: boolean;
}

declare function acquireVsCodeApi(): {
  postMessage(data: PanelRequest): void;
  getState(): Preferences | undefined;
  setState(state: Preferences): void;
};
const api = acquireVsCodeApi();
const prefs: Preferences = api.getState() ?? { pins: [], hidden: [], hideMerged: false, zoom: 106, details: true };
prefs.source = document.body.dataset.source;
const el = (id: string) => document.getElementById(id)!;
const search = el('search') as HTMLInputElement;
const aside = document.querySelector('aside')!;
const summary = el('summary');
const results = el('results');
const menu = el('filtersMenu');
const status = document.querySelector('footer')!;
const rows = new Map<string, Revision>();
let current: string | undefined;
let currentBranch: string | undefined;
let comparisonBase: string | undefined;
let selected: Revision | undefined;
let from: string | undefined;
let anchor: string | undefined;
let highlight: string | undefined;
let scope = 'All';
let file: string | undefined;
let key = 0;
let more = false;
let seeking: string | undefined;
let displayCount = 0;
let searchable: Revision[] = [];
let visible: Revision[] = [];
let branches: string[] = [];
let matches: Revision[] = [];
let oldest: Revision | undefined;
let scanning: string | undefined;
let searchTimer: number | undefined;
const resultStep = 40;
let resultLimit = resultStep;
let pendingMatch: number | undefined;
let lastMatch: Revision | undefined;
const back: string[] = [];
const switchButton = el('switch');
switchButton.onclick = () => send({ type: 'switch', id: selected!.id });
const allChanges = button(document.querySelector('header')!, 'View All Changes', openAll, 'Open all changed files in one diff editor (Enter)');
allChanges.className = 'all-changes';
const fileCount = text(allChanges, 'span', '');
setFileCount(0);
const graph = chart(choose, openAll, name => {
  highlight = highlight === name ? undefined : name;
  draw();
}, zoom => { prefs.zoom = zoom; save(); }, prefs.zoom);

function save() { api.setState(prefs); }
function send(message: Request) { api.postMessage({ ...message, displayCount }); }
function openAll() {
  send({ type: 'open', key });
}
function setFileCount(count: number) {
  allChanges.toggleAttribute('disabled', !count);
  fileCount.textContent = count ? ' (' + count + ')' : '';
}
function text(parent: HTMLElement, tag: string, content: string) {
  const node = document.createElement(tag);
  node.textContent = content;
  parent.append(node);
  return node;
}
function button(parent: HTMLElement, label: string, run: () => void, title = label) {
  const node = text(parent, 'button', label);
  node.onclick = run;
  node.title = title;
  return node;
}
function toggle(list: string[], value: string) {
  const index = list.indexOf(value);
  if (index < 0) list.push(value);
  else list.splice(index, 1);
  save();
}

function showDetails(show: boolean) {
  prefs.details = show;
  aside.hidden = el('resize').hidden = !show;
  el('details').setAttribute('aria-pressed', String(show));
  save();
}

function describe(item: Revision) {
  switchButton.textContent = 'Switch to ' + item.displayId + '…';
  switchButton.hidden = false;
  summary.replaceChildren();
  aside.scrollTop = 0;
  const head = text(summary, 'div', '');
  head.className = 'title';
  text(head, 'strong', item.displayId);
  button(head, 'Copy ID', async () => {
    try {
      await navigator.clipboard.writeText(item.id);
      status.textContent = 'Copied ' + item.displayId;
    } catch (error) {
      status.textContent = String(error);
    }
  });
  const branch = item.id === current && currentBranch ? currentBranch : item.branch;
  text(summary, 'b', branch);
  const badges = item.badges?.filter(b => b !== branch && b !== item.branch);
  if (branch !== item.branch) text(summary, 'small', 'Based on ' + item.branch);
  if (badges?.length) text(summary, 'small', badges.join(' · '));
  text(summary, 'p', item.author + ' · ' + new Date(item.timestamp).toLocaleString());
  text(summary, 'article', item.message);
  const actions = document.createElement('details');
  summary.append(actions);
  text(actions, 'summary', 'Branch actions');
  button(actions, 'Create branch', () => send({ type: 'branch', action: 'create', id: item.id }));
  if (item.targets?.length) button(actions, 'Merge into current', () => send({ type: 'branch', action: 'merge', id: item.id }));
}

function short(id: string) {
  return rows.get(id)?.displayId ?? id.slice(0, 8);
}

function inspect(item: Revision, base?: string, mode: 'parent' | 'compare' | 'fork' | 'working' = 'parent') {
  if (!visible.includes(item)) {
    status.textContent = 'Revision hidden by branch filters';
    return;
  }
  if (selected && selected.id !== item.id) back.push(selected.id);
  selected = item;
  const work = mode === 'working';
  from = mode === 'compare' || mode === 'fork' ? base : undefined;
  comparisonBase = from ?? anchor;
  graph.update({ selected: item.id, base: comparisonBase });
  el('back').toggleAttribute('disabled', !back.length);
  describe(item);
  const bar = text(summary, 'div', '');
  bar.className = 'comparison';
  const caption = text(bar, 'strong', work ? item.displayId + ' → Working files' :
    base ? short(base) + ' → ' + item.displayId : 'Initial revision');
  caption.id = 'range';
  if (from && base) {
    const start = rows.get(base)!;
    button(bar, 'Swap', () => { inspect(start, item.id, 'compare'); graph.focus(start.id); });
    button(bar, mode === 'fork' ? 'Direct' : 'From fork', () => inspect(item, base, mode === 'fork' ? 'compare' : 'fork'));
  } else if (!work) {
    if (item.parentIds.length > 1) {
      const parents = document.createElement('select');
      item.parentIds.forEach((id, i) => parents.add(new Option('Parent ' + (i + 1) + ' · ' + short(id), id)));
      parents.value = base!;
      parents.onchange = () => inspect(item, parents.value);
      bar.append(parents);
    }
    button(bar, anchor ? 'Cancel start' : 'Compare from here', () => {
      anchor = anchor ? undefined : item.id;
      inspect(item, base);
      if (anchor) status.textContent = 'Select the other revision · Esc to cancel';
    });
    button(bar, 'Working files', () => { anchor = undefined; inspect(item, item.id, 'working'); });
  }
  if (from || work) button(bar, 'Clear', () => choose(item));
  el('review').textContent = 'Loading changes…';
  setFileCount(0);
  send({ type: 'select', id: work ? 'WORKTREE' : item.id, base, key: ++key, fork: mode === 'fork' });
}

function choose(item: Revision, compare = false) {
  seeking = undefined;
  pendingMatch = undefined;
  const start = anchor ?? (compare ? from ?? selected?.id : undefined);
  anchor = undefined;
  if (compare || start) showDetails(true);
  if (start && start !== item.id) inspect(item, start, 'compare');
  else inspect(item, item.parentIds[0]);
  results.hidden = menu.hidden = true;
}

function go(item?: Revision, compare = false) {
  if (!item) return;
  if (!visible.includes(item) && searchable.includes(item)) {
    displayCount = Math.min(rows.size, [...rows.keys()].indexOf(item.id) + 1 + contextSize);
    draw();
  }
  choose(item, compare);
  graph.focus(item.id);
}

function searchState() {
  const term = search.value.trim();
  const number = oldest?.displayId.startsWith('cs:') ? /^(?:cs:)?(\d+)$/i.exec(term)?.[1] : undefined;
  const exact = number ? rows.get(number) : undefined;
  const target = more && !exact && number && Number(number) < Number(oldest?.id) ? number : undefined;
  const canScan = more && !!term && !term.startsWith('file:') && !/^cs:\d+$/i.test(term);
  const limit = Math.max(resultLimit, (pendingMatch ?? -1) + 1);
  return { exact, target, canScan, needsOlder: !!target || canScan && matches.length < limit };
}

function query() {
  const terms = search.value.trim().toLowerCase().match(/(?:[^\s"]+|"[^"]*")+/g) ?? [];
  const filters = terms.map(term => {
    const value = term.replaceAll('"', '');
    const arg = value.slice(value.indexOf(':') + 1);
    if (value.startsWith('merge:')) return (item: Revision) => (item.parentIds.length > 1) === (arg === 'true');
    if (value.startsWith('cs:')) return (item: Revision) => item.displayId === value;
    if (value.startsWith('after:') || value.startsWith('before:')) {
      const date = Date.parse(arg + 'T00:00');
      return (item: Revision) => value.startsWith('after:') ? item.timestamp >= date : item.timestamp < date;
    }
    if (value.startsWith('author:')) return (item: Revision) => item.author.toLowerCase().includes(arg);
    if (value.startsWith('branch:')) return (item: Revision) => item.branch.toLowerCase().includes(arg);
    return (item: Revision) => [item.id, item.message, item.branch, item.author, ...(item.badges ?? [])]
      .some(s => s.toLowerCase().includes(value));
  });
  matches = filters.length ? searchable.filter(item => filters.every(test => test(item))) : [];
  const { exact } = searchState();
  if (exact && matches.includes(exact)) matches = [exact, ...matches.filter(item => item !== exact)];
  status.textContent = (filters.length ? matches.length + ' matches · ' : '') + visible.length + ' revisions · ' +
    branches.length + ' branches' + (more || rows.size > displayCount ? ' · more available' : '') + '    |    Shift + click to compare';
  return filters.length ? new Set(matches.map(item => item.id)) : undefined;
}

function jumpToMatch(item: Revision) {
  lastMatch = item;
  showDetails(true);
  go(item);
}

function suggestions() {
  results.replaceChildren();
  results.hidden = false;
  const name = search.value.trim();
  if (name.startsWith('file:')) {
    button(results, 'Open history for ' + name.slice(5), () => loadFile(name.slice(5)));
    return;
  }
  if (!name) {
    text(results, 'p', 'Commit message, Git ID or changeset number · Enter to jump · Esc to stop');
    text(results, 'p', 'author:  ·  branch:  ·  merge:true  ·  after:YYYY-MM-DD  ·  before:YYYY-MM-DD  ·  cs:  ·  file:path');
    return;
  }
  const { exact, needsOlder, canScan } = searchState();
  if (exact && matches[0] !== exact) {
    text(results, 'p', exact.displayId + ' hidden by branch filters');
  }
  for (const item of matches.slice(0, resultLimit)) {
    button(results, item.displayId + '   ·   ' + item.subject + '   ·   ' + item.branch, () => jumpToMatch(item),
      [item.displayId, item.branch, item.author, item.message].join('\n'));
  }
  if (needsOlder) text(results, 'p', 'Searching older revisions… · Esc to stop');
  else if (!matches.length && !exact) text(results, 'p', 'No matches in visible history');
  if (matches.length > resultLimit || canScan && matches.length >= resultLimit) {
    button(results, 'More matches', () => {
      resultLimit += resultStep;
      continueSearch();
    });
  }
}

function continueSearch() {
  if (results.hidden && pendingMatch === undefined) return;
  const { needsOlder, target } = searchState();
  if (pendingMatch !== undefined && (!needsOlder || !target && matches[pendingMatch])) {
    const item = matches[pendingMatch] ?? matches[0];
    pendingMatch = undefined;
    if (item) return jumpToMatch(item);
  }
  suggestions();
  if (!scanning && needsOlder) {
    scanning = search.value;
    send({ type: 'scan', target });
  }
}

function firstVisible() {
  return visible.find(item => item.id === current) ?? visible[0];
}

function clearSelection() {
  ++key;
  switchButton.hidden = true;
  setFileCount(0);
  selected = undefined;
  anchor = from = comparisonBase = undefined;
  summary.textContent = rows.size ? 'No visible revisions. Check branch filters.' : 'No history';
  el('review').replaceChildren();
  el('back').toggleAttribute('disabled', true);
}

function filterBranches(all: Revision[]) {
  const tips = new Map<string, Revision>();
  for (const row of all) if (!tips.has(row.branch)) tips.set(row.branch, row);
  const merged = new Set(all.filter(row => row.merged).map(row => row.branch));
  const main = currentBranch && tips.has(currentBranch) ? currentBranch :
    rows.get(current ?? '')?.branch ?? all.find(item => currentBranch && item.badges?.includes(currentBranch))?.branch;
  const active = highlight ?? selected?.branch ?? main;
  const related = new Set([active]);
  for (const row of all) for (const [index, parent] of row.parentIds.entries()) {
    const source = rows.get(parent);
    if (!source || source.branch === row.branch) continue;
    if (row.branch === active) related.add(source.branch);
    if (source.branch === active) related.add(row.branch);
    if (index > 0 && tips.get(source.branch) === source) merged.add(source.branch);
  }
  const shown = new Set([...tips.keys()].filter(name => {
    if (prefs.hidden.includes(name) || prefs.hideMerged && name !== main && merged.has(name)) return false;
    return scope === 'All' || (scope === 'Current' ? name === main : related.has(name));
  }));
  searchable = all.filter(row => shown.has(row.branch));
  el('filters').textContent = 'Branches · ' + shown.size + (shown.size < tips.size ? '/' + tips.size : '');
  return { shown, main };
}

function draw(filterChanged = false) {
  const all = [...rows.values()];
  const { shown, main } = filterBranches(all);
  el('older').hidden = !more && displayCount >= all.length;
  visible = all.slice(0, displayCount).filter(row => shown.has(row.branch));
  branches = [...new Set(visible.map(row => row.branch))];
  const priority = (name: string) => prefs.pins.includes(name) ? 0 : name === main ? 1 : 2;
  branches.sort((a, b) => priority(a) - priority(b) || a.split('/').length - b.split('/').length || a.localeCompare(b));
  if (filterChanged || selected && rows.get(selected.id) === selected) {
    const available = new Set(visible.map(item => item.id));
    const retained = back.filter(id => available.has(id));
    back.splice(0, back.length, ...retained);
    el('back').toggleAttribute('disabled', !back.length);
    if (!selected || !available.has(selected.id)) {
      clearSelection();
      const first = firstVisible();
      if (first) inspect(first, first.parentIds[0]);
    } else if (from && !available.has(from)) {
      inspect(selected, selected.parentIds[0]);
    }
  }
  if (highlight && !shown.has(highlight)) highlight = undefined;
  graph.draw({ rows: visible.slice().reverse(), branches, pins: prefs.pins, current, selected: selected?.id,
    base: comparisonBase, matches: query(), highlight });
  if (filterChanged) graph.focus(selected?.id);
}

function branchMenu() {
  menu.replaceChildren();
  const filter = document.createElement('input');
  filter.placeholder = 'Filter branches';
  menu.append(filter);
  const options = text(menu, 'div', '');
  for (const name of ['All', 'Current', 'Related']) {
    const option = button(options, name, () => {
      scope = name;
      prefs.hidden = [];
      highlight = undefined;
      if (scope === 'All') prefs.hideMerged = false;
      save();
      draw(true);
      branchMenu();
    });
    option.setAttribute('aria-pressed', String(scope === name));
  }
  const hide = button(options, 'Hide merged', () => { prefs.hideMerged = !prefs.hideMerged; save(); draw(true); branchMenu(); });
  hide.setAttribute('aria-pressed', String(prefs.hideMerged));
  const list = text(menu, 'div', '');
  function rebuild() {
    list.replaceChildren();
    const names = new Set([...rows.values()].map(row => row.branch));
    const shown = new Set(searchable.map(row => row.branch));
    const groups = new Map<string, HTMLElement>();
    for (const name of [...names].sort()) {
      if (!name.toLowerCase().includes(filter.value.toLowerCase())) continue;
      const prefix = name.slice(0, Math.max(0, name.lastIndexOf('/')));
      if (prefix && !groups.has(prefix)) {
        const group = document.createElement('details');
        group.open = true;
        text(group, 'summary', prefix);
        list.append(group);
        groups.set(prefix, group);
      }
      const entry = text(groups.get(prefix) ?? list, 'div', '');
      const pin = button(entry, prefs.pins.includes(name) ? '★' : '☆', () => { toggle(prefs.pins, name); draw(); rebuild(); }, 'Pin branch');
      pin.className = 'pin';
      const toggleButton = button(entry, name, () => { toggle(prefs.hidden, name); draw(true); rebuild(); });
      toggleButton.className = shown.has(name) ? 'shown' : 'dim';
    }
  }
  filter.oninput = rebuild;
  rebuild();
}

function load(type: 'refresh' | 'older' | 'all', target?: string) {
  pendingMatch = undefined;
  results.hidden = true;
  seeking = target;
  status.textContent = target ? 'Finding revision · Esc to stop' : 'Loading history…';
  send({ type, target });
}

function loadFile(name: string) {
  if (!name.trim()) return;
  pendingMatch = undefined;
  search.value = '';
  results.hidden = true;
  send({ type: 'refresh', path: name.trim() });
}

window.addEventListener('message', ({ data }: MessageEvent<Update>) => {
  if (data.type === 'error') {
    if (data.scan) {
      const failedTerm = scanning;
      scanning = undefined;
      if (results.hidden) return;
      if (failedTerm !== search.value) return continueSearch();
      pendingMatch = undefined;
      results.replaceChildren();
      text(results, 'p', data.message);
    }
    if (data.key !== undefined && data.key !== key) return;
    status.textContent = data.message;
    if (data.key !== undefined && !el('review').childElementCount) el('review').textContent = data.message;
    return;
  }
  if (data.type === 'files') {
    if (data.key !== key) return;
    if (from && data.base && data.base !== from) {
      el('range').textContent = 'Fork ' + short(data.base) + ' → ' + selected!.displayId;
      comparisonBase = data.base;
      graph.update({ base: comparisonBase });
    }
    setFileCount(data.files.length);
    review(data.files, index => send({ type: 'open', key, index }), index => send({ type: 'history', key, index }));
    return;
  }
  const changedFile = file !== data.file;
  if (!data.append) {
    rows.clear();
    back.length = 0;
    anchor = from = comparisonBase = undefined;
  }
  for (const row of data.items) rows.set(row.id, row);
  oldest = data.items.at(-1) ?? (data.append ? oldest : undefined);
  current = data.current;
  currentBranch = data.branch;
  more = data.more;
  if (data.scan) {
    scanning = undefined;
    filterBranches([...rows.values()]);
    graph.update({ matches: query() });
    continueSearch();
    return;
  }
  if (changedFile) displayCount = 0;
  displayCount = Math.min(rows.size, data.append ? displayCount + pageSize : Math.max(pageSize, displayCount));
  file = prefs.file = data.file;
  save();
  if (changedFile) {
    pendingMatch = undefined;
    scope = 'All';
    search.value = '';
    results.hidden = true;
  }
  const banner = el('scope');
  banner.hidden = !file;
  banner.replaceChildren();
  if (file) {
    text(banner, 'strong', file);
    button(banner, 'All history ×', () => load('all'));
  }
  menu.hidden = true;
  draw();
  if (changedFile && prefs.zoom < 70) graph.resetZoom();
  if (data.target && data.target === seeking && !rows.has(data.target) && more) {
    load('older', data.target);
    return;
  }
  const target = data.target && data.target === seeking ? data.target : undefined;
  const destination = target && searchable.find(item => item.id === target);
  if (destination) go(destination);
  else if (!data.append) {
    const initial = searchable.find(item => item.id === selected?.id) ?? firstVisible();
    selected = undefined;
    if (initial && !results.hidden) inspect(initial, initial.parentIds[0]);
    else if (initial) go(initial);
    else clearSelection();
  } else graph.focus(selected?.id);
  if (!results.hidden) continueSearch();
  if (target && !destination) {
    seeking = undefined;
    status.textContent = rows.has(target) ? 'Revision hidden by branch filters' : 'Revision not found';
  }
});

function openSearch() {
  menu.hidden = true;
  if (!results.hidden) return;
  results.hidden = false;
  continueSearch();
}
search.onfocus = search.onclick = openSearch;
search.oninput = event => {
  clearTimeout(searchTimer);
  seeking = undefined;
  pendingMatch = undefined;
  lastMatch = undefined;
  resultLimit = resultStep;
  results.scrollTop = 0;
  graph.update({ matches: query() });
  suggestions();
  graph.focus(matches[0]?.id);
  if (!(event as InputEvent).isComposing) searchTimer = window.setTimeout(continueSearch, 250);
};
search.onkeydown = e => {
  if (e.key !== 'Enter' || e.isComposing) return;
  clearTimeout(searchTimer);
  const term = search.value.trim();
  if (term.startsWith('file:')) return loadFile(term.slice(5));
  if (!term) return;
  pendingMatch = lastMatch && lastMatch === selected ? matches.indexOf(lastMatch) + 1 : 0;
  continueSearch();
};
el('refresh').onclick = () => load('refresh');
el('older').onclick = () => {
  if (displayCount >= rows.size) return load('older');
  displayCount = Math.min(rows.size, displayCount + pageSize);
  draw();
  graph.focus(selected?.id);
};
el('home').onclick = () => {
  pendingMatch = undefined;
  results.hidden = true;
  prefs.hidden = [];
  prefs.hideMerged = false;
  scope = 'All';
  highlight = undefined;
  search.value = '';
  save();
  if (file) load('all', current);
  else if (current && !rows.has(current) && more) load('older', current);
  else { draw(); go(rows.get(current ?? '')); }
};
el('details').onclick = () => showDetails(!prefs.details);
el('back').onclick = () => {
  const old = rows.get(back.pop()!);
  selected = undefined;
  go(old);
};
el('filters').onclick = () => {
  results.hidden = true;
  menu.hidden = !menu.hidden;
  if (!menu.hidden) branchMenu();
};
document.addEventListener('pointerdown', e => {
  const target = e.target as HTMLElement;
  if (!target.closest('#filtersMenu,#filters')) menu.hidden = true;
  if (!target.closest('#results,#search')) {
    pendingMatch = undefined;
    results.hidden = true;
  }
});
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault(); search.focus(); search.select(); openSearch(); return;
  }
  if (e.key === 'Escape') {
    pendingMatch = undefined;
    seeking = undefined;
    search.value = '';
    search.blur();
    menu.hidden = results.hidden = true;
    anchor = highlight = undefined;
    draw();
    if (selected) choose(selected);
    return;
  }
  if ((e.target as Element).closest('input,select,textarea,button:not(.dot),summary')) return;
  if (e.key === 'Home') el('home').click();
  else if (e.key === 'Enter' && selected) openAll();
  else if (e.key.startsWith('Arrow') && selected) {
    const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? 1 : -1;
    const row = selected;
    const same = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
    const lane = branches[branches.indexOf(row.branch) - step];
    const candidates = visible.filter(r => r.branch === (same ? row.branch : lane));
    const next = same ? candidates[candidates.indexOf(row) + step] :
      candidates.sort((a, b) => Math.abs(a.timestamp - row.timestamp) - Math.abs(b.timestamp - row.timestamp))[0];
    go(next, e.shiftKey);
  } else return;
  e.preventDefault();
});

const handle = el('resize');
handle.onpointerdown = e => handle.setPointerCapture(e.pointerId);
handle.onpointermove = e => {
  if (!handle.hasPointerCapture(e.pointerId)) return;
  prefs.width = Math.max(250, Math.min(innerWidth * .6, innerWidth - e.clientX));
  aside.style.width = prefs.width + 'px';
};
handle.onpointerup = save;
if (prefs.width) aside.style.width = prefs.width + 'px';
showDetails(prefs.details);
load('refresh');
