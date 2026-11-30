/*
Feature: one helper decides how an import specifier survives a rewrite (T-1390)
  As a migrate rule author
  I want to know how a file still mentions an imported name and to rewrite the declaration accordingly
  So that no rule leaves an unused `type X` or a value import whose names are all types

  Scenario: a name read as a value is a value use
    Given `import { Store } from './s'` and `Store.of(1)` elsewhere
    When the use of Store is read
    Then it is value

  Scenario: a name named only by type references is a type use
    Given `import { Store } from './s'` and `(s: Store) => s`
    When the use of Store is read
    Then it is type

  Scenario: a name with no mention outside its import is not used
    Given `import { Store } from './s'` and nothing else names Store
    Then the use is none

  Scenario: mentions the caller rewrites do not count
    Given `Store.alb` that the caller replaces
    When the use is read without that mention
    Then it is none

  Scenario: a typeof query, a re-export and other mentions count as value uses (exceptional)
    Given `type T = typeof Store`, or `export { Store }`
    Then the use is value, so such an import keeps its value form

  Scenario: property labels name no binding (exceptional)
    Given `a.Store`, `{ Store: 1 }` and `Other.Store` in a type
    Then the use of Store is none

  Scenario: a value specifier becomes inline type beside a value specifier
    Given `import { Store, storeConst } from './s'` and the fate type for Store
    Then the declaration reads `import { type Store, storeConst } from './s'`

  Scenario: the only specifier becomes a top-level type import
    Given `import { Store } from './s'` and the fate type for Store
    Then the declaration reads `import type { Store } from './s'`

  Scenario: a specifier joins inline type specifiers and the declaration is hoisted
    Given `import { Store, type Page } from './s'` and the fate type for Store
    Then the declaration reads `import type { Store, Page } from './s'` with no inline type left

  Scenario: a dropped specifier goes with its comma wherever it stands
    Given the first, a middle or the last of three specifiers dropped
    Then the other two stay in order, separated as before

  Scenario: a declaration that loses every specifier goes with its line
    Given `import { Store } from './s';` on its own line and the fate drop
    Then the line is removed

  Scenario: added value names are appended, also after a dropped last specifier
    Given `import { Delivery, makeRequest }`, Delivery dropped and `deliveryAlb` added
    Then the declaration reads `import { makeRequest, deliveryAlb }`
    And a declaration whose only specifier is dropped while a name is added keeps the added name

  Scenario: a multi-line list keeps its layout
    Given a list written one specifier per line with a trailing comma, the first one dropped
    Then the others stay one per line with the trailing comma

  Scenario: no edit when nothing changes, and none for an import type declaration (exceptional)
    Given an empty fate map, fates equal to the current form, or `import type { Store }`
    Then there is no edit

  Scenario: a default import beside a list that empties keeps the default (exceptional)
    Given `import Fallback, { Store } from './s'` and Store dropped
    Then the declaration reads `import Fallback from './s'`

  Scenario: a namespace import is never rewritten (exceptional)
    Given `import * as S from './s'`
    Then there is no edit and no hoisting

  Scenario: a replacement that takes the last use of a better-effect name takes its import along
    Given `import { op, orElse } from '@better-effect/core'`, `op` used elsewhere and `orElse(...)` only inside the replaced range
    When the replacement text does not name orElse
    Then the edits remove orElse and keep op

  Scenario: a name the replacement still writes, or that is used outside the range, stays
    Given the replacement text names orElse, or orElse is also used after the range
    Then there is no edit

  Scenario: imports the replacement never touched stay (exceptional)
    Given an unused `settle` import of the user, an `effect` or relative import, and `import type { Deps }`
    Then there is no edit for any of them

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import type { NodeRecord } from '../../src/kit/ast.ts';
import type { Edit } from '../../src/kit/edits.ts';
import { importRewriteEdits, nameUseOf, replacedImportEdits } from '../../src/kit/import-kind.ts';
import type { SpecifierFate } from '../../src/kit/import-kind.ts';
import { parse } from '../support/parse.ts';

interface Fixture {
  readonly text: string;
  readonly program: NodeRecord;
  readonly nodes: readonly NodeRecord[];
  readonly declaration: NodeRecord;
}

function walk(node: unknown, out: NodeRecord[]): void {
  if (typeof node !== 'object' || node === null) return;
  const record = node as NodeRecord;
  if (typeof record['type'] === 'string') out.push(record);
  for (const [key, value] of Object.entries(record)) {
    if (['parent', 'loc', 'range', 'tokens', 'comments'].includes(key)) continue;
    for (const child of Array.isArray(value) ? (value as unknown[]) : [value]) walk(child, out);
  }
}

/** Parses `text`; the declaration is the import at `index` of the program body. */
function fixture(text: string, index = 0): Fixture {
  const parsed = parse(text);
  const program = parsed.program as unknown as NodeRecord;
  const body = program['body'] as readonly NodeRecord[];
  const declaration = body[index];
  if (declaration === undefined) throw new Error(`no statement ${String(index)}`);
  const nodes: NodeRecord[] = [];
  walk(program, nodes);
  return { text, program, nodes: nodes.filter((node) => node !== program), declaration };
}

