import { spawnSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';

const SCRIPT = path.resolve(import.meta.dirname, '../api-parameter-names.ts');
const TIMEOUT_MS = 60_000;
const RULE = 'lint:api/parameter-names';
const ADVICE = Object.freeze({
  ctx: 'context',
  f: 'role',
  fn: 'role',
  cb: 'role',
  callback: 'role',
  e: 'role',
  n: 'role',
  opts: 'options',
  cfg: 'config',
});
const FIRST_NAMED = new RegExp(`\\b(${Object.keys(ADVICE).join('|')})\\b`);

function expectFinding(
  findings: readonly string[],
  location: string,
  signature: string,
  message: RegExp,
): void {
  const prefix = `${location}: ${RULE} ${signature}: `;
  expect(
    findings.filter((line) => line.startsWith(prefix) && message.test(line.slice(prefix.length))),
  ).toHaveLength(1);
}

describe('lint:api/parameter-names', () => {
  afterEach(removeFixtureRoots);

  it(
    '[APN-01] each discouraged parameter gets a location and rename advice',
    () => {
      const parameters = Object.keys(ADVICE).map((name) => `${name}: string`);
      const cwd = createFixtureRoot({
        demo: ['export function configure(', `  ${parameters.join(', ')}`, '): void {}'].join('\n'),
      });

      const result = spawnSync(process.execPath, [SCRIPT], { cwd, encoding: 'utf8' });
      expect(result.status).toBe(0);
      expect(result.stderr).toBe('');
      const findings = result.stdout.trimEnd().split('\n');
      expect(findings).toHaveLength(parameters.length);

      const prefix = `packages/demo/src/index.ts:1: ${RULE} configure: `;
      const messages = findings
        .filter((line) => line.startsWith(prefix))
        .map((line) => line.slice(prefix.length));
      for (const [parameter, advice] of Object.entries(ADVICE)) {
        const own = messages.filter((message) => FIRST_NAMED.exec(message)?.[1] === parameter);
        expect(own).toHaveLength(1);
        expect(own[0]).toMatch(new RegExp(`\\b${advice}\\b`));
      }
    },
    TIMEOUT_MS,
  );

  it(
    '[APN-02] a re-export and public class members are reported where they are declared',
    () => {
      const cwd = createFixtureRoot({
        demo: {
          files: {
            'src/index.ts': "export { load as read, Reader } from './reader.ts';",
            'src/reader.ts': [
              'export function load(ctx: string): string { return ctx; }',
              'export class Reader {',
              '  constructor(opts: number) { Number(opts); }',
              '  write(cfg: string): string { return cfg; }',
              '}',
              'function helper(cb: () => void): void { cb(); }',
            ].join('\n'),
          },
        },
      });

      const result = spawnSync(process.execPath, [SCRIPT], { cwd, encoding: 'utf8' });
      expect(result.status).toBe(0);
      expect(result.stderr).toBe('');
      const findings = result.stdout.trimEnd().split('\n');
      expect(findings).toHaveLength(3);
      const expected = [
        { line: 1, signature: 'read', parameter: /\bctx\b/ },
        { line: 3, signature: 'Reader.constructor', parameter: /\bopts\b/ },
        { line: 4, signature: 'Reader.write', parameter: /\bcfg\b/ },
      ];
      for (const { line, signature, parameter } of expected) {
        expectFinding(
          findings,
          `packages/demo/src/reader.ts:${String(line)}`,
          signature,
          parameter,
        );
      }
    },
    TIMEOUT_MS,
  );

  it(
    '[APN-03] accepted names and a generic type parameter produce no findings',
    () => {
      const cwd = createFixtureRoot({
        demo: 'export function configure<ctx>(ms: number, op: ctx, deps: object, db: object, baseURL: URL, context: object, classify: () => void): void {}',
      });

      const result = spawnSync(process.execPath, [SCRIPT], { cwd, encoding: 'utf8' });
      expect(result.status).toBe(0);
      expect(result.stdout).toBe('');
      expect(result.stderr).toBe('');
    },
    TIMEOUT_MS,
  );

  it(
    '[APN-04] an unreadable shipped entry identifies the export and missing file',
    () => {
      const cwd = createFixtureRoot({
        demo: { files: {}, exports: { './invalid': './src/missing.ts' } },
      });

      const result = spawnSync(process.execPath, [SCRIPT], { cwd, encoding: 'utf8' });
      expect(result.status).not.toBe(0);
      expect(result.status).not.toBeNull();
      expect(result.stderr).toContain('packages/demo/package.json: export "./invalid"');
      expect(result.stderr).toContain('packages/demo/src/missing.ts');
    },
    TIMEOUT_MS,
  );

  it(
    '[APN-05] [regression] a declaration published from two entry points is reported once',
    () => {
      const cwd = createFixtureRoot({
        demo: {
          files: {
            'src/index.ts': "export { load } from './reader.ts';",
            'src/again.ts': "export { load } from './reader.ts';",
            'src/reader.ts': 'export function load(ctx: string): string { return ctx; }',
          },
          exports: { '.': './src/index.ts', './again': './src/again.ts' },
        },
      });

      const result = spawnSync(process.execPath, [SCRIPT], { cwd, encoding: 'utf8' });
      expect(result.status).toBe(0);
      expect(result.stderr).toBe('');
      const findings = result.stdout.trimEnd().split('\n');
      expect(findings).toHaveLength(1);
      expectFinding(findings, 'packages/demo/src/reader.ts:1', 'load', /\bctx\b/);
    },
    TIMEOUT_MS,
  );
});
