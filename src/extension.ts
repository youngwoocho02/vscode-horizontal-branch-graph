import * as vscode from 'vscode';
import * as path from 'path';
import { GitExtension, GitHistory } from './git';
import { PlasticHistory, PlasticSource } from './plastic';
import { Change, FileRow, History, Revision, Update, PanelRequest, pageSize } from './history';

async function repositories(): Promise<History[]> {
  const sources: History[] = [];
  const git = vscode.extensions.getExtension<GitExtension>('vscode.git');
  if (git) {
    const extension = await git.activate();
    if (extension.enabled) {
      const api = extension.getAPI(1);
      if (api.state === 'uninitialized') {
        await new Promise<void>(resolve => {
          const listener = api.onDidChangeState(() => { listener.dispose(); resolve(); });
        });
      }
      for (const repo of api.repositories) sources.push(new GitHistory(api, repo));
    }
  }
  const plastic = vscode.extensions.getExtension<{ history?: PlasticSource }>('fedtop.plastic-scm-diff-viewer');
  if (plastic && (plastic.isActive || (await vscode.workspace.findFiles('**/.plastic/*', null, 1)).length)) {
    const source = (await plastic.activate())?.history;
    if (source) sources.push(new PlasticHistory(source));
  }
  return sources;
}


// VS Code opens these as pictures and cannot draw an empty side, so a picture that exists on one side opens alone.
const IMAGE = /\.(?:jpe?g|jpe|png|bmp|gif|ico|webp|avif|svg)$/i;

function relative(root: string, file: string) {
  return path.relative(root, file).split(path.sep).join('/');
}

function inside(root: string, file: string) {
  const name = relative(root, file);
  return name && name !== '..' && !name.startsWith('../') && !path.isAbsolute(name);
}

function fileRow(root: string, change: Change): FileRow {
  const { uri, originalUri, modifiedUri, added, deleted } = change;
  const name = relative(root, uri.fsPath);
  const oldPath = originalUri && relative(root, originalUri.fsPath);
  const moved = oldPath && oldPath !== name && modifiedUri;
  const status = change.status ?? (!originalUri ? 'A' : !modifiedUri ? 'D' : moved ? 'R' : 'M');
  return { path: name, oldPath: moved ? oldPath : undefined, status, added, deleted };
}

async function changeBranch(history: History, item: Revision, action: string) {
  if (action !== 'create' && action !== 'merge') return false;
  const targets = item.targets ?? [];
  if (action !== 'create' && !targets.length) return false;
  const creating = action === 'create';
  const name = creating ? (await vscode.window.showInputBox({ prompt: 'New branch at ' + item.displayId,
    value: item.branch.startsWith('/') ? item.branch + '/' : '' }))?.trim()
    : targets.length === 1 ? targets[0] : await vscode.window.showQuickPick(targets, { title: 'Select a branch to ' + action });
  if (!name) return false;
  const prompt = creating ? 'Create ' + name + ' at ' + item.displayId : 'Merge ' + name + ' into the current branch';
  const accept = action[0].toUpperCase() + action.slice(1);
  if (await vscode.window.showWarningMessage(prompt + '?', { modal: true, detail: history.root }, accept) !== accept) return false;
  await history.branchAction(action, name, item.id);
  return true;
}

async function switchWorkspace(history: History, item: Revision) {
  const target = await vscode.window.showQuickPick(history.switchTargets(item), {
    title: 'Switch ' + history.root, placeHolder: 'Local changes are never discarded. If they block the switch, nothing changes.' });
  if (!target) return false;
  try {
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Switching to ' + target.label + '…' }, target.run);
  } catch (error) {
    const { stderr, message } = error as Error & { stderr?: string };
    void vscode.window.showErrorMessage('Could not switch to ' + target.label, { modal: true, detail: stderr?.trim() || message });
  }
  return true;
}

async function resolveFile(root: string, name: string) {
  if (/[\\/]/.test(name)) return path.resolve(root, name);
  const matches = await vscode.workspace.findFiles(new vscode.RelativePattern(root, '**/' + name), undefined, 100);
  const paths = matches.filter(uri => path.basename(uri.fsPath) === name).map(uri => relative(root, uri.fsPath));
  if (paths.length < 2) return path.resolve(root, paths[0] ?? name);
  const selected = await vscode.window.showQuickPick(paths, { title: 'Select file history' });
  return selected && path.resolve(root, selected);
}

