export type FileEntry = { name: string; type: 'file' | 'directory' };
export type Edit = { oldText: string; newText: string };
export type SearchMatch = { path: string; kind: 'name' | 'content'; line?: number };

export interface FileSystemService {
  read(path: string): Promise<string>;
  write(path: string, content: string): Promise<void>;
  append(path: string, content: string): Promise<void>;
  edit(path: string, edits: Edit[], dryRun?: boolean): Promise<{ applied: boolean; content: string }>;
  list(path: string): Promise<{ entries: FileEntry[]; truncated: boolean }>;
  search(path: string, query: string): Promise<{ matches: SearchMatch[]; truncated: boolean }>;
  mkdir(path: string): Promise<void>;
  info(path: string): Promise<{ type: FileEntry['type']; size: number; modifiedAt: string }>;
}

export type FileErrorStatus = 400 | 403 | 404 | 409 | 413 | 422;

export class FileError extends Error {
  readonly status: FileErrorStatus;
  constructor(status: FileErrorStatus, message: string) {
    super(message);
    this.status = status;
  }
}
