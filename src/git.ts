import * as vscode from 'vscode';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { History, Revision, Change } from './history';

interface Commit {
  hash: string;
  parents: string[];
  message: string;
  authorName?: string;
  commitDate?: Date;
}

interface Ref {
  name?: string;
  commit?: string;
  type: number;
}

interface Repository {
  rootUri: vscode.Uri;
  state: { HEAD?: Ref };
  getRefs(query: object): Promise<Ref[]>;
  log(options: { maxEntries: number; refNames: string[] }): Promise<Commit[]>;
}

interface Git {
  repositories: Repository[];
  git: { path: string };
  toGitUri(uri: vscode.Uri, ref: string): vscode.Uri;
}

export interface GitExtension {
  enabled: boolean;
  getAPI(version: 1): Git;
}

export class GitHistory implements History {
  readonly id = 'git';
  constructor(private readonly git: Git, private readonly repo: Repository) {}

  get root() { return this.repo.rootUri.fsPath; }
  get currentHistoryItemRef() { return { revision: this.repo.state.HEAD?.commit }; }

  async read(limit: number): Promise<Revision[]> {
    const refs = await this.repo.getRefs({});
    const head = this.repo.state.HEAD;
    const names = new Map<string, string>();
    for (const ref of refs) {
      if (ref.name && ref.commit && ref.type !== 2 && (!names.has(ref.commit) || ref.type === 0)) {
        names.set(ref.commit, ref.name);
      }
    }
    if (head?.commit) names.set(head.commit, head.name ?? 'HEAD');
    if (!names.size) return [];
    const commits = await this.repo.log({ maxEntries: limit, refNames: [...names.keys()] });
    return commits.map(commit => {
      const { hash, parents, message } = commit;
      const branch = names.get(hash) ?? hash.slice(0, 8);
      if (parents.length && !names.has(parents[0])) names.set(parents[0], branch);
      return {
        id: hash, displayId: hash.slice(0, 8), parentIds: parents, branch, message,
        subject: message.split('\n', 1)[0], author: commit.authorName ?? '',
        timestamp: commit.commitDate?.getTime() ?? 0,
      };
    });
  }

  async provideHistoryItemChanges(id: string, parent?: string): Promise<Change[]> {
    const args = ['diff-tree', '--root', '--no-commit-id', '-r', '--no-renames', '--name-status', '-z'];
    if (parent) args.push(parent);
    const { stdout } = await promisify(execFile)(this.git.git.path, [...args, id, '--'], {
      cwd: this.root, maxBuffer: 32 * 1024 * 1024, windowsHide: true,
    });
    const fields = stdout.split('\0');
    const changes: Change[] = [];
    for (let i = 0; i + 1 < fields.length; i += 2) {
      const uri = vscode.Uri.joinPath(this.repo.rootUri, fields[i + 1]);
      const status = fields[i];
      changes.push({
        uri,
        originalUri: parent && status !== 'A' ? this.git.toGitUri(uri, parent) : undefined,
        modifiedUri: status !== 'D' ? this.git.toGitUri(uri, id) : undefined,
      });
    }
    return changes;
  }
}