function createPanel(history: History) {
  return vscode.window.createWebviewPanel('branchExplorer', 'Branches · ' + path.basename(history.root),
    vscode.ViewColumn.Active, { retainContextWhenHidden: true });
}

function sourceKey({ id, root }: History) {
  return id + ':' + root;
}

function showGraph(context: vscode.ExtensionContext, panel: vscode.WebviewPanel, history: History, initialFile?: string) {
  const dist = vscode.Uri.joinPath(context.extensionUri, 'dist');
  const view = panel.webview;
  view.options = { enableScripts: true, localResourceRoots: [dist] };
  const asset = (name: string) => view.asWebviewUri(vscode.Uri.joinPath(dist, name));
  const send = (message: Update) => view.postMessage(message);
  const items = new Map<string, Revision>();
  let file = initialFile;
  let historyQueue = Promise.resolve();
  let selection: { key: number; comparison: Promise<{ title: string; changes: Change[]; from?: string }> } | undefined;

  async function read(name?: string, request?: PanelRequest) {
    const scan = request?.type === 'scan';
    const append = scan || request?.type === 'older';
    const target = request && 'target' in request ? request.target : undefined;
    if (append) name = file;
    if (name && !inside(history.root, name)) throw Error('Select a file in this repository');
    const page: Revision[] = [];
    const start = append ? items.size : 0;
    const previous = append ? Array.from(items.keys()).at(-1) : undefined;
    const displayed = request && Number.isSafeInteger(request.displayCount) ? Math.min(request.displayCount, items.size) : 0;
    const count = scan ? history.batchSize(name, previous, target) :
      !append && name === file ? Math.max(displayed, pageSize) : pageSize;
    let full = false;
    do {
      const size = Math.min(count - page.length, start + page.length ? history.batchSize(name) : pageSize);
      const batch = await history.readPage(start + page.length, size, name, page.at(-1)?.id ?? previous);
      page.push(...batch);
      full = batch.length === size;
    } while (full && page.length < count);
    file = name;
    if (!append) {
      items.clear();
      selection = undefined;
    }
    const prior = items.size;
    for (const item of page) items.set(item.id, item);
    await send({ type: 'graph', items: page, scan, current: history.currentHistoryItemRef?.revision,
      branch: history.currentHistoryItemRef?.name, append, target, file: file && relative(history.root, file), more: full && items.size > prior });
  }

  function load(name?: string, request?: PanelRequest) {
    const task = historyQueue.then(() => read(name, request));
    historyQueue = task.catch(() => {});
    return task;
  }

  view.onDidReceiveMessage(async (request: PanelRequest) => {
    const key = 'key' in request ? request.key : undefined;
    try {
      switch (request.type) {
        case 'scan':
        case 'refresh':
        case 'all':
        case 'older': {
          const next = request.path ? await resolveFile(history.root, request.path) : request.type === 'all' ? undefined : file;
          if (request.path && !next) return;
          await load(next, request);
          return;
        }
        case 'branch': {
          const item = items.get(request.id);
          if (item && await changeBranch(history, item, request.action)) await load(file, request);
          return;
        }
        case 'switch': {
          const item = items.get(request.id);
          if (item && await switchWorkspace(history, item)) await load(file, request);
          return;
        }
        case 'select': {
          const { id, base, key, fork } = request;
          const item = items.get(id);
          const reference = base && items.get(base);
          const worktree = id === 'WORKTREE';
          if (!item && !(worktree && reference)) return;
          if (base && !reference && !item?.parentIds.includes(base)) throw Error('Unknown comparison base');
          const start = fork && reference ? history.commonAncestor(reference.id, id) : Promise.resolve(base);
          const comparison = start.then(async from => {
            if (fork && !from) throw Error('No common ancestor');
            const prefix = from ? (items.get(from)?.displayId ?? from.slice(0, 8)) + ' → ' : '';
            const title = prefix + (item ? item.displayId + ' · ' + item.subject : 'Working files');
            const changes = await history.provideHistoryItemChanges(id, from);
            return { title, changes, from };
          });
          const active = selection = { key, comparison };
          const { changes, from } = await comparison;
          if (selection !== active) return;
          await send({ type: 'files', key, base: from, files: changes.map(c => fileRow(history.root, c)) });
          return;
        }
        case 'history':
        case 'open': {
          const active = selection;
          if (!active || active.key !== key) return;
          const { changes, title } = await active.comparison;
          if (selection !== active) return;
          const index = request.index;
          if (index !== undefined && (!Number.isInteger(index) || !changes[index])) return;
          const single = index === undefined ? undefined : changes[index];
          const beside = { preview: true, viewColumn: (panel.viewColumn ?? vscode.ViewColumn.One) + 1 };
          if (request.type === 'history') {
            if (single) await load(single.uri.fsPath);
          } else if (single?.originalUri && single.modifiedUri) {
            await vscode.commands.executeCommand('vscode.diff', single.originalUri, single.modifiedUri, title, beside);
          } else if (single && IMAGE.test(single.uri.path)) {
            await vscode.commands.executeCommand('vscode.open', single.modifiedUri ?? single.originalUri, beside);
          } else if (changes.length) {
            await vscode.commands.executeCommand('_workbench.openMultiDiffEditor', { title, resources: single ? [single] : changes });
          }
        }
      }
    } catch (error) {
      if (key !== undefined && selection?.key !== key) return;
      await send({ type: 'error', message: String(error), key, scan: request.type === 'scan' });
    }
  });
  view.html = `<!doctype html><html><head>
    <meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${view.cspSource}; style-src ${view.cspSource}">
    <link rel="stylesheet" href="${asset('graph.css')}"></head>
    <body data-source="${sourceKey(history).replace(/[&"]/g, c => '&#' + c.charCodeAt(0) + ';')}"><header>
      <button id="refresh" title="Refresh history">↻</button><button id="older">Load older</button>
      <button id="back" title="Previous selection" disabled>←</button>
      <input id="search" type="search" placeholder="ID or commit message…" aria-label="Search history">
      <button id="filters">Branches</button><button id="home">Workspace</button>
      <button id="out" title="Zoom out">−</button><button id="fit">Fit</button><button id="in" title="Zoom in">+</button>
      <button id="details">Details</button><button id="switch" title="Switch the workspace to the selected revision or its branch" hidden></button>
    </header>
    <div id="scope" hidden></div><div id="results" hidden></div><div id="filtersMenu" hidden></div>
    <main><div id="chart"><section tabindex="0"><div id="canvas"></div></section><canvas id="map"></canvas></div>
    <div id="resize"></div><aside><div id="summary"></div><div id="review"></div></aside></main>
    <footer role="status">Loading history…</footer><script type="module" src="${asset('graph.js')}"></script></body></html>`;
  return { panel, reveal(name?: string) {
    panel.reveal();
    if (name !== file) return load(name);
  } };
}

