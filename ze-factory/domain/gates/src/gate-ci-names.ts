export type CiGateName = 'api-report' | 'red-repository';

export const API_REPORT_COMMAND: readonly string[] = Object.freeze([
  'pnpm',
  'nx',
  'affected',
  '-t',
  'api-report',
  '--base=origin/main',
  '--output-style=static',
]);
export const RED_REPOSITORY_COMMAND: readonly string[] = Object.freeze([
  'pnpm',
  'nx',
  'run-many',
  '-t',
  'format-check,changed-lint',
  '-p',
  'tools',
  '--output-style=static',
]);
export const CI_GATE_COMMANDS: Readonly<Record<CiGateName, readonly string[]>> = Object.freeze({
  'api-report': API_REPORT_COMMAND,
  'red-repository': RED_REPOSITORY_COMMAND,
});

export function withCiGates<Name extends string>(
  state: 'red' | 'green',
  names: readonly Name[],
): readonly (Name | CiGateName)[] {
  if (state === 'red') return [...names, 'red-repository'];
  const last = names.at(-1);
  return last === 'preflight'
    ? [...names.slice(0, -1), 'api-report', last]
    : [...names, 'api-report'];
}
