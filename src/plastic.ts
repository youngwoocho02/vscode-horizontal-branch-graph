import { execFile } from 'node:child_process';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { BranchAction, Change, History, Revision, SwitchTarget, contextSize } from './history';

export interface PlasticSource {
  id: string;
  root: string;
  read(limit: number): Promise<Revision[]>;
  provideHistoryItemChanges(id: string, parent?: string): Promise<Change[]>;
}

interface PendingItem {
  codes: string[];
  path?: string;
  originalPath: string;
  moved: boolean;
  directory: boolean;
}

function changeset(id: string): string {
  if (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id))) throw new Error(`Invalid Plastic changeset: ${id}`);
  return id;
}

function xmlField(block: string, field: string): string {
  const value = new RegExp(`<${field}(?:\\s[^>]*)?>([\\s\\S]*?)</${field}>`, 'i').exec(block)?.[1] ?? '';
  const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(value);
  if (cdata) return cdata[1];
  return value.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (_, entity: string) => {
    const named: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
    return named[entity] ?? String.fromCodePoint(entity.startsWith('#x') ? parseInt(entity.slice(2), 16) : Number(entity.slice(1)));
  });
}

export class PlasticHistory implements History {
  private readonly known = new Map<string, Revision>();
  private readonly tips = new Map<string, string[]>();
  constructor(private source: PlasticSource) {}

  batchSize(file?: string, before?: string, target?: string) {
    // File history uses an explicit list of IDs on the command line.
    if (file) return 250;
    const distance = before && target && /^\d+$/.test(target) ? Number(before) - Number(target) : 0;
    return distance > 0 ? Math.min(distance + contextSize, 5000) : 5000;
  }

  get id() { return this.source.id; }
  get root() { return this.source.root; }
  currentHistoryItemRef?: { revision: string; name?: string };

  private cm(args: string[]): Promise<string> {
    const executable = vscode.workspace.getConfiguration('plasticDiff', vscode.Uri.file(this.root)).get<string>('cmPath', 'cm');
    return new Promise((resolve, reject) => {
      execFile(executable, args, { cwd: this.root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
        if (error) reject(new Error(stderr.trim() || error.message));
        else resolve(stdout);
      });
    });
  }

  private async branchTips(): Promise<{ id: string; name: string }[]> {
    const output = await this.cm(['find', 'branch', '--format={changeset}:{name}', '--nototal']);
    return Array.from(output.matchAll(/^(\d+):([^\r\n]+)/gm), ([, id, name]) => ({ id, name }));
  }

  private async revisions(ids: string[] | undefined, limit: number, through?: string): Promise<Revision[]> {
    if (ids?.length === 0) return [];
    const args = ['find', 'changeset'];
    if (ids) args.push('where ' + ids.map(id => `changesetid = ${changeset(id)}`).join(' or '));
    else if (through) args.push('where changesetid <= ' + changeset(through));
    else args.push('where changesetid > 0');
    args.push('order', 'by', 'changesetid', 'desc', 'limit', String(limit));
    args.push('--xml', '--nototal');
    const output = await this.cm(args);
    const items = Array.from(output.matchAll(/<CHANGESET\b[^>]*>([\s\S]*?)<\/CHANGESET>/gi), ([, block]) => {
      const id = changeset(xmlField(block, 'CHANGESETID') || xmlField(block, 'NAME'));
      const parent = xmlField(block, 'PARENT');
      const message = xmlField(block, 'COMMENT');
      return {
        id, displayId: 'cs:' + id, parentIds: /^\d+$/.test(parent) && Number(parent) > 0 ? [parent] : [],
        branch: xmlField(block, 'BRANCH'), message, subject: message.split(/\r?\n/)[0] || 'cs:' + id,
        author: xmlField(block, 'OWNER'), timestamp: Date.parse(xmlField(block, 'DATE')),
      };
    });
    if (!items.length) return [];
    const destinations = ids ? items.map(item => 'dstchangeset = ' + item.id).join(' or ') :
      `dstchangeset >= ${items.at(-1)!.id} and dstchangeset <= ${items[0].id}`;
    const merges = await this.cm(['find', 'merge', 'where ' + destinations, '--format={srcchangeset}:{dstchangeset}:{type}', '--nototal']);
    const byId = new Map(items.map(item => [item.id, item]));
    for (const line of merges.split(/\r?\n/)) {
      const [source, destination, type] = line.split(':');
      const parents = byId.get(destination)?.parentIds;
      if (type === 'merge' && parents && !parents.includes(changeset(source))) parents.push(source);
    }
    return items;
  }

