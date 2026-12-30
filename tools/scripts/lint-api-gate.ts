import { argv, env } from 'node:process';
import { causeOf, panic } from '@better-effect/core';
import { API_RULES } from './lint-api-model.ts';
import { checkRepository, formatFinding } from './lint-api.ts';
import { baseOf, touchedGate } from '@better-effect/tools-changed-files/touched-gate';

export function main(args: readonly string[], root: string): number {
  const checked = checkRepository(root, API_RULES);
  if (checked.kind !== 'ok') return panic(causeOf(checked));
  return touchedGate({
    label: 'lint:api',
    findings: checked.value.findings,
    format: formatFinding,
    root,
    base: baseOf(args),
    environment: env,
  });
}

if (argv[1] === import.meta.filename) {
  process.exitCode = main(argv.slice(2), process.cwd());
}
