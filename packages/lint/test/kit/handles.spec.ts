/*
Feature: Handle acquisition matcher (kit)
  As a rule author of require-using, no-manual-release and no-escaping-lease-value
  I want one recogniser of "this initialiser acquires a resource, lease or permit"
  So that the three rules agree on what a handle is

  Scenario: constants
    Given the shipped names
    Then RESOURCE_FACTORIES is ['resource'], LEASE_METHODS is ['lease'] and PERMIT_METHODS is ['acquire']

  Scenario: resource acquisition
    Given `use(resource(a, r))` and `ctx.use(resource(a, r))` with resource imported from @better-effect/core, with and without an outer await
    Then acquisitionKind is 'resource' and isAcquisition is true

  Scenario: resource acquisition through an alias, a namespace and one same-file constant hop
    Given `use(make)` where `const make = resource(a, r)`, and resource imported under an alias or through a namespace
    Then acquisitionKind is 'resource'

  Scenario: lease and permit acquisitions
    Given `pool.lease('db')` and `gate.acquire()` where pool and gate come from a @better-effect import or from a same-file const bound to such a call
    Then acquisitionKind is 'lease' and 'permit' respectively

  Scenario: lookalikes are not acquisitions
    Given resource from another library, a receiver that is not from @better-effect, a `use` of an unknown identifier, a method with another name, a non-call initialiser and no initialiser
    Then acquisitionKind is undefined and isAcquisition is false

  Scenario: a shadowed import is not a handle source
    Given a parameter named like the imported receiver
    Then the call on the parameter is not an acquisition

Unit tests are generated from this BDD description.
*/
import type { Context } from '@oxlint/plugins';
import { describe, expect, it } from '@rstest/core';
import type { NodeRecord } from '../../src/kit/ast.ts';
import {
  LEASE_METHODS,
  PERMIT_METHODS,
  RESOURCE_FACTORIES,
  createHandleMatcher,
} from '../../src/kit/handles.ts';
import type { AcquisitionKind } from '../../src/kit/handles.ts';
import { findAll, parse } from '../support/parse.ts';

const IMPORTS = `import { resource } from '@better-effect/core';
import { pool, semaphore } from '@better-effect/sync';
`;

function kindOf(code: string, name = 'h'): AcquisitionKind | undefined {
  const parsed = parse(code);
  const context = { sourceCode: parsed.sourceCode } as unknown as Context;
  const matcher = createHandleMatcher(context, parsed.program as unknown as NodeRecord);
  const declarator = findAll(parsed.program, (node) => {
    const record = node as unknown as NodeRecord;
    const id = record['id'] as NodeRecord | null | undefined;
    return record['type'] === 'VariableDeclarator' && id?.['name'] === name;
  })[0] as unknown as NodeRecord | undefined;
  const init = declarator?.['init'];
  const kind = matcher.acquisitionKind(init);
  expect(matcher.isAcquisition(init), code).toBe(kind !== undefined);
  return kind;
}

describe('constants', () => {
  it('lists the shipped names', () => {
    expect(RESOURCE_FACTORIES).toEqual(['resource']);
    expect(LEASE_METHODS).toEqual(['lease']);
    expect(PERMIT_METHODS).toEqual(['acquire']);
  });
});

describe('createHandleMatcher', () => {
  it('recognises use(resource(...)) and ctx.use(resource(...)), awaited or not', () => {
    expect(kindOf(`${IMPORTS}const h = use(resource(a, r));`)).toBe('resource');
    expect(kindOf(`${IMPORTS}const h = await use(resource(a, r));`)).toBe('resource');
    expect(kindOf(`${IMPORTS}const h = await ctx.use(resource(a, r));`)).toBe('resource');
  });

  it('follows an alias, a namespace and one same-file constant hop', () => {
    expect(
      kindOf(
        `import { resource as res } from '@better-effect/core';\nconst h = await use(res(a, r));`,
      ),
    ).toBe('resource');
    expect(
      kindOf(`import * as be from '@better-effect/core';\nconst h = await use(be.resource(a, r));`),
    ).toBe('resource');
    expect(kindOf(`${IMPORTS}const make = resource(a, r);\nconst h = await use(make);`)).toBe(
      'resource',
    );
  });

  it('recognises lease and permit acquisitions on better-effect receivers', () => {
    expect(kindOf(`${IMPORTS}const h = await pool.lease('db');`)).toBe('lease');
    expect(kindOf(`${IMPORTS}const h = semaphore(2).acquire();`)).toBe('permit');
    expect(
      kindOf(`${IMPORTS}const conns = pool({ size: 1 });\nconst h = await conns.lease('db');`),
    ).toBe('lease');
    expect(kindOf(`${IMPORTS}const gate = semaphore(2);\nconst h = gate.acquire();`)).toBe(
      'permit',
    );
  });

  it('rejects lookalikes (exceptional)', () => {
    expect(kindOf(`import { resource } from 'other';\nconst h = await use(resource(a, r));`)).toBe(
      undefined,
    );
    expect(kindOf(`import { pool } from 'other';\nconst h = await pool.lease('db');`)).toBe(
      undefined,
    );
    expect(kindOf(`${IMPORTS}const h = await use(unknown);`)).toBe(undefined);
    expect(kindOf(`${IMPORTS}const h = await pool.borrow('db');`)).toBe(undefined);
    expect(kindOf(`${IMPORTS}const h = 1;`)).toBe(undefined);
    expect(kindOf(`${IMPORTS}let h;`)).toBe(undefined);
    expect(kindOf(`${IMPORTS}const h = await (async () => 1)();`)).toBe(undefined);
  });

  it('does not treat a shadowing parameter as a better-effect receiver', () => {
    expect(
      kindOf(
        `${IMPORTS}function f(pool: { lease(n: string): number }) { const h = pool.lease('db'); }`,
      ),
    ).toBe(undefined);
  });
});
