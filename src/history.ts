import type { Uri } from 'vscode';

export const pageSize = 50;
export const contextSize = pageSize / 2;

export interface Revision {
  id: string;
  displayId: string;
  parentIds: string[];
  branch: string;
  message: string;
  subject: string;
  author: string;
  timestamp: number;
  badges?: string[];
  merged?: boolean;
  targets?: string[];
}

interface Stats {
  added?: number;
  deleted?: number;
}

export interface Change extends Stats {
  uri: Uri;
  originalUri?: Uri;
  modifiedUri?: Uri;
  status?: string;
}

export interface FileRow extends Stats {
  path: string;
  oldPath?: string;
  status: string;
}

export type BranchAction = 'create' | 'merge';

export interface SwitchTarget {
  label: string;
  description: string;
  run(): Promise<unknown>;
}

export interface History {
  id: string;
  root: string;
  batchSize(file?: string, before?: string, target?: string): number;
  currentHistoryItemRef?: { revision?: string; name?: string };
  readPage(offset: number, limit: number, file?: string, before?: string): Promise<Revision[]>;
  provideHistoryItemChanges(id: string, parent?: string): Promise<Change[]>;
  commonAncestor(a: string, b: string): Promise<string | undefined>;
  switchTargets(item: Revision): Promise<SwitchTarget[]>;
  branchAction(action: BranchAction, branch: string, id: string): Promise<void>;
}

export type Update =
  | { type: 'graph'; items: Revision[]; current?: string; branch?: string; more: boolean; append: boolean; file?: string; target?: string; scan: boolean }
  | { type: 'files'; key: number; files: FileRow[]; base?: string }
  | { type: 'error'; message: string; key?: number; scan?: boolean };

export type Request =
  | { type: 'refresh' | 'older' | 'all' | 'scan'; target?: string; path?: string }
  | { type: 'select'; id: string; base?: string; key: number; fork: boolean }
  | { type: 'open' | 'history'; key: number; index?: number }
  | { type: 'switch'; id: string }
  | { type: 'branch'; id: string; action: BranchAction };

export type PanelRequest = Request & { displayCount: number };
