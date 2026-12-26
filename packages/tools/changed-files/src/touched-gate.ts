import { DEFAULT_BASE, changedPaths } from './changed-files.ts';
import { EXIT_CLEAN, EXIT_FINDINGS, EXIT_SETUP } from './exit-codes.ts';
import type { Environment } from './pr-identity.ts';

export const BASE_FLAG = '--base';

export interface Placed {
  readonly file: string;
}

export interface Split<Finding extends Placed> {
  readonly warnings: readonly Finding[];
  readonly failures: readonly Finding[];
}

export function baseOf(args: readonly string[]): string {
  const at = args.indexOf(BASE_FLAG);
  return at === -1 ? DEFAULT_BASE : (args[at + 1] ?? DEFAULT_BASE);
}

export function splitByTouched<Finding extends Placed>(
  findings: readonly Finding[],
  touched: ReadonlySet<string>,
): Split<Finding> {
  return {
    warnings: findings.filter(({ file }) => !touched.has(file)),
    failures: findings.filter(({ file }) => touched.has(file)),
  };
}

export interface GateInput<Finding extends Placed> {
  readonly label: string;
  readonly findings: readonly Finding[];
  readonly format: (finding: Finding) => string;
  readonly root: string;
  readonly base: string;
  readonly environment: Environment;
}

export function touchedGate<Finding extends Placed>(input: GateInput<Finding>): number {
  const { label, findings, format, root, base, environment } = input;
  const paths = changedPaths(root, base, environment);
  if (!paths.ok) {
    console.error(`${label}: ${paths.reason}`);
    return EXIT_SETUP;
  }
  const { warnings, failures } = splitByTouched(findings, new Set(paths.files));
  for (const finding of warnings) console.warn(`warning: ${format(finding)}`);
  for (const finding of failures) console.error(format(finding));
  console.log(
    `${label}: ${String(warnings.length)} warnings in untouched files, ${String(failures.length)} findings in touched files`,
  );
  return failures.length > 0 ? EXIT_FINDINGS : EXIT_CLEAN;
}