function apply(text: string, edits: readonly Edit[]): string {
  return [...edits]
    .sort((a, b) => b.range[0] - a.range[0])
    .reduce(
      (out, edit) => out.slice(0, edit.range[0]) + edit.text + out.slice(edit.range[1]),
      text,
    );
}

function specifierNamed(declaration: NodeRecord, name: string): NodeRecord {
  const found = (declaration['specifiers'] as readonly NodeRecord[]).find((specifier) => {
    const local = specifier['local'] as NodeRecord;
    return local['name'] === name;
  });
  if (found === undefined) throw new Error(`no specifier ${name}`);
  return found;
}

/** Text after the rewrite of the first declaration with `fates` by local name. */
function rewrite(
  text: string,
  fates: Readonly<Record<string, SpecifierFate>>,
  added: readonly string[] = [],
): string {
  const { declaration } = fixture(text);
  const map = new Map<NodeRecord, SpecifierFate>(
    Object.entries(fates).map(([name, fate]) => [specifierNamed(declaration, name), fate]),
  );
  return apply(text, importRewriteEdits(text, declaration, map, added));
}

function useOf(text: string, name: string): string {
  const { nodes, declaration } = fixture(text);
  return nameUseOf(nodes, declaration, name);
}

describe('nameUseOf', () => {
  it('[T-1390] a name read as a value is a value use', () => {
    expect(useOf("import { Store } from './s';\nexport const a = Store.of(1);\n", 'Store')).toBe(
      'value',
    );
  });

  it('[T-1390] a name named only by type references is a type use', () => {
    expect(
      useOf("import { Store } from './s';\nexport const f = (s: Store) => s;\n", 'Store'),
    ).toBe('type');
  });

  it('[T-1390] a name with no mention outside its import is not used', () => {
    expect(useOf("import { Store } from './s';\nexport const a = 1;\n", 'Store')).toBe('none');
  });

  it('[T-1390] mentions the caller rewrites do not count', () => {
    const text = "import { Store } from './s';\nexport const a = Store.alb;\n";
    const { nodes, declaration } = fixture(text);
    const object = nodes.filter((node) => node['name'] === 'Store').at(-1);
    expect(nameUseOf(nodes, declaration, 'Store', (node) => node === object)).toBe('none');
    expect(nameUseOf(nodes, declaration, 'Store')).toBe('value');
  });

  it('[T-1390] a typeof query, a re-export and other mentions count as value uses (exceptional)', () => {
    expect(useOf("import { Store } from './s';\nexport type T = typeof Store;\n", 'Store')).toBe(
      'value',
    );
    expect(useOf("import { Store } from './s';\nexport { Store };\n", 'Store')).toBe('value');
    expect(
      useOf("import { Store } from './s';\nexport class A implements Store {}\n", 'Store'),
    ).toBe('value');
  });

  it('[T-1390] property labels name no binding (exceptional)', () => {
    const text = [
      "import { Store } from './s';",
      'export const a = other.Store;',
      'export const b = { Store: 1 };',
      'export type C = Other.Store;',
      '',
    ].join('\n');
    expect(useOf(text, 'Store')).toBe('none');
    expect(useOf("import { Store } from './s';\nexport const b = { Store };\n", 'Store')).toBe(
      'value',
    );
  });
});

