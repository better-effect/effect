import { NamedError, op, runMain, settleSync } from '@better-effect/kernel';
import { takeOption } from '@better-effect/tools-io/options';
import { scopedArgs } from './affected-scope.ts';
import { gitScopeSource } from './scope-git.ts';
import { preflightSettingsOf } from './settings.ts';
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs';
import path from 'node:path';
import process, { argv, cwd, env } from 'node:process';
import {
  argsOf,
  cacheDirOf,
  exitCodeOf,
  logFileOf,
  preflightEnv,
  resultLine,
  runUntilFailure,
  secondsOf,
  skippedNote,
  tailOf,
} from './preflight-model.ts';
import type { GroupResult, PreflightGroup, PreflightSettings } from './preflight-model.ts';

const FAILED_TO_START = 1;
const CONFIG_OPTION = '--config';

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
  const scoped = scopedArgs(
    { ...group, args: argsOf(group, context.env) },
    gitScopeSource(context.root),
  );
  if (scoped.note !== undefined) writeSync(log, `preflight: ${scoped.note}\n`);
  const code = await new Promise<number>((resolve) => {
    const child = spawn(group.command, [...scoped.args], {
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

export async function main(root: string, settings: PreflightSettings): Promise<number> {
  const logDir = path.join(root, settings.logDir);
  mkdirSync(logDir, { recursive: true });
  const groupEnv = preflightEnv(env, { root, cacheDir: cacheDirOf(commonDirOf(root), settings) });
  const results = await runUntilFailure(settings.groups, async (group) =>
    runGroup(group, { root, logDir, env: groupEnv }),
  );
  for (const result of results) process.stdout.write(`${resultLine(result)}\n`);
  const note = skippedNote(results);
  if (note !== undefined) process.stdout.write(`${note}\n`);
  for (const result of results.filter((entry) => entry.code !== 0)) {
    const file = logFileOf(logDir, result.name);
    const tail = tailOf(readFileSync(file, 'utf8'));
    process.stdout.write(`\n--- ${result.name} (${file}) ---\n${tail}\n`);
  }
  return exitCodeOf(results);
}

class PreflightExit extends NamedError('PreflightExit')<{ readonly code: number }> {}

if (argv[1] === import.meta.filename) {
  runMain(
    op<{ errors: PreflightExit }>('preflight-entry')(async (ctx) => {
      const taken = takeOption(argv.slice(2), CONFIG_OPTION);
      const settings =
        taken.value === undefined
          ? undefined
          : preflightSettingsOf(path.resolve(cwd(), taken.value));
      if (settings === undefined) {
        console.error(`preflight: usage: node main.ts ${CONFIG_OPTION} <file>`);
        return ctx.fail(new PreflightExit({ code: 2 }));
      }
      const code = await main(cwd(), settings);
      return code === 0 ? code : ctx.fail(new PreflightExit({ code }));
    }),
    { exitCode: (failure) => failure.code, report: false, signals: [] },
  );
}
