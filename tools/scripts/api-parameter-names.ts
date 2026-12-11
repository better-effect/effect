import { spawnSync } from 'node:child_process';
import process from 'node:process';
import type { Result } from '@better-effect/core';
import type {
  ApiFinding,
  ApiRule,
  PublicParameter,
  PublicSignature,
} from '@better-effect/tools-lint-api';

export const PARAMETER_NAMES_RULE = 'parameter-names';

export const SOURCE_CONDITION = '--conditions=@better-effect/source';

export const EXIT_REPORTED = 0;

export const EXIT_UNREADABLE = 1;

export const ROLE_ADVICE =
  'name it for its role, such as classify or onAbort, not a generic name (Q12)';

export const DISCOURAGED_PARAMETER_ADVICE: Readonly<Record<string, string>> = Object.freeze({
  ctx: 'use "context" (PC-104)',
  f: ROLE_ADVICE,
  fn: ROLE_ADVICE,
  cb: ROLE_ADVICE,
  callback: ROLE_ADVICE,
  e: ROLE_ADVICE,
  n: ROLE_ADVICE,
  opts: 'use "options" (PC-104)',
  cfg: 'use "config" (PC-104)',
});

export const parameterNameMessage = (parameter: string, advice: string): string =>
  `parameter "${parameter}" is a discouraged name: ${advice}`;

function adviceFor(parameter: PublicParameter): string | undefined {
  return Object.hasOwn(DISCOURAGED_PARAMETER_ADVICE, parameter.name)
    ? DISCOURAGED_PARAMETER_ADVICE[parameter.name]
    : undefined;
}

function findingsOf(signature: PublicSignature): readonly ApiFinding[] {
  const { packageName, subpath, exportName, file, line, name } = signature;
  return signature.parameters.flatMap((parameter) => {
    const advice = adviceFor(parameter);
    if (advice === undefined) return [];
    return [
      {
        rule: PARAMETER_NAMES_RULE,
        packageName,
        subpath,
        exportName,
        file,
        line,
        name,
        message: parameterNameMessage(parameter.name, advice),
      },
    ];
  });
}

export const parameterNames: ApiRule = {
  id: PARAMETER_NAMES_RULE,
  check: (api) => api.signatures.flatMap(findingsOf),
};

export async function parameterNameReport(root: string): Promise<Result<readonly string[], never>> {
  const { op, run } = await import('@better-effect/core');
  const { checkRepository, formatFinding } = await import('@better-effect/tools-lint-api');
  return run(
    op('api-parameter-names')(async () => {
      const { findings } = checkRepository(root, [parameterNames]);
      return await Promise.resolve([...new Set(findings.map(formatFinding))]);
    }),
  );
}

export function hasSourceCondition(
  execArgv: readonly string[],
  nodeOptions: string | undefined,
): boolean {
  return [...execArgv, ...(nodeOptions ?? '').split(/\s+/)].includes(SOURCE_CONDITION);
}

function relaunchWithSourceCondition(): number {
  const child = spawnSync(
    process.execPath,
    [SOURCE_CONDITION, ...process.execArgv, import.meta.filename, ...process.argv.slice(2)],
    { stdio: 'inherit' },
  );
  return child.status ?? EXIT_UNREADABLE;
}

function describe(outcome: Result<readonly string[], never>): string {
  switch (outcome.kind) {
    case 'ok':
      return '';
    case 'failure':
      return outcome.error;
    case 'defect':
      return outcome.defect instanceof Error ? outcome.defect.message : String(outcome.defect);
    case 'aborted':
      return String(outcome.reason);
    default:
      return outcome satisfies never;
  }
}

export async function main(root: string): Promise<number> {
  const outcome = await parameterNameReport(root);
  if (outcome.kind !== 'ok') {
    process.stderr.write(`${describe(outcome)}\n`);
    return EXIT_UNREADABLE;
  }
  if (outcome.value.length > 0) process.stdout.write(`${outcome.value.join('\n')}\n`);
  return EXIT_REPORTED;
}

if (process.argv[1] === import.meta.filename) {
  process.exitCode = hasSourceCondition(process.execArgv, process.env['NODE_OPTIONS'])
    ? await main(process.cwd())
    : relaunchWithSourceCondition();
}
