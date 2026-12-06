import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const HEADER = "import { Cause, Effect, Exit } from 'effect';\n";

const withHeader = (code: string): string => `${HEADER}${code}`;

const lines = (...rows: string[]): string => rows.join('\n');

const invalid: InvalidCase[] = [
  {
    name: '[migrate-run] rejects matcher in a test file',
    code: withHeader('await expect(Effect.runPromise(p)).rejects.toThrow(/x/);'),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader('await expect(run(p, {}).then(expectOk)).rejects.toThrow(/x/);'),
  },
  {
    name: '[migrate-run] a value assertion in a test file',
    code: withHeader('expect(await Effect.runPromise(p)).toBe(1);'),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader('expect(await run(p, {}).then(expectOk)).toBe(1);'),
  },
  {
    name: '[migrate-run] flip inside a runner in a test becomes expectFailure',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        'expect(error).toBeInstanceOf(SecretWriteFailed);',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = expectFailure(await run(write, {}), 'SecretWriteFailed');",
        'expect(error).toBeInstanceOf(SecretWriteFailed);',
      ),
    ),
  },
  {
    name: '[migrate-run] flip inside a runner whose failure tag cannot be found becomes a plain failure read',
    code: withHeader(
      lines('const error = await Effect.runPromise(Effect.flip(write));', 'log(error);'),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        'log(error);',
      ),
    ),
  },
  {
    name: '[migrate-run] a tagless flip keeps its options and a provided deps object',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write), { signal });',
        'log(error);',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}, { signal }).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        'log(error);',
      ),
    ),
  },
  {
    name: '[migrate-run] a flip whose promise is not awaited at the call still reports',
    code: withHeader('Effect.runPromise(Effect.flip(write)).then(log);'),
    filename: 'src/sample.test.ts',
    errors: [report('fallbackFlipTag')],
    output: null,
  },
  {
    name: '[migrate-run] a `_tag` assertion on the flipped failure reads `name` after the rewrite',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        "expect(error._tag).toBe('SecretWriteFailed');",
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = expectFailure(await run(write, {}), 'SecretWriteFailed');",
        "expect(error.name).toBe('SecretWriteFailed');",
      ),
    ),
  },
  {
    name: '[migrate-run] every `_tag` read of a tagless flipped failure reads `name`, in any spelling and nesting',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        "if (error._tag === 'Gone') retire();",
        "log(error?._tag, () => error['_tag']);",
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        "if (error.name === 'Gone') retire();",
        'log(error?.name, () => error.name);',
      ),
    ),
  },
  {
    name: '[migrate-run] a `_tag` read of another value is left alone',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        'log(error._tag, other._tag);',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        'log(error.name, other._tag);',
      ),
    ),
  },
  {
    name: '[migrate-run] a `_tag` key in an expectation on the flipped failure becomes `name`',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        'expect(error).toMatchObject({',
        "  _tag: 'OperatorCallFailed',",
        '  message: expect.stringMatching(/^x/),',
        '});',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        'expect(error).toMatchObject({',
        "  name: 'OperatorCallFailed',",
        '  message: expect.stringMatching(/^x/),',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-run] other expectation spellings on the flipped failure read `name`',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        "expect(error).toEqual({ '_tag': 'A' });",
        "expect(error).toMatchObject(expect.objectContaining({ _tag: 'B' }));",
        "expect(error).toHaveProperty('_tag', 'C');",
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        "expect(error).toEqual({ name: 'A' });",
        "expect(error).toMatchObject(expect.objectContaining({ name: 'B' }));",
        "expect(error).toHaveProperty('name', 'C');",
      ),
    ),
  },
  {
    name: '[migrate-run] a `_tag` key of data stays',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        "expect(other).toMatchObject({ _tag: 'D' });",
        "expect(error).toMatchObject({ cause: { _tag: 'E' } });",
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        "expect(other).toMatchObject({ _tag: 'D' });",
        "expect(error).toMatchObject({ cause: { _tag: 'E' } });",
      ),
    ),
  },
];

runRuleCases(
  'migrate-run',
  migrateRunRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