describe('importRewriteEdits', () => {
  it('[T-1390] a value specifier becomes inline type beside a value specifier', () => {
    expect(rewrite("import { Store, storeConst } from './s';\n", { Store: 'type' })).toBe(
      "import { type Store, storeConst } from './s';\n",
    );
  });

  it('[T-1390] the only specifier becomes a top-level type import', () => {
    expect(rewrite("import { Store } from './s';\n", { Store: 'type' })).toBe(
      "import type { Store } from './s';\n",
    );
    expect(rewrite("import { Store as S } from './s';\n", { S: 'type' })).toBe(
      "import type { Store as S } from './s';\n",
    );
  });

  it('[T-1390] a specifier joins inline type specifiers and the declaration is hoisted', () => {
    expect(rewrite("import { Store, type Page } from './s';\n", { Store: 'type' })).toBe(
      "import type { Store, Page } from './s';\n",
    );
    expect(rewrite("import { type Page, Store, type Row } from './s';\n", { Store: 'type' })).toBe(
      "import type { Page, Store, Row } from './s';\n",
    );
  });

  it('[T-1390] a dropped specifier goes with its comma wherever it stands', () => {
    const text = "import { a, b, c } from './s';\n";
    expect(rewrite(text, { a: 'drop' })).toBe("import { b, c } from './s';\n");
    expect(rewrite(text, { b: 'drop' })).toBe("import { a, c } from './s';\n");
    expect(rewrite(text, { c: 'drop' })).toBe("import { a, b } from './s';\n");
    expect(rewrite(text, { a: 'drop', c: 'drop' })).toBe("import { b } from './s';\n");
  });

  it('[T-1390] a declaration that loses every specifier goes with its line', () => {
    expect(rewrite("import { Store } from './s';\nexport const a = 1;\n", { Store: 'drop' })).toBe(
      'export const a = 1;\n',
    );
    expect(
      rewrite("import { a, b } from './s'; export const x = 1;\n", { a: 'drop', b: 'drop' }),
    ).toBe(' export const x = 1;\n');
  });

  it('[T-1390] added value names are appended, also after a dropped last specifier', () => {
    expect(
      rewrite("import { Delivery, makeRequest } from './d';\n", { Delivery: 'drop' }, [
        'deliveryAlb',
      ]),
    ).toBe("import { makeRequest, deliveryAlb } from './d';\n");
    expect(
      rewrite("import { makeRequest, Delivery } from './d';\n", { Delivery: 'drop' }, [
        'deliveryAlb',
      ]),
    ).toBe("import { makeRequest, deliveryAlb } from './d';\n");
    expect(
      rewrite("import { Delivery } from './d';\n", { Delivery: 'drop' }, ['deliveryAlb']),
    ).toBe("import { deliveryAlb } from './d';\n");
    expect(
      rewrite("import { Delivery } from './d';\n", { Delivery: 'type' }, ['deliveryAlb']),
    ).toBe("import { type Delivery, deliveryAlb } from './d';\n");
  });

  it('[T-1390] a multi-line list keeps its layout', () => {
    const text = [
      'import {',
      '  Delivery,',
      '  makeRequest,',
      '  type SendOutcome,',
      "} from './d';",
      '',
    ].join('\n');
    expect(rewrite(text, { Delivery: 'drop' })).toBe(
      ['import {', '  makeRequest,', '  type SendOutcome,', "} from './d';", ''].join('\n'),
    );
  });

  it('[T-1390] no edit when nothing changes, and none for an import type declaration (exceptional)', () => {
    const { text, declaration } = fixture("import { Store, type Page } from './s';\n");
    expect(importRewriteEdits(text, declaration, new Map())).toEqual([]);
    const same = new Map<NodeRecord, SpecifierFate>([
      [specifierNamed(declaration, 'Store'), 'value'],
      [specifierNamed(declaration, 'Page'), 'type'],
    ]);
    expect(importRewriteEdits(text, declaration, same)).toEqual([]);
    const typed = fixture("import type { Store } from './s';\n");
    const fates = new Map<NodeRecord, SpecifierFate>([
      [specifierNamed(typed.declaration, 'Store'), 'drop'],
    ]);
    expect(importRewriteEdits(typed.text, typed.declaration, fates, ['x'])).toEqual([]);
  });

  it('[T-1390] a default import beside a list that empties keeps the default (exceptional)', () => {
    expect(rewrite("import Fallback, { Store } from './s';\n", { Store: 'drop' })).toBe(
      "import Fallback from './s';\n",
    );
    expect(rewrite("import Fallback, { Store } from './s';\n", { Store: 'type' })).toBe(
      "import Fallback, { type Store } from './s';\n",
    );
  });

  it('[T-1390] a namespace import is never rewritten (exceptional)', () => {
    const { text, declaration } = fixture("import * as S from './s';\n");
    expect(importRewriteEdits(text, declaration, new Map(), ['added'])).toEqual([]);
  });
});

describe('replacedImportEdits', () => {
  const head = "import { op, orElse } from '@better-effect/core';\n";
  const call = 'export const r = orElse(removeDir(dir), () => undefined);\n';
  const keepOp = 'export const k = op;\n';

  function edited(text: string, replacement: string, needle = 'orElse('): string {
    const { program } = fixture(text);
    const start = text.indexOf(needle);
    const end = text.indexOf(';', start);
    return apply(text, replacedImportEdits(text, program, [start, end], replacement));
  }

  it('[T-1390] a replacement that takes the last use of a better-effect name takes its import along', () => {
    const text = `${head}${call}${keepOp}`;
    expect(edited(text, 'settle(shield(removeDir(dir)))')).toBe(
      `import { op } from '@better-effect/core';\n${call}${keepOp}`,
    );
  });

  it('[T-1390] a name the replacement still writes, or that is used outside the range, stays', () => {
    const text = `${head}${call}${keepOp}`;
    expect(edited(text, 'orElse(removeDir(dir), () => 0)')).toBe(text);
    const twice = `${head}${call}export const again = orElse;\n${keepOp}`;
    expect(edited(twice, 'settle(shield(removeDir(dir)))')).toBe(twice);
  });

  it('[T-1390] imports the replacement never touched stay (exceptional)', () => {
    const text = [
      "import { settle } from '@better-effect/core';",
      "import type { Deps } from '@better-effect/core';",
      "import { Effect } from 'effect';",
      "import { local } from './local.ts';",
      'export const r = run(Effect, local, x as Deps<1>);',
      '',
    ].join('\n');
    expect(edited(text, 'replaced()', 'run(')).toBe(text);
  });
});
