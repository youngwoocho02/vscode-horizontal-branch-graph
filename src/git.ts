import * as vscode from 'vscode';
import * as path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { History, Revision, Change } from './history';

interface Repository {
  rootUri: vscode.Uri;
  state: { HEAD?: { name?: string; commit?: string } };
  createBranch(name: string, checkout: boolean, ref?: string): Promise<void>;
  checkout(ref: string): Promise<void>;
  merge(ref: string): Promise<void>;
}

interface Git {
  state: string;
  onDidChangeState: vscode.Event<string>;
  repositories: Repository[];
  git: { path: string };
  toGitUri(uri: vscode.Uri, ref: string): vscode.Uri;
}

export interface GitExtension {
  enabled: boolean;
  getAPI(version: 1): Git;
}

interface Lane {
  branch: string;
  merged: boolean;
  localBranch: boolean;
}

interface Snapshot {
  head?: { name?: string; commit?: string };
  tips: string[];
  lanes: Map<string, Lane>;
  badges: Map<string, string[]>;
  file?: string;
}

const run = promisify(execFile);
const commitId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

export class GitHistory implements History {
  readonly id = 'git';
  private snapshot?: Snapshot;

  constructor(private readonly git: Git, private readonly repo: Repository) {}

  get root() { return this.repo.rootUri.fsPath; }
  get currentHistoryItemRef() { return { revision: this.snapshot?.head?.commit, name: this.snapshot?.head?.name }; }

  private async command(args: string[]): Promise<string> {
    const { stdout } = await run(this.git.git.path, ['--literal-pathspecs', ...args], {
      cwd: this.root, maxBuffer: 32 * 1024 * 1024, windowsHide: true,
    });
    return stdout;
  }

  private async capture(file?: string): Promise<Snapshot> {
    const head = this.repo.state.HEAD;
    const namespaces = ['refs/heads', 'refs/remotes', 'refs/tags'];
    const [refs, mergedRefs] = await Promise.all([
      this.command(['for-each-ref', '--format=%(refname)%09%(objectname)%09%(objecttype)%09%(*objectname)%09%(*objecttype)%09%(symref)', ...namespaces]),
      head?.commit ? this.command(['for-each-ref', `--merged=${head.commit}`, '--format=%(objectname)', 'refs/heads', 'refs/remotes']) : '',
    ]);
    const merged = new Set(mergedRefs.trim().split(/\r?\n/));
    const lanes = new Map<string, Lane>();
    const badges = new Map<string, string[]>();
    const tips = new Set<string>();
    for (const line of refs.split(/\r?\n/)) {
      const [ref, object, type, target, targetType, symref] = line.split('\t');
      if (!ref || symref) continue;
      const commit = type === 'commit' ? object : targetType === 'commit' ? target : undefined;
      if (!commit) continue;
      const local = ref.startsWith('refs/heads/');
      const remote = ref.startsWith('refs/remotes/');
      const name = ref.split('/').slice(2).join('/');
      const badge = `${local ? 'local' : remote ? 'remote' : 'tag'}: ${name}`;
      const labels = badges.get(commit) ?? [];
      labels.push(badge);
      badges.set(commit, labels);
      tips.add(commit);
      const current = lanes.get(commit);
      if ((local || remote) && (!current || (local && !current.localBranch))) {
        lanes.set(commit, { branch: local ? name : badge, localBranch: local, merged: (local || remote) && merged.has(commit) && commit !== head?.commit });
      }
    }
    if (head?.commit) {
      tips.add(head.commit);
      const labels = badges.get(head.commit) ?? [];
      badges.set(head.commit, ['HEAD', ...labels]);
      lanes.set(head.commit, { branch: head.name ?? 'HEAD', localBranch: !!head.name, merged: false });
    }
    return { tips: [...tips], lanes, badges, file, head };
  }

