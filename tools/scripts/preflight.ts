import { settleSync } from '@better-effect/kernel';
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process, { argv, cwd, env } from 'node:process';
import {
  cacheDirOf,
  exitCodeOf,
  LOG_SUBPATH,
  logFileOf,
  preflightEnv,
  preflightGroups,
  resultLine,
  secondsOf,
  tailOf,
} from './preflight-model.ts';
import type { GroupResult, PreflightGroup } from './preflight-model.ts';

const FAILED_TO_START = 1;

function commonDirOf(root: string): string {
  const settled = settleSync(() =>
    execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      cwd: root,
      encoding: 'utf8',
    }),
  );
  return settled.kind === 'ok' ? settled.value : '';
}

async function runGroup(
  group: PreflightGroup,
  context: {
    readonly root: string;
    readonly logDir: string;
    readonly env: Record<string, string | undefined>;
  },
): Promise<GroupResult> {
  const started = Date.now();
  const log = openSync(logFileOf(context.logDir, group.name), 'w');
  const code = await new Promise<number>((resolve) => {
    const child = spawn(group.command, [...group.args], {
      cwd: context.root,
      env: { ...context.env, ...group.env },
      stdio: ['ignore', log, log],
    });
    child.on('error', () => {
      resolve(FAILED_TO_START);
    });
    child.on('close', (status) => {
      resolve(status ?? FAILED_TO_START);
    });
  });
  closeSync(log);
  return { name: group.name, code, seconds: secondsOf(started, Date.now()) };
}

export async function main(root: string): Promise<number> {
  const logDir = path.join(root, LOG_SUBPATH);
  mkdirSync(logDir, { recursive: true });
  const groupEnv = preflightEnv(env, { root, cacheDir: cacheDirOf(commonDirOf(root)) });
  const results = await Promise.all(
    preflightGroups().map(async (group) => runGroup(group, { root, logDir, env: groupEnv })),
  );
  for (const result of results) process.stdout.write(`${resultLine(result)}\n`);
  for (const result of results.filter((entry) => entry.code !== 0)) {
    const file = logFileOf(logDir, result.name);
    const tail = tailOf(readFileSync(file, 'utf8'));
    process.stdout.write(`\n--- ${result.name} (${file}) ---\n${tail}\n`);
  }
  return exitCodeOf(results);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(cwd());
}
