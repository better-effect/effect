import { describe, expect, it } from '@rstest/core';
import { noAmbientDepsRule } from '../../src/rules/no-ambient-deps.ts';
import { reportedDiagnostics } from '../support/options.ts';

const AMBIENT = `import { op } from '@better-effect/core';
import { createClient } from 'http-kit';
const client = createClient();
export const load = op()(async () => {
  return client.get('/users');
});
`;

const VIA_DEPS = `import { op } from '@better-effect/core';
import { createClient } from 'http-kit';
const client = createClient();
export const load = op()(async ({ deps }) => {
  return deps.client.get('/users');
});
`;

const ENV = `import { op } from '@better-effect/core';
export const dbUrl = op()(async () => {
  return process.env['DB_URL'];
});
`;

const AMBIENT_DEP_FIX =
  "add it to the app's `deps.ts` and to the op's declared deps and read it from `deps`";

/** The full message ESLint shows for a read of `name`. */
function messageFor(name: string): string {
  return `An op reads \`${name}\`, a global or module-level singleton, instead of its deps, so the compiler cannot see the dependency. Fix: ${AMBIENT_DEP_FIX}`;
}

describe('lint/ambient-deps-fix-text', () => {
  it('[ambient-deps-fix-text:1] a module-level client read in an op is reported with the deps.ts fix', () => {
    const found = reportedDiagnostics('no-ambient-deps', noAmbientDepsRule, AMBIENT, 'src/load.js');
    expect(found).toEqual([
      {
        ruleId: 'h/no-ambient-deps',
        message: messageFor('client'),
        line: 5,
        column: 10,
        endLine: 5,
        endColumn: 16,
      },
    ]);
    expect(found[0]?.message).not.toContain('{{');
  });

  it('[ambient-deps-fix-text:2] the same client read through deps is not reported', () => {
    expect(
      reportedDiagnostics('no-ambient-deps', noAmbientDepsRule, VIA_DEPS, 'src/load.js'),
    ).toEqual([]);
  });

  it('[ambient-deps-fix-text:3] a process.env read in an op under the default globals gets the same deps.ts fix', () => {
    expect(reportedDiagnostics('no-ambient-deps', noAmbientDepsRule, ENV, 'src/db-url.js')).toEqual(
      [
        {
          ruleId: 'h/no-ambient-deps',
          message: messageFor('process'),
          line: 3,
          column: 10,
          endLine: 3,
          endColumn: 17,
        },
      ],
    );
  });
});
