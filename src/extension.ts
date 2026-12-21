import * as vscode from 'vscode';
import * as path from 'path';
import { GitExtension, GitHistory } from './git';
import { Change, History, Revision, Update } from './history';

async function repositories(): Promise<History[]> {
  const sources: History[] = [];
  const git = vscode.extensions.getExtension<GitExtension>('vscode.git');
  if (git) {
    const extension = await git.activate();
    if (extension.enabled) {
      const api = extension.getAPI(1);
      for (const repo of api.repositories) sources.push(new GitHistory(api, repo));
    }
  }
  const plastic = vscode.extensions.getExtension<{ history?: History }>('fedtop.plastic-scm-diff-viewer');
  if (plastic && (plastic.isActive || (await vscode.workspace.findFiles('**/.plastic/*', null, 1)).length)) {
    const source = (await plastic.activate())?.history;
    if (source) sources.push(source);
  }
  return sources;
}

function showGraph(context: vscode.ExtensionContext, history: History): vscode.WebviewPanel {
  const dist = vscode.Uri.joinPath(context.extensionUri, 'dist');
  const panel = vscode.window.createWebviewPanel('branchExplorer', 'Branches · ' + path.basename(history.root),
    vscode.ViewColumn.Active, { enableScripts: true, localResourceRoots: [dist], retainContextWhenHidden: true });
  const view = panel.webview;
  const asset = (name: string) => view.asWebviewUri(vscode.Uri.joinPath(dist, name));
  const send = (message: Update) => view.postMessage(message);
  let items: Revision[] = [];
  type Selection = { item: Revision; files: Promise<Change[]> };
  let selection: Selection | undefined;
  let limit = 50;
  let busy = false;

  view.onDidReceiveMessage(async request => {
    let active: Selection | undefined;
    try {
      if (request.type === 'refresh' || request.type === 'older') {
        if (busy) return;
        busy = true;
        try {
          const count = request.type === 'older' ? Math.min(limit + 50, 1000) : limit;
          const page = await history.read(count + 1);
          limit = count;
          items = page.slice(0, limit);
          selection = undefined;
          await send({ type: 'graph', items, current: history.currentHistoryItemRef?.revision,
            more: page.length > limit && limit < 1000 });
        } finally {
          busy = false;
        }
        return;
      }
      const item = items.find(row => row.id === request.id);
      if (!item) return;
      if (selection?.item !== item) {
        selection = { item, files: history.provideHistoryItemChanges(item.id, item.parentIds[0]) };
      }
      active = selection;
      const changes = await active.files;
      if (selection !== active) return;
      if (request.type === 'select') {
        await send({ type: 'files', id: item.id, files: changes.map(c => path.relative(history.root, c.uri.fsPath)) });
      } else if (request.type === 'open') {
        if (request.index !== undefined && (!Number.isInteger(request.index) || request.index < 0)) return;
        const resources = request.index === undefined ? changes : changes.slice(request.index, request.index + 1);
        if (!resources.length) return;
        const title = item.displayId + ' · ' + item.subject;
        const file = resources[0];
        if (request.index !== undefined && file.originalUri && file.modifiedUri) {
          await vscode.commands.executeCommand('vscode.diff', file.originalUri, file.modifiedUri, title);
        } else {
          await vscode.commands.executeCommand('_workbench.openMultiDiffEditor', { title, resources });
        }
      }
    } catch (error) {
      if (active && selection !== active) return;
      if (active) selection = undefined;
      await send({ type: 'error', message: String(error) });
    }
  });
  view.html = `<!doctype html><html><head>
    <meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${view.cspSource}; style-src ${view.cspSource}">
    <link rel="stylesheet" href="${asset('graph.css')}"></head>
    <body><header>
    <button id="refresh" title="Refresh history">↻</button><button id="older">Load older</button>
    <input type="search" placeholder="Find branch, author, change…" aria-label="Search loaded history">
    <button id="home">Workspace</button><button id="out" aria-label="Zoom out">−</button>
    <button id="in" aria-label="Zoom in">+</button><button id="details">Details</button>
    </header><main><section><div id="canvas"></div></section>
    <aside><div id="summary"></div><button id="open" disabled>Open Changes</button><div id="files"></div></aside></main>
    <footer role="status">Loading history…</footer><script type="module" src="${asset('graph.js')}"></script></body></html>`;
  return panel;
}

export function activate(context: vscode.ExtensionContext) {
  const panels = new Map<string, vscode.WebviewPanel>();
  context.subscriptions.push(vscode.commands.registerCommand('branchExplorer.open', async (source?: vscode.SourceControl) => {
    const sources = await repositories();
    const match = sources.find(s => s.id === source?.id && s.root === source.rootUri?.fsPath);
    if (!sources.length) {
      vscode.window.showInformationMessage('Open a Git repository or a Plastic SCM workspace with Plastic SCM 0.2.1 or later.');
      return;
    }
    const selected = match ?? (sources.length === 1 ? sources[0] : (await vscode.window.showQuickPick(
      sources.map(history => ({ label: history.root, description: history.id, history })), { title: 'Horizontal Branch Graph' }))?.history);
    if (!selected) return;
    const key = selected.id + ':' + selected.root;
    const open = panels.get(key);
    if (open) return open.reveal();
    const panel = showGraph(context, selected);
    panels.set(key, panel);
    panel.onDidDispose(() => panels.delete(key));
  }), { dispose: () => panels.forEach(panel => panel.dispose()) });
}
