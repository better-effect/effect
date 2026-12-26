import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const roots: string[] = [];

export function removeFolders(): void {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
}

export function git(cwd: string, args: readonly string[]): string {
  const who = ['-c', 'user.name=plan', '-c', 'user.email=plan@example.invalid'];
  return execFileSync(
    'git',
    [...who, '-c', 'commit.gpgsign=false', '-c', 'maintenance.auto=false', ...args],
    {
      cwd,
      encoding: 'utf8',
      stdio: 'pipe',
    },
  ).trim();
}

export function folder(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'plan-base-drift-'));
  roots.push(root);
  git(root, ['init', '-q', '-b', 'main']);
  return root;
}

export function write(root: string, file: string, content: string): string {
  const target = path.join(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
  return target;
}

export function commit(root: string, files: Readonly<Record<string, string | null>>): string {
  for (const [file, content] of Object.entries(files)) {
    if (content === null) rmSync(path.join(root, file));
    else write(root, file, content);
  }
  git(root, ['add', '-A']);
  git(root, ['commit', '-q', '--allow-empty', '-m', 'feat: change (#7)']);
  git(root, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  return git(root, ['rev-parse', 'HEAD']);
}

export function text(lines: readonly string[]): string {
  return `${lines.join('\n')}\n`;
}