export function activate(context: vscode.ExtensionContext) {
  const panels = new Map<string, ReturnType<typeof showGraph>>();
  function show(history: History, file?: string, panel = createPanel(history)) {
    const key = sourceKey(history);
    panels.set(key, showGraph(context, panel, history, file));
    panel.onDidDispose(() => panels.delete(key));
  }
  async function open(source?: vscode.SourceControl, file?: string) {
    const sources = (await repositories()).filter(s => !file || inside(s.root, file));
    const match = sources.find(s => s.id === source?.id && s.root === source.rootUri?.fsPath);
    if (!sources.length) {
      vscode.window.showInformationMessage('Open a Git repository or a Plastic SCM workspace with Plastic SCM 0.2.1 or later.');
      return;
    }
    const selected = match ?? (sources.length === 1 ? sources[0] : (await vscode.window.showQuickPick(
      sources.map(history => ({ label: history.root, description: history.id, history })), { title: 'Horizontal Branch Graph' }))?.history);
    if (!selected) return;
    const existing = panels.get(sourceKey(selected));
    if (existing) return existing.reveal(file);
    show(selected, file);
  }
  /** Fills the tab that VS Code keeps when its window reloads. */
  async function restore(panel: vscode.WebviewPanel, state?: { source?: string; file?: string }) {
    const history = (await repositories()).find(source => sourceKey(source) === state?.source);
    if (!history || panels.has(sourceKey(history))) return panel.dispose();
    show(history, state?.file && path.resolve(history.root, state.file), panel);
  }
  context.subscriptions.push(vscode.commands.registerCommand('branchExplorer.open', open),
    vscode.commands.registerCommand('branchExplorer.file', (uri?: vscode.Uri) => open(undefined, (uri ?? vscode.window.activeTextEditor?.document.uri)?.fsPath)),
    vscode.window.registerWebviewPanelSerializer('branchExplorer', { deserializeWebviewPanel: restore }));
}
