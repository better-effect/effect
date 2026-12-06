import { spawnSync } from 'node:child_process';

export const CHILD_TIMEOUT_MS = 30000;

export interface NodeChild {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface NodeChildOptions {
  readonly env?: Readonly<Record<string, string>>;
  readonly timeoutMs?: number;
}

export function runNode(args: readonly string[], options: NodeChildOptions = {}): NodeChild {
  const child = spawnSync(process.execPath, [...args], {
    encoding: 'utf8',
    timeout: options.timeoutMs ?? CHILD_TIMEOUT_MS,
    env: { ...process.env, ...options.env },
  });
  return { status: child.status, stdout: child.stdout, stderr: child.stderr };
}
