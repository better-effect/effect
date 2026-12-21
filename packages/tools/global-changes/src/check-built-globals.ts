import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { err, ok, op } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import type { Op, SyncResult } from '@better-effect/kernel';
import { pathExists } from './airlocks/global-changes-io.ts';
import { GlobalProbeError } from './errors.ts';
import { globalChanges, packageEntries } from './global-changes.ts';

export const NODE_OPTIONS_VARIABLE = 'NODE_OPTIONS';
export const EXIT_FINDINGS = 1;
export const EXIT_ERROR = 2;

const EXIT_CLEAN = 0;
const PACKAGES_FLAG = '--packages';
export const USAGE = `usage: check-built-globals.ts ${PACKAGES_FLAG} <folder of the packages>`;
const CLOSING = 'built-globals: importing a built entry must change no global (G8 PC-056)';

const shownPath = (cwd: string, url: string): string =>
  path.relative(cwd, fileURLToPath(url)).split(path.sep).join('/');

const missingEntries = (
  entries: readonly string[],
): Op<SyncResult<readonly string[], GlobalProbeError>> =>
  op('missingEntries')(async () => {
    const missing: string[] = [];
    for (const url of entries) {
      const exists = pathExists(fileURLToPath(url));
      if (exists.kind !== 'ok') return Promise.resolve(exists);
      if (!exists.value) missing.push(url);
    }
    return Promise.resolve(ok(missing));
  });

const builtEntries = (
  cwd: string,
  packages: string,
): Op<SyncResult<readonly string[], GlobalProbeError>> =>
  op('builtEntries')(async (ctx) => {
    const entries = await ctx.use(packageEntries(path.resolve(cwd, packages), { published: true }));
    if (entries.kind !== 'ok') return entries;
    if (entries.value.length === 0) {
      return err(new GlobalProbeError(`no published entry under ${packages}`));
    }
    const missing = await ctx.use(missingEntries(entries.value));
    if (missing.kind !== 'ok') return missing;
    if (missing.value.length > 0) {
      const lines = missing.value.map(
        (url) => `${shownPath(cwd, url)} not found; run the build first`,
      );
      return err(new GlobalProbeError(lines.join('\n')));
    }
    return entries;
  });

const builtEnvironment = (): Readonly<Record<string, string | undefined>> =>
  Object.fromEntries(
    Object.entries(process.env).filter(([name]) => name !== NODE_OPTIONS_VARIABLE),
  );

const findingsOf = (
  cwd: string,
  url: string,
): Op<SyncResult<readonly string[], GlobalProbeError>> =>
  op('findingsOf')(async (ctx) => {
    const changes = await ctx.use(globalChanges(url, { conditions: [], env: builtEnvironment() }));
    if (changes.kind !== 'ok') return changes;
    return ok(changes.value.map((change) => `${shownPath(cwd, url)}: ${change}`));
  });

const allFindings = (
  cwd: string,
  entries: readonly string[],
): Op<SyncResult<readonly string[], GlobalProbeError>> =>
  op('allFindings')(async (ctx) => {
    const findings: string[] = [];
    for (const url of entries) {
      const found = await ctx.use(findingsOf(cwd, url));
      if (found.kind !== 'ok') return found;
      findings.push(...found.value);
    }
    return ok(findings);
  });

function report(count: number, findings: readonly string[]): number {
  if (findings.length === 0) {
    console.log(`built-globals: entries checked: ${String(count)}, no global changed`);
    return EXIT_CLEAN;
  }
  console.error([...findings, CLOSING].join('\n'));
  return EXIT_FINDINGS;
}

const runGate = (cwd: string, packages: string): Op<SyncResult<number, GlobalProbeError>> =>
  op('runGate')(async (ctx) => {
    const entries = await ctx.use(builtEntries(cwd, packages));
    if (entries.kind !== 'ok') return entries;
    const findings = await ctx.use(allFindings(cwd, entries.value));
    if (findings.kind !== 'ok') return findings;
    return ok(report(entries.value.length, findings.value));
  });

export const main: (args: readonly string[], cwd: string) => Op<number> = (args, cwd) =>
  op('main')(async (ctx) => {
    const [flag, packages, ...rest] = args;
    if (flag !== PACKAGES_FLAG || packages === undefined || packages === '' || rest.length > 0) {
      console.error(USAGE);
      return EXIT_ERROR;
    }
    const settled = await ctx.use(runGate(cwd, packages));
    if (settled.kind === 'ok') return settled.value;
    console.error(
      settled.kind === 'failure' ? settled.error.message : errorMessage(settled.defect),
    );
    return EXIT_ERROR;
  });
