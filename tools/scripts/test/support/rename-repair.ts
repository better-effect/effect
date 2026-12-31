import { SHORT_SHA_LENGTH, commit, git, identify, tempDir } from './pr-frozen.ts';
import type { Files } from './pr-frozen.ts';

export interface RenameRepo {
  readonly cwd: string;
  readonly baseSha: string;
}

export const RENAME_KEY = 'Rename-only';

export function renameRepo(files: Files): RenameRepo {
  const cwd = tempDir('rename-repair-');
  git(cwd, ['init', '-q', '-b', 'main']);
  identify(cwd);
  const baseSha = commit(cwd, 'base', files);
  git(cwd, ['checkout', '-q', '-b', 'issue-1']);
  return { cwd, baseSha };
}

export function trailerMessage(subject: string, trailers: readonly string[]): string {
  const lines = trailers.map((value) => `${RENAME_KEY}: ${value}`);
  return trailers.length === 0 ? subject : `${subject}\n\n${lines.join('\n')}\n`;
}

export function renameCommit(repo: RenameRepo, files: Files, trailers: readonly string[]): string {
  return commit(repo.cwd, trailerMessage('rename', trailers), files);
}

export function shortOf(sha: string): string {
  return sha.slice(0, SHORT_SHA_LENGTH);
}
