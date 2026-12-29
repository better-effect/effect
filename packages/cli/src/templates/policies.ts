import type { AirlockPlacement } from '../init/placement.ts';
import type { Template } from '../generate.ts';
import { importLines } from './imports.ts';

type PoliciesImport = NonNullable<Parameters<Template['text']>[0]['policiesImport']>;

const CONSTANTS: readonly string[] = Object.freeze([
  'AIRLOCK_RETRY_BASE',
  'AIRLOCK_RETRY_FACTOR',
  'AIRLOCK_RETRY_MAX_DELAY',
  'AIRLOCK_RETRY_TIMES',
]);

export const policiesImportOf = (placement: AirlockPlacement): PoliciesImport =>
  placement.kind === 'library' ? './policies' : '../src/policies';

export const policiesTemplate: Template = Object.freeze<Template>({
  path: 'airlocks/policies.ts',
  text: ({ importStyle }) =>
    [
      ...importLines(importStyle, [{ from: 'core', values: CONSTANTS, types: ['Policy'] }]),
      '',
      'function backoff(base: number, maximum: number): Policy {',
      '  return ({ attempt, random }) =>',
      '    random() * Math.min(maximum, base * AIRLOCK_RETRY_FACTOR ** (attempt - 1));',
      '}',
      '',
      ...['network', 'database'].flatMap((name) => [
        `export const ${name} = {`,
        '  times: AIRLOCK_RETRY_TIMES,',
        '  policy: backoff(AIRLOCK_RETRY_BASE, AIRLOCK_RETRY_MAX_DELAY),',
        '};',
        '',
      ]),
    ].join('\n'),
});
