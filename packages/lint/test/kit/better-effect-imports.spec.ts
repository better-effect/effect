/*
Feature: Better-effect import resolution
  As a rule author
  I want one place that resolves which local names are better-effect exports
  So that every rule recognises the same imports from every package and both specifier styles

  Scenario: named import
    Given import { retry } from '@better-effect/schedule'
    Then the local name retry maps to package schedule and export retry

  Scenario: aliased import
    Given import { retry as again } from '@better-effect/schedule'
    Then the local name again maps to export retry, and retry is not a local name

  Scenario: kit subpath
    Given import { op } from '@better-effect/kit/core'
    Then op maps to package core

  Scenario: every listed package
    Given one import from each of the ten packages (core, schedule, cache, wire, sync, stream, schema, config, otel, test)
    Then every local name is resolved

  Scenario: a given package list
    Given imports from @better-effect/cli, @better-effect/kit/lint and @better-effect/core, and the list cli, lint
    Then importedNames and importedNamespaces resolve the cli and lint imports and not core; type-only specifiers are still skipped

  Scenario: namespace import
    Given import * as be from '@better-effect/core'
    Then the namespace be maps to package core and be.op() is recognised as the core export op

  Scenario: type-only specifiers are skipped
    Given import type { Op } from '@better-effect/core' and import { type Op, op } from '@better-effect/core'
    Then only op is resolved

  Scenario: other libraries with the same export name are ignored
    Given import { retry } from 'some-lib' and import { retry } from '@better-effect-x/core'
    Then no name is resolved

  Scenario: a call of something that is not imported
    Given a call retry(op) without any import
    Then beCallee and isBeCall return undefined and false

  Scenario: isBeCall checks package and export
    Given retry imported from schedule
    Then isBeCall is true for pkg schedule and export retry, false for pkg core, and false for export repeat

  Scenario: non-call and malformed input
    Given undefined, a string, an expression that is not a call, and a computed member callee
    Then beCallee returns undefined and isBeCall returns false without throwing

  Scenario: Effect imports
    Given imports of effect, effect/Effect, @effect/platform, or neither
    Then importsEffect is true for the first three and false for the last, and false for effect-like lookalikes (effective, @effects/x)

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import type { Node } from '@oxlint/plugins';
import {
  BE_PACKAGES,
  beCallee,
  betterEffectNamespaces,
  betterEffectNames,
  importedNames,
  importedNamespaces,
  importsEffect,
  isBeCall,
} from '../../src/kit/better-effect-imports.ts';
import type { BeName } from '../../src/kit/better-effect-imports.ts';
import { asRecord } from '../../src/kit/ast.ts';
import { parse } from '../support/parse.ts';

function firstExpression(program: Node): unknown {
  const body = asRecord(program)['body'];
  if (!Array.isArray(body)) return undefined;
  for (const statement of body as readonly unknown[]) {
    if (typeof statement === 'object' && statement !== null) {
      const record = statement as Record<string, unknown>;
      if (record['type'] === 'ExpressionStatement') return record['expression'];
    }
  }
  return undefined;
}

function resolve(code: string): {
  readonly names: ReadonlyMap<string, BeName>;
  readonly namespaces: ReadonlyMap<string, string>;
  readonly expression: unknown;
} {
  const { program } = parse(code);
  return {
    names: betterEffectNames(program),
    namespaces: betterEffectNamespaces(program),
    expression: firstExpression(program),
  };
}

function calleeOf(expression: unknown): unknown {
  return typeof expression === 'object' && expression !== null
    ? (expression as Record<string, unknown>)['callee']
    : undefined;
}

describe('BE_PACKAGES', () => {
  it('lists the ten packages', () => {
    expect(BE_PACKAGES).toEqual([
      'core',
      'schedule',
      'cache',
      'wire',
      'sync',
      'stream',
      'schema',
      'config',
      'otel',
      'test',
    ]);
  });
});

describe('betterEffectNames', () => {
  it('resolves a named import', () => {
    const { names } = resolve(`import { retry } from '@better-effect/schedule';`);
    expect(names.get('retry')).toEqual({ pkg: 'schedule', name: 'retry' });
  });

  it('resolves an aliased import to the imported name', () => {
    const { names } = resolve(`import { retry as again } from '@better-effect/schedule';`);
    expect(names.get('again')).toEqual({ pkg: 'schedule', name: 'retry' });
    expect(names.has('retry')).toBe(false);
  });

  it('resolves the kit subpath style', () => {
    const { names } = resolve(`import { op } from '@better-effect/kit/core';`);
    expect(names.get('op')).toEqual({ pkg: 'core', name: 'op' });
  });

  it('resolves one import from each listed package', () => {
    const code = BE_PACKAGES.map(
      (pkg) => `import { ${pkg}Thing } from '@better-effect/${pkg}';`,
    ).join('\n');
    const { names } = resolve(code);
    for (const pkg of BE_PACKAGES) {
      expect(names.get(`${pkg}Thing`)).toEqual({ pkg, name: `${pkg}Thing` });
    }
  });

  it('skips type-only declarations and specifiers', () => {
    const { names } = resolve(
      `import type { Op } from '@better-effect/core';\nimport { type Result, op } from '@better-effect/core';`,
    );
    expect([...names.keys()]).toEqual(['op']);
  });

  it('ignores other libraries and lookalike scopes', () => {
    const { names } = resolve(
      `import { retry } from 'some-lib';\nimport { retry as r2 } from '@better-effect-x/core';\nimport { op } from '@better-effect/unknown';`,
    );
    expect(names.size).toBe(0);
  });

  it('returns an empty map for a file without imports', () => {
    expect(resolve('const a = 1;').names.size).toBe(0);
  });
});

describe('betterEffectNamespaces', () => {
  it('maps a namespace import to its package', () => {
    const { namespaces } = resolve(
      `import * as be from '@better-effect/core';\nimport * as sch from '@better-effect/kit/schedule';`,
    );
    expect(namespaces.get('be')).toBe('core');
    expect(namespaces.get('sch')).toBe('schedule');
  });

  it('ignores type-only and foreign namespaces', () => {
    const { namespaces } = resolve(
      `import type * as t from '@better-effect/core';\nimport * as other from 'other';`,
    );
    expect(namespaces.size).toBe(0);
  });
});

describe('a given package list', () => {
  const OWN: readonly string[] = ['cli', 'lint'];

  it('importedNames resolves the listed packages only and skips type-only specifiers', () => {
    const { program } = parse(
      [
        `import { check } from '@better-effect/cli';`,
        `import { fix as repair } from '@better-effect/kit/lint';`,
        `import { op } from '@better-effect/core';`,
        `import type { Options } from '@better-effect/cli';`,
      ].join('\n'),
    );
    expect([...importedNames(program, OWN)]).toEqual([
      ['check', { pkg: 'cli', name: 'check' }],
      ['repair', { pkg: 'lint', name: 'fix' }],
    ]);
  });

  it('importedNamespaces resolves the listed packages only', () => {
    const { program } = parse(
      [
        `import * as cli from '@better-effect/cli';`,
        `import * as kitLint from '@better-effect/kit/lint';`,
        `import * as be from '@better-effect/core';`,
      ].join('\n'),
    );
    expect([...importedNamespaces(program, OWN)]).toEqual([
      ['cli', 'cli'],
      ['kitLint', 'lint'],
    ]);
  });
});

describe('beCallee', () => {
  it('resolves an identifier callee', () => {
    const { names, namespaces, expression } = resolve(
      `import { retry as again } from '@better-effect/schedule';\nagain(x);`,
    );
    expect(beCallee(calleeOf(expression), names, namespaces)).toEqual({
      pkg: 'schedule',
      name: 'retry',
    });
  });

  it('resolves a namespace member callee', () => {
    const { names, namespaces, expression } = resolve(
      `import * as be from '@better-effect/core';\nbe.op(x);`,
    );
    expect(beCallee(calleeOf(expression), names, namespaces)).toEqual({
      pkg: 'core',
      name: 'op',
    });
  });

  it('returns undefined for a callee that is not imported', () => {
    const { names, namespaces, expression } = resolve(`retry(x);`);
    expect(beCallee(calleeOf(expression), names, namespaces)).toBeUndefined();
  });

  it('returns undefined for a computed namespace member and for malformed input', () => {
    const { names, namespaces, expression } = resolve(
      `import * as be from '@better-effect/core';\nbe['op'](x);`,
    );
    expect(beCallee(calleeOf(expression), names, namespaces)).toBeUndefined();
    expect(beCallee(undefined, names, namespaces)).toBeUndefined();
    expect(beCallee('retry', names, namespaces)).toBeUndefined();
  });
});

describe('isBeCall', () => {
  const code = `import { retry } from '@better-effect/schedule';\nretry(x);`;

  it('is true for the package and export', () => {
    const { names, namespaces, expression } = resolve(code);
    expect(isBeCall(expression, names, namespaces, 'schedule', 'retry')).toBe(true);
  });

  it('is false for another package or another export', () => {
    const { names, namespaces, expression } = resolve(code);
    expect(isBeCall(expression, names, namespaces, 'core', 'retry')).toBe(false);
    expect(isBeCall(expression, names, namespaces, 'schedule', 'repeat')).toBe(false);
  });

  it('is true for a namespace member call', () => {
    const { names, namespaces, expression } = resolve(
      `import * as sch from '@better-effect/schedule';\nsch.retry(x);`,
    );
    expect(isBeCall(expression, names, namespaces, 'schedule', 'retry')).toBe(true);
  });

  it('is false for non-calls and malformed input without throwing', () => {
    const { names, namespaces } = resolve(code);
    expect(isBeCall(undefined, names, namespaces, 'schedule', 'retry')).toBe(false);
    expect(isBeCall('retry(x)', names, namespaces, 'schedule', 'retry')).toBe(false);
    const plain = resolve(`import { retry } from '@better-effect/schedule';\nretry;`);
    expect(isBeCall(plain.expression, plain.names, plain.namespaces, 'schedule', 'retry')).toBe(
      false,
    );
  });
});

describe('importsEffect', () => {
  it('detects effect, effect subpaths and @effect packages', () => {
    for (const source of ['effect', 'effect/Effect', '@effect/platform']) {
      expect(importsEffect(parse(`import { x } from '${source}';`).program)).toBe(true);
    }
  });

  it('is false for other imports and lookalikes', () => {
    for (const source of ['effective', '@effects/x', '@better-effect/core', 'react']) {
      expect(importsEffect(parse(`import { x } from '${source}';`).program)).toBe(false);
    }
    expect(importsEffect(parse('const a = 1;').program)).toBe(false);
  });
});
