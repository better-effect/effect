import { cwd } from 'node:process';
import { airlockNeedsLibraryCallRule } from '../../src/rules/airlock-needs-library-call.ts';
import { runRuleCases } from '../harness.ts';

const FILE = 'src/airlocks/review.ts';
const KERNEL = "import * as k from '@better-effect/kernel'; ";
const CORE = "import * as c from '@better-effect/core'; ";

const VALID: readonly string[] = [
  "export const a = JSON.parse('1');",
  "export const a = JSON['parse']('1');",
  "export const a = JSON?.parse?.('1');",
  "export const a = JSON.parse('1').toString();",
  'export const a = (structuredClone<number>)(1);',
  'export const a = (globalThis.structuredClone<number>)!(1);',
  'export const a = structuredClone<number>(1);',
  "export const a = crypto.subtle.digest('SHA-1', new Uint8Array());",
  "export const a = new RegExp('a');",
  "export const a = new URL('https://a.b');",
  "export const a = async () => import('node:fs'!);",
  "export const a = async () => import(<string>'node:fs');",
  'export const a = async () => import(`node:fs`);',
  "export const a = async () => import('node:fs' as const);",
  "export const a = async () => import('node:fs' satisfies string);",
  `${KERNEL}export const a = (k?.unwrap)(k.ok(1));`,
  `${KERNEL}export const a = (k?.['unwrap'])!(k.ok(1));`,
  `${KERNEL}export const a = k?.unwrap(k.ok(1));`,
  `${CORE}export const a = (c?.unwrap)?.(c.ok(1));`,
  `${CORE}const open = c?.unwrap; export const a = open(c.ok(1));`,
  `${CORE}const first = c?.unwrap; const open = first!; export const a = open(c.ok(1));`,
  `${CORE}const open = c.unwrap; export const a = open(c.ok(1));`,
  `${CORE}const { unwrap: open } = c; export const a = open(c.ok(1));`,
];

const INVALID: readonly string[] = [
  'export const a = JSON.parse.toString();',
  'export const a = JSON.parse.bind(JSON);',
  'export const a = JSON.parse.name.toLowerCase();',
  'export const a = JSON.parse.prototype?.toString();',
  "export const a = globalThis.JSON['parse']?.['bind'](null);",
  'export const a = (JSON?.parse)!.toString();',
  "export const a = new JSON.parse('1');",
  "export const a = new (globalThis.JSON['parse'])('1');",
  'export const a = fetch.bind(null);',
  'export const a = structuredClone.toString();',
  'export const a = new fetch();',
  "export const a = URL.canParse('a');",
  "export const a = RegExp('a');",
  "const name = 'node:fs'; export const a = async () => import(name!);",
  "export const a = async () => import('./b.ts'!);",
  'export const a = async () => import(`./b.ts`);',
  `${KERNEL}export const a = k?.unwrap;`,
  `${KERNEL}export const a = k.unwrap.toString();`,
  `${KERNEL}export const a = (k: { unwrap: () => number }) => (k?.unwrap)();`,
  "import * as k from '../k.ts'; export const a = (k?.unwrap)(1);",
  'const a = b; const b = a; export const c = a();',
];

runRuleCases(
  'airlock-needs-library-call',
  airlockNeedsLibraryCallRule,
  {
    valid: VALID.map((code) => ({ name: `probe valid: ${code}`, filename: FILE, code })),
    invalid: INVALID.map((code) => ({
      name: `probe invalid: ${code}`,
      filename: FILE,
      code,
      errors: [{ messageId: 'noLibraryCall', data: { borders: 'src/airlocks' } }],
    })),
  },
  { hosts: ['eslint', 'oxlint'], cwd: cwd() },
);