  async readPage(offset: number, limit: number, file?: string, before?: string): Promise<Revision[]> {
    if (!offset) {
      const [header, workspace, tips] = await Promise.all([
        this.cm(['status', '--header', '--machinereadable', '--fieldseparator=\t']), this.cm(['wi']), this.branchTips(),
      ]);
      this.tips.clear();
      for (const { id, name } of tips) {
        const names = this.tips.get(id) ?? [];
        names.push(name);
        this.tips.set(id, names);
      }
      this.currentHistoryItemRef = { revision: changeset(header.trim().split('\t')[1]), name: workspace.match(/(\/[^@\r\n]*)@/)?.[1] };
    }
    let items: Revision[];
    if (file) {
      const raw = await this.cm(['history', file, '--moveddeleted', `--limit=${offset + limit}`, '--format={changesetid}']);
      const ids = [...new Set(raw.split(/\r?\n/).map(line => line.trim()).filter(line => /^\d+$/.test(line)))];
      items = await this.revisions(ids.reverse().slice(offset, offset + limit), limit);
    } else {
      items = before ? await this.revisions(undefined, limit, String(Number(before) - 1)) : await this.source.read(limit);
    }
    return items.map(item => {
      this.known.set(item.id, item);
      const badges = this.tips.get(item.id) ?? [];
      return { ...item, badges, targets: badges.filter(name => name !== this.currentHistoryItemRef?.name) };
    });
  }

  async provideHistoryItemChanges(id: string, parent?: string): Promise<Change[]> {
    if (id !== 'WORKTREE') {
      changeset(id);
      if (parent !== '0') return this.source.provideHistoryItemChanges(id, parent === undefined ? undefined : changeset(parent));
      if (id === '0') return [];
      const output = await this.cm(['diff', 'cs:0', `cs:${id}`, '--format=\x1e{status}\x1f{path}\x1f{type}']);
      return output.split('\x1e').flatMap(record => {
        const [status, filename, type] = record.trim().split('\x1f');
        if (status !== 'A' || !filename || type === 'D') return [];
        const unquoted = filename.replace(/^"|"$/g, '');
        const absolute = path.isAbsolute(unquoted) ? unquoted : path.join(this.root, unquoted);
        const uri = vscode.Uri.file(absolute);
        return [{ uri, modifiedUri: uri.with({ scheme: 'plastic', query: `ref=${encodeURIComponent('cs:' + id)}` }), status }];
      });
    }
    const { base, items } = await this.pending();
    const directoryMoves = items.filter(item => item.moved && item.directory).sort((a, b) => b.path!.length - a.path!.length);
    const result: Change[] = [];
    for (const { codes, path: filename, originalPath, moved, directory } of items) {
      if (directory || !filename) continue;
      const status = moved ? 'R' : codes.some(code => ['DE', 'LD'].includes(code)) ? 'D' : codes.some(code => ['AD', 'CP', 'PR'].includes(code)) ? 'A' : codes.some(code => ['CH', 'RP'].includes(code)) ? 'M' : undefined;
      if (!status) continue;
      const directoryMove = directoryMoves.find(move => filename.startsWith(move.path + '/'));
      const original = !moved && directoryMove ? directoryMove.originalPath + filename.slice(directoryMove.path!.length) : originalPath;
      const uri = vscode.Uri.file(path.resolve(this.root, filename));
      const originalUri = status === 'A' ? undefined : vscode.Uri.file(path.resolve(this.root, original)).with({ scheme: 'plastic', query: `ref=${encodeURIComponent('cs:' + base)}` });
      result.push({ uri, originalUri, modifiedUri: status === 'D' ? undefined : uri, status });
    }
    if (!parent || parent === base) return result;
    const historical = await this.provideHistoryItemChanges(base, changeset(parent));
    const combined = new Map(historical.map(change => [change.uri.fsPath, {
      ...change, modifiedUri: change.modifiedUri ? change.uri : undefined,
    }]));
    for (const pending of result) {
      const oldPath = pending.originalUri?.fsPath ?? pending.uri.fsPath;
      const previous = combined.get(oldPath);
      if (previous) combined.delete(oldPath);
      const originalUri = previous ? previous.originalUri : pending.originalUri?.with({ query: `ref=${encodeURIComponent('cs:' + parent)}` });
      if (!originalUri && !pending.modifiedUri) continue;
      combined.set(pending.uri.fsPath, { uri: pending.uri, originalUri, modifiedUri: pending.modifiedUri });
    }
    return [...combined.values()];
  }

