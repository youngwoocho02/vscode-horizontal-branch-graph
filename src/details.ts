import './details.css';
import type { FileRow } from './history';

const statusNames: Record<string, string> = {
  A: 'Added', D: 'Deleted', M: 'Modified', R: 'Renamed', C: 'Copied', T: 'Type changed'
};

let treeView = true;

export function review(files: FileRow[], open: (index?: number) => void, history: (index: number) => void): void {
  const panel = document.getElementById('review')!;
  panel.replaceChildren();

  const heading = document.createElement('div');
  heading.className = 'review-heading';
  const title = document.createElement('strong');
  title.textContent = 'Changed Files';
  const count = document.createElement('span');
  count.textContent = String(files.length);
  count.className = 'review-count';
  heading.append(title, count);

  function button(label: string, action: () => void, tooltip = label): HTMLButtonElement {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.title = tooltip;
    element.setAttribute('aria-label', tooltip);
    element.onclick = action;
    return element;
  }

  const compare = button('Open Changes', () => open());
  compare.className = 'review-open';
  compare.disabled = files.length === 0;

  const search = document.createElement('input');
  search.type = 'search';
  search.placeholder = 'Filter files…';
  search.setAttribute('aria-label', 'Filter files');
  search.oninput = render;

  const toolbar = document.createElement('div');
  toolbar.className = 'review-toolbar';
  const view = button('', () => {
    treeView = !treeView;
    render();
  }, 'Toggle tree or list view');
  toolbar.append(search, view);

  const statuses = document.createElement('div');
  statuses.className = 'review-statuses';
  const totals = new Map<string, number>();
  for (const file of files) {
    const status = file.status[0] || '?';
    totals.set(status, (totals.get(status) ?? 0) + 1);
  }
  let statusFilter = '';
  for (const [status, number] of [...totals].sort()) {
    const filter = button(`${status} ${number}`, () => {
      statusFilter = statusFilter === status ? '' : status;
      render();
    }, `Filter ${statusNames[status] ?? status}`);
    filter.dataset.status = status;
    statuses.append(filter);
  }

  const list = document.createElement('div');
  list.className = 'review-list';
  panel.append(heading, compare, toolbar, statuses, list);

  function fileRow(file: FileRow, index: number, name: string, parentPath: string): HTMLElement {
    const row = document.createElement('div');
    row.className = 'review-row';
    const entry = button('', () => open(index), file.oldPath ? `${file.oldPath} → ${file.path}` : file.path);
    entry.className = 'review-entry';
    const label = document.createElement('span');
    label.className = 'review-label';
    const filename = document.createElement('span');
    filename.textContent = name;
    label.append(filename);
    if (parentPath) {
      const path = document.createElement('small');
      path.textContent = parentPath;
      label.append(path);
    }
    const stats = document.createElement('span');
    stats.className = 'review-stats';
    for (const [amount, symbol, status] of [[file.added, '+', 'A'], [file.deleted, '−', 'D']] as const) {
      if (amount === undefined) continue;
      const stat = document.createElement('span');
      stat.textContent = `${symbol}${amount}`;
      stat.dataset.status = status;
      stats.append(stat);
    }
    const status = document.createElement('span');
    status.className = 'review-status';
    status.dataset.status = file.status[0] || '?';
    status.textContent = status.dataset.status;
    status.title = statusNames[status.dataset.status] ?? file.status;
    entry.append(label, stats, status);

    const copy = button('⧉', () => {
      void navigator.clipboard.writeText(file.path).then(() => {
        copy.title = 'Copied relative path';
      }, () => {
        copy.title = 'Unable to copy relative path';
      });
    }, 'Copy relative path');
    const log = button('◷', () => history(index), 'View file history');
    const actions = document.createElement('div');
    actions.className = 'review-actions';
    actions.append(copy, log);
    row.append(entry, actions);
    return row;
  }

  function render(): void {
    view.textContent = treeView ? 'Tree' : 'List';
    view.setAttribute('aria-pressed', String(treeView));
    for (const filter of statuses.querySelectorAll('button')) {
      filter.setAttribute('aria-pressed', String(filter.dataset.status === statusFilter));
    }
    list.replaceChildren();
    const query = search.value.trim().toLowerCase();
    const visible = files.map((file, index) => ({ file, index })).filter(({ file }) =>
      (!statusFilter || file.status[0] === statusFilter) &&
      (file.path.toLowerCase().includes(query) || file.oldPath?.toLowerCase().includes(query))
    );
    if (!visible.length) {
      const empty = document.createElement('p');
      empty.textContent = files.length ? 'No matching files' : 'No changed files';
      list.append(empty);
      return;
    }

    const directories = new Map<string, HTMLElement>();
    for (const { file, index } of visible.sort((a, b) => a.file.path.localeCompare(b.file.path))) {
      const parts = file.path.split('/');
      const name = parts.pop() || file.path;
      let parent: HTMLElement = list;
      let directory = '';
      if (treeView) {
        for (const part of parts) {
          directory += `${part}/`;
          let folder = directories.get(directory);
          if (!folder) {
            const group = document.createElement('details');
            group.open = true;
            const caption = document.createElement('summary');
            caption.textContent = part;
            caption.title = directory;
            folder = document.createElement('div');
            group.append(caption, folder);
            parent.append(group);
            directories.set(directory, folder);
          }
          parent = folder;
        }
      }
      parent.append(fileRow(file, index, name, treeView ? '' : parts.join('/')));
    }
  }

  render();
}
