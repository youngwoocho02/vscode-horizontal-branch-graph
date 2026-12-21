import type { Uri } from 'vscode';

export interface Revision {
  id: string;
  displayId: string;
  parentIds: string[];
  branch: string;
  message: string;
  subject: string;
  author: string;
  timestamp: number;
}

export interface Change {
  uri: Uri;
  originalUri?: Uri;
  modifiedUri?: Uri;
}

export interface History {
  id: string;
  root: string;
  currentHistoryItemRef?: { revision?: string };
  read(limit: number): Promise<Revision[]>;
  provideHistoryItemChanges(id: string, parent?: string): Promise<Change[]>;
}

export type Update =
  | { type: 'graph'; items: Revision[]; current?: string; more: boolean }
  | { type: 'files'; id: string; files: string[] }
  | { type: 'error'; message: string };