  async readPage(offset: number, limit: number, file?: string): Promise<Revision[]> {
    if (!offset || !this.snapshot || this.snapshot.file !== file) this.snapshot = await this.capture(file);
    const snapshot = this.snapshot;
    if (!snapshot.tips.length) return [];
    const relative = file ? path.relative(this.root, file) : undefined;
    if (relative && (path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`))) {
      throw new Error('File is outside the repository');
    }
    const args = ['log', '--topo-order', `--max-count=${relative ? offset + limit : limit}`, '--format=%H%x00%P%x00%an%x00%ct%x00%B', '-z'];
    if (relative) args.push('--follow', '--full-history');
    else args.push(`--skip=${offset}`);
    const paths = relative ? [relative.split(path.sep).join('/')] : [];
    const head = snapshot.head;
    const [output, currentHistory] = await Promise.all([
      this.command([...args, ...snapshot.tips, '--', ...paths]),
      relative && head?.commit ? this.command(['log', '--follow', '--format=%H', '--max-count=' + (offset + limit), head.commit, '--', ...paths]) : '',
    ]);
    const currentFile = new Set(currentHistory.trim().split('\n'));
    const fields = output.split('\0');
    const revisions: Revision[] = [];
    for (let i = relative ? offset * 5 : 0; i + 4 < fields.length; i += 5) {
      const [id, parentList, author, timestamp, body] = fields.slice(i, i + 5);
      const parentIds = parentList ? parentList.split(' ') : [];
      const message = body.trimEnd();
      const badges = snapshot.badges.get(id);
      const lane = currentFile.has(id) ? snapshot.lanes.get(head!.commit!)! : snapshot.lanes.get(id) ??
        { branch: badges?.find(label => label.startsWith('tag: ')) ?? `commit: ${id.slice(0, 8)}`, merged: false, localBranch: false };
      const parent = parentIds[0];
      const inherited = snapshot.lanes.get(parent);
      if (parent && (!inherited || (!snapshot.badges.has(parent) && lane.branch === head?.name))) {
        snapshot.lanes.set(parent, lane);
      }
      const targets = badges?.filter(label => label.startsWith('local: ')).map(label => label.slice(7)).filter(name => name !== head?.name);
      revisions.push({ id, displayId: id.slice(0, 8), parentIds, branch: lane.branch, merged: lane.merged, targets, badges, message,
        subject: message.split('\n', 1)[0], author, timestamp: Number(timestamp) * 1000 });
    }
    return revisions;
  }

  async provideHistoryItemChanges(id: string, parent?: string): Promise<Change[]> {
    const worktree = id === 'WORKTREE';
    if ((!worktree && !commitId.test(id)) || (parent && !commitId.test(parent))) throw new Error('Invalid commit ID');
    if (!parent) {
      parent = worktree ? this.repo.state.HEAD?.commit : (await this.command(['show', '-s', '--format=%P', id])).trim().split(' ')[0] || undefined;
    }
    const args = worktree ? ['diff', parent ?? '--cached'] : parent ? ['diff', parent, id] : ['diff-tree', '--root', '--no-commit-id', '-r', id];
    const [names, counts] = await Promise.all([
      this.command([...args, '--find-renames', '--name-status', '-z', '--']),
      this.command([...args, '--find-renames', '--numstat', '-z', '--']),
    ]);
    const stats = new Map<string, { added?: number; deleted?: number }>();
    const numFields = counts.split('\0');
    for (let i = 0; i < numFields.length - 1; i++) {
      const row = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(numFields[i]);
      if (!row) continue;
      const file = row[3] || numFields[i += 2];
      stats.set(file, { added: row[1] === '-' ? undefined : Number(row[1]), deleted: row[2] === '-' ? undefined : Number(row[2]) });
    }
    const fields = names.split('\0');
    const changes: Change[] = [];
    for (let i = 0; i < fields.length - 1;) {
      const status = fields[i++][0];
      const oldPath = fields[i++];
      const newPath = status === 'R' || status === 'C' ? fields[i++] : oldPath;
      const uri = vscode.Uri.joinPath(this.repo.rootUri, newPath);
      const original = vscode.Uri.joinPath(this.repo.rootUri, oldPath);
      changes.push({ uri, status, ...stats.get(newPath),
        originalUri: parent && status !== 'A' ? this.git.toGitUri(original, parent) : undefined,
        modifiedUri: status === 'D' ? undefined : worktree ? uri : this.git.toGitUri(uri, id),
      });
    }
    return changes;
  }

  async commonAncestor(a: string, b: string): Promise<string | undefined> {
    if (a === 'WORKTREE') a = this.repo.state.HEAD?.commit ?? '';
    if (b === 'WORKTREE') b = this.repo.state.HEAD?.commit ?? '';
    if (!commitId.test(a) || !commitId.test(b)) return undefined;
    try {
      return (await this.command(['merge-base', a, b])).trim();
    } catch (error) {
      if ((error as { code?: number }).code === 1) return undefined;
      throw error;
    }
  }

  async branchAction(action: 'create' | 'switch' | 'merge', branch: string, id: string): Promise<void> {
    if (!commitId.test(id) || branch.startsWith('-')) throw new Error('Invalid branch or commit');
    await this.command(['check-ref-format', `refs/heads/${branch}`]);
    if (action === 'create') {
      await this.repo.createBranch(branch, false, id);
      return;
    }
    const tip = (await this.command(['rev-parse', '--verify', `refs/heads/${branch}`])).trim();
    if (tip !== id) throw new Error('Branch tip changed. Refresh and select its latest commit.');
    if (action === 'switch') await this.repo.checkout(branch);
    if (action === 'merge') await this.repo.merge(`refs/heads/${branch}`);
  }
}
