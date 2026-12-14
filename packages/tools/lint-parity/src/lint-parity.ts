import { existsSync } from 'node:fs';
import path from 'node:path';
import { err, notImplemented, ok } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { LintParityError } from './errors.ts';
import { HOSTS } from './model.ts';
import type {
  AllowList,
  FileTree,
  FixtureName,
  HostName,
  ParityDifference,
  ParityFinding,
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

export const prepareHostProject: (
  host: HostName,
  fixture: FixtureName,
  destDir: string,
  fixtureRoot: string,
) => Op<Result<string, LintParityError>> = notImplemented;

function findingKey(finding: ParityFinding): string {
  const line = String(finding.line).padStart(6, '0');
  const col = String(finding.col).padStart(6, '0');
  return `${finding.file}\u0000${line}:${col}\u0000${finding.rule}`;
}

export const runHost: (
  host: HostName,
  cwd: string,
  mode: RunMode,
) => Op<Result<readonly ParityFinding[], LintParityError>> = notImplemented;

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

export const readTree: (dir: string) => Op<Result<FileTree, LintParityError>> = notImplemented;