  async commonAncestor(a: string, b: string): Promise<string | undefined> {
    const base = this.currentHistoryItemRef?.revision;
    const left = a === 'WORKTREE' ? base : a;
    const right = b === 'WORKTREE' ? base : b;
    if (!left || !right) return undefined;
    const frontier = new Map<string, number>([[changeset(left), 1]]);
    frontier.set(changeset(right), (frontier.get(right) ?? 0) | 2);
    while (frontier.size) {
      const id = [...frontier.keys()].reduce((highest, next) => Number(next) > Number(highest) ? next : highest);
      const sides = frontier.get(id)!;
      if (sides === 3) return id;
      if (!this.known.has(id)) {
        const revisions = await this.revisions(undefined, 100, id);
        for (const item of revisions) this.known.set(item.id, item);
      }
      frontier.delete(id);
      const item = this.known.get(id);
      if (!item) throw new Error(`Plastic changeset ${id} could not be resolved.`);
      const parents = item.parentIds.length || id === '0' ? item.parentIds : ['0'];
      for (const parent of parents) frontier.set(parent, (frontier.get(parent) ?? 0) | sides);
    }
    return undefined;
  }

  async branchAction(action: BranchAction, branch: string, id: string): Promise<void> {
    if (!branch.startsWith('/') || /[@\r\n]/.test(branch)) throw new Error('Use the full Plastic branch path, for example /main/task.');
    if (action === 'create') {
      await this.cm(['branch', 'create', `br:${branch}`, `--changeset=cs:${changeset(id)}`]);
      return;
    }
    const tips = await this.branchTips();
    if (!tips.some(tip => tip.id === id && tip.name === branch)) throw new Error('The Plastic branch tip changed. Refresh the history first.');
    await this.changeWorkspace(['merge', `br:${branch}`, '--merge', '--nointeractiveresolution']);
  }

  async switchTargets(item: Revision): Promise<SwitchTarget[]> {
    const tips = await this.branchTips();
    const target = (label: string, description: string, spec: string) => ({ label, description, run: () => this.changeWorkspace(['switch', spec, '--noinput']) });
    return [...tips.filter(tip => tip.id === item.id).map(tip => target(tip.name, 'Branch', 'br:' + tip.name)),
      target(item.displayId, 'This changeset', 'cs:' + changeset(item.id)),
      ...tips.filter(tip => tip.id !== item.id && tip.name === item.branch)
        .map(tip => target(tip.name, 'Branch · latest changeset cs:' + tip.id, 'br:' + tip.name))];
  }

  private async changeWorkspace(args: string[]) {
    await this.requireNoPendingChanges();
    await this.cm(args);
    void vscode.commands.executeCommand('plasticDiff.refresh');
  }

  private async pending(): Promise<{ base: string; items: PendingItem[] }> {
    const raw = await this.cm(['status', '--all', '--machinereadable', '--iscochanged', '--fieldseparator=\t']);
    const [header, ...lines] = raw.split(/\r?\n/);
    const base = /^\uFEFF?STATUS\t(\d+)\t/.exec(header)?.[1];
    if (!base) throw new Error('Plastic workspace base changeset could not be resolved.');
    const items = lines.filter(Boolean).map(line => {
      const row = line.split('\t');
      const codes = row[0].split('+');
      const moved = codes.includes('MV') || codes.includes('LM');
      const [originalPath, path, directory] = moved ? row.slice(2) : [row[1], row[1], row[2]];
      return { codes, path, originalPath, moved, directory: directory?.toLowerCase() === 'true' };
    });
    return { base, items };
  }

  private async requireNoPendingChanges() {
    const { items } = await this.pending();
    const tracked = items.filter(item => !item.codes.includes('PR'));
    if (!tracked.length) return;
    const names = tracked.slice(0, 10).map(item => item.path ? path.relative(this.root, item.path) : 'Unreadable status: ' + item.codes.join('+'));
    if (tracked.length > names.length) names.push('… and ' + (tracked.length - names.length) + ' more');
    throw new Error('Check in, shelve or undo these pending changes first:\n' + names.join('\n'));
  }
}
