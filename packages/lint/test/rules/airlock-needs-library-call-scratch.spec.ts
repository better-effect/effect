import { cwd } from 'node:process';
import { airlockNeedsLibraryCallRule } from '../../src/rules/airlock-needs-library-call.ts';
import { runRuleCases } from '../harness.ts';

const FILE = 'src/airlocks/review.ts';
const KERNEL = "import * as k from '@better-effect/kernel'; ";
const CORE = "import * as c from '@better-effect/core'; ";

const WRAPS: readonly ((key: string) => string)[] = [
  (key) => `'${key}' as const`,
  (key) => `'${key}' satisfies string`,
  (key) => `'${key}'!`,
  (key) => `<'${key}'> '${key}'`,
];

const POSITIONS: readonly (readonly [string, (key: string) => string])[] = [
  ['parse', (key) => `JSON[${key}]('1');`],
  ['JSON', (key) => `globalThis[${key}].parse('1');`],
  ['fetch', (key) => `globalThis[${key}]('/');`],
  ['URL', (key) => `new globalThis[${key}]('https://example.com');`],
  ['crypto', (key) => `globalThis[${key}].subtle.digest('SHA-256', new Uint8Array());`],
  ['unwrap', (key) => `${KERNEL}k[${key}](k.ok(1));`],
  ['unwrap', (key) => `${CORE}const { [${key}]: open } = c; open(c.ok(1));`],
];

const VALID: readonly string[] = [
  ...POSITIONS.flatMap(([key, source]) => WRAPS.map((wrap) => source(wrap(key)))),
  "JSON?.['parse' as const]?.('1');",
  "(globalThis.JSON['parse'!]!)('1');",
  "JSON[`parse` as const]('1');",
  `${KERNEL}(k?.['unwrap' as const])!(k.ok(1));`,
  `${CORE}const open = c?.['unwrap' satisfies string]; const again = open; again(c.ok(1));`,
  `${KERNEL}const alias = k; alias['unwrap'!](k.ok(1));`,
  `${CORE}const { [\`unwrap\`]: open } = c; open(c.ok(1));`,
  `${CORE}const { unwrap: open = 1 } = c; const again = open; again(c.ok(1));`,
  "JSON['parse']('1');",
  "JSON[`parse`]('1');",
  "self['fetch' as const]('/');",
];

const INVALID: readonly string[] = [
  "JSON['stringify' as const](1);",
  "globalThis['fetch' as const];",
  "new globalThis['fetch' as const]();",
  "JSON['parse' as const].toString();",
  "const key = 'parse'; JSON[key as 'parse']('1');",
  "const globalThis = { fetch: () => 1 }; globalThis['fetch' as const]();",
  `${KERNEL}k['ok' as const](1);`,
  `${KERNEL}k['unwrap' as const];`,
  `${CORE}const { ['ok' as const]: open } = c; open(1);`,
  `${CORE}const { ['unwrap' as const]: open } = c; open;`,
  `${CORE}let { ['unwrap' as const]: open } = c; open(c.ok(1));`,
  "import * as r from '../r.ts'; const { ['unwrap' as const]: open } = r; open(1);",
  `${CORE}const { ['unwrap' as const]: open } = c; export const a = (open: () => number) => open();`,
];

runRuleCases(
  'airlock-needs-library-call',
  airlockNeedsLibraryCallRule,
  {
    valid: VALID.map((code) => ({ name: `passes: ${code}`, filename: FILE, code })),
    invalid: INVALID.map((code) => ({
      name: `reported: ${code}`,
      filename: FILE,
      code,
      errors: [{ messageId: 'noLibraryCall', data: { borders: 'src/airlocks' } }],
    })),
  },
  { hosts: ['eslint', 'oxlint'], cwd: cwd() },
);
