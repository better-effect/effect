import { existsSync } from 'node:fs';
import path from 'node:path';
import { err, ok, op } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import {
  copyDirectory,
  execHost,
  listEntries,
  makeDirectory,
  readTextFile,
  writeTextFile,
} from './airlocks/lint-parity-io.ts';
import { LintParityError } from './errors.ts';
import { CLI, hostConfig, oxlintRules, toPosix } from './hosts.ts';
import { HOSTS, MAX_FIX_PASSES } from './model.ts';
import type {
  AllowList,
  FileTree,
  FixtureName,
  HostName,
  ParityDifference,
  ParityFinding,
  ParityPlaces,
  ParityReport,
  RunMode,
} from './model.ts';

export function resolveHostBin(
  host: HostName,
  nodeModulesRoot: string,
): Result<string, LintParityError> {
  const bin = path.join(nodeModulesRoot, '.bin', host);
  if (existsSync(bin)) return ok(bin);
  return err(
    new LintParityError({
      message: `lint host "${host}" is not installed: ${bin} is missing (run pnpm install)`,
    }),
  );
}

export const prepareHostProject = (
  host: HostName,
  fixture: FixtureName,
  destDir: string,
  fixtureRoot: string,
  places: ParityPlaces,
): Op<Result<string, LintParityError>> =>
  op('prepareHostProject')(async (ctx) => {
    const bin = resolveHostBin(host, places.nodeModules);
    if (bin.kind !== 'ok') return bin;
    const created = await makeDirectory(destDir);
    if (created.kind !== 'ok') return created;
    const copied = await copyDirectory(
      path.join(fixtureRoot, fixture, 'src'),
      path.join(destDir, 'src'),
    );
    if (copied.kind !== 'ok') return copied;
    const rules = await ctx.use(oxlintRules(fixture, places.oxlintPresets));
    if (rules.kind !== 'ok') return rules;
    const config = await ctx.use(hostConfig(host, fixture, rules.value, places));
    if (config.kind !== 'ok') return config;
    const written = await writeTextFile(path.join(destDir, config.value[0]), config.value[1]);
    if (written.kind !== 'ok') return written;
    return ok(destDir);
  });

function findingKey(finding: ParityFinding): string {
  const line = String(finding.line).padStart(6, '0');
  const col = String(finding.col).padStart(6, '0');
  return `${finding.file}\u0000${line}:${col}\u0000${finding.rule}`;
}

function sortFindings(findings: readonly ParityFinding[]): readonly ParityFinding[] {
  const seen = new Map<string, ParityFinding>();
  for (const finding of findings) seen.set(findingKey(finding), finding);
  return [...seen.entries()]
    .toSorted(([left], [right]) => left.localeCompare(right))
    .map(([, finding]) => finding);
}

const treeText = (cwd: string): Op<Result<string, LintParityError>> =>
  op('treeText')(async (ctx) => {
    const tree = await ctx.use(readTree(path.join(cwd, 'src')));
    if (tree.kind !== 'ok') return tree;
    return ok(JSON.stringify(tree.value));
  });

export const runHost = (
  host: HostName,
  cwd: string,
  mode: RunMode,
  nodeModules: string,
): Op<Result<readonly ParityFinding[], LintParityError>> =>
  op('runHost')(async (ctx) => {
    const bin = resolveHostBin(host, nodeModules);
    if (bin.kind !== 'ok') return bin;
    const cli = CLI[host];
    const once = async (): Promise<Result<readonly ParityFinding[], LintParityError>> => {
      const executed = await execHost(bin.value, mode === 'fix' ? cli.fix : cli.lint, cwd);
      if (executed.kind !== 'ok') return executed;
      const parsed = await ctx.use(cli.parse(executed.value.stdout, cwd));
      if (parsed.kind !== 'ok') return parsed;
      return ok(sortFindings(parsed.value));
    };
    let findings = await once();
    if (mode === 'lint' || findings.kind !== 'ok') return findings;
    for (let pass = 1; pass < MAX_FIX_PASSES; pass++) {
      const before = await ctx.use(treeText(cwd));
      if (before.kind !== 'ok') return before;
      findings = await once();
      if (findings.kind !== 'ok') return findings;
      const after = await ctx.use(treeText(cwd));
      if (after.kind !== 'ok') return after;
      if (after.value === before.value) break;
    }
    return findings;
  });

export function compareHosts(
  results: Readonly<Record<HostName, readonly ParityFinding[]>>,
): ParityReport {
  const seen = new Map<string, { finding: ParityFinding; hosts: Set<HostName> }>();
  for (const host of HOSTS) {
    for (const finding of results[host]) {
      const key = findingKey(finding);
      const known = seen.get(key);
      if (known === undefined) seen.set(key, { finding, hosts: new Set([host]) });
      else known.hosts.add(host);
    }
  }
  const differences: ParityDifference[] = [];
  for (const [, { finding, hosts }] of [...seen.entries()].toSorted(([left], [right]) =>
    left.localeCompare(right),
  )) {
    if (hosts.size === HOSTS.length) continue;
    differences.push({
      finding,
      presentIn: HOSTS.filter((host) => hosts.has(host)),
      missingIn: HOSTS.filter((host) => !hosts.has(host)),
    });
  }
  return { identical: differences.length === 0, differences };
}

export function applyAllowList(report: ParityReport, allow: AllowList): ParityReport {
  const differences = report.differences.filter(
    (difference) =>
      !(
        allow.typedOnly.rules.includes(difference.finding.rule) &&
        difference.missingIn.every((host) => allow.typedOnly.absentIn.includes(host))
      ),
  );
  return { identical: differences.length === 0, differences };
}

const walk = (
  root: string,
  dir: string,
  tree: Record<string, string>,
): Op<Result<void, LintParityError>> =>
  op('walk')(async (ctx) => {
    const listing = await listEntries(dir);
    if (listing.kind !== 'ok') return listing;
    for (const item of listing.value) {
      const child = path.join(dir, item.name);
      if (item.isDirectory) {
        const nested = await ctx.use(walk(root, child, tree));
        if (nested.kind !== 'ok') return nested;
      } else {
        const text = await readTextFile(child);
        if (text.kind !== 'ok') return text;
        tree[toPosix(path.relative(root, child))] = text.value;
      }
    }
    return ok(undefined);
  });

export const readTree = (dir: string): Op<Result<FileTree, LintParityError>> =>
  op('readTree')(async (ctx) => {
    const tree: Record<string, string> = {};
    const walked = await ctx.use(walk(dir, dir, tree));
    if (walked.kind !== 'ok') return walked;
    return ok(tree);
  });
