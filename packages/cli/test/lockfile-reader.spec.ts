/*
@cli @ST-46 @C-05 @Q45
Feature: lockfile reader that fails closed
  As the owner of a gate that looks for installed Effect packages
  I want a reader that says when it cannot read a lockfile
  So that a file nobody understood never passes as a project without Effect

  Background:
    Given an empty result only ever means "a supported lockfile was read and holds no Effect package"
    And the reader returns either the Effect packages with their chains or the reason it cannot read the file
    And it never throws

  @RL-01
  Scenario: [RL-01] a recognised lockfile gives each Effect package with its real name and chain, sorted by chain
    Given a pnpm v9 lockfile where "foo@1.0.0" pulls in "effect@3.10.0"
    And an npm v3 lockfile with an alias "local" whose name is "effect", and one with "effect" listed before "@effect/platform"
    And a pnpm v9 and a pnpm v6 lockfile where "bar" reaches "effect" through an alias edge
    And a pnpm v9 lockfile where "bar" reaches "effect" through an alias whose target name holds "_"
    And a yarn berry lockfile with "@effect/platform"
    When the reader reads each of them
    Then it returns exactly the items with the real package names, and every alias chain keeps its parent

  @RL-02
  Scenario Outline: [RL-02] a recognised lockfile without Effect packages gives no item
    Given <shape> with every required edge reaching an entry
    When the reader reads it
    Then it returns the kind "ok" and no item

    Examples:
      | shape                                                                                                  |
      | pnpm v5 with root-level dependencies as scalar versions                                                |
      | pnpm v6 with root-level specifier and version lines, one of them an alias                              |
      | pnpm v9 with one document                                                                              |
      | pnpm v9 with two documents                                                                             |
      | pnpm v9 with explicit empty maps                                                                       |
      | pnpm v9 with alias and peer versions                                                                   |
      | pnpm v9 with a deprecation message written as block text                                               |
      | pnpm v9 with a transitivePeerDependencies list                                                         |
      | npm lockfileVersion 1 with nested dependencies                                                         |
      | npm lockfileVersion 2 with a legacy dependencies map                                                   |
      | npm lockfileVersion 3 with a workspace folder and a link to it                                         |
      | yarn classic with a dependencies section                                                               |
      | yarn berry with __metadata version 8, dependencies and peerDependenciesMeta                            |
      | npm lockfileVersion 1 with dependencies nested exactly MAX_NPM_NESTING (256) levels                    |
      | pnpm v9 with a link dependency and an optional dependency without an entry                             |
      | npm v3 with a link dependency and optional and peer dependencies without an entry                      |
      | yarn classic with an optional dependency that no block provides                                        |
      | this repository's own pnpm-lock.yaml                                                                   |

  @RL-03
  Scenario Outline: [RL-03] a text the reader cannot prove it understands is invalid, with the reason (invalid)
    Given the <file> text <text>, where " / " separates two lines
    When the reader reads it
    Then it returns the kind "invalid" with the reason <reason>
    And it does not throw

    Examples:
      | row | file              | text                                                                              | reason                                                                                                    |
      | 1   | each of the three | empty, or only spaces and newlines                                                | the file is empty                                                                                         |
      | 2   | package-lock.json | an opening brace                                                                  | not valid JSON                                                                                            |
      | 3   | package-lock.json | an empty array                                                                    | the top level is not an object                                                                            |
      | 4   | package-lock.json | packages without lockfileVersion                                                  | no lockfileVersion                                                                                        |
      | 5   | package-lock.json | lockfileVersion 4                                                                 | lockfileVersion 4 is not supported (1, 2 or 3)                                                            |
      | 6   | package-lock.json | lockfileVersion 3 alone                                                           | "packages" is missing                                                                                     |
      | 7   | package-lock.json | an entry that is a string                                                         | "packages" entry node_modules/foo is not an object                                                        |
      | 8   | package-lock.json | an installed entry without version                                                | "packages" entry node_modules/foo has no version                                                          |
      | 9   | package-lock.json | v1 with dependencies as an array                                                  | "dependencies" is not an object                                                                           |
      | 10  | package-lock.json | v1 with a nested entry without version                                            | "dependencies" entry foo > bar has no version                                                             |
      | 11  | pnpm-lock.yaml    | hello world                                                                       | document 1 has no top-level lockfileVersion                                                               |
      | 12  | pnpm-lock.yaml    | lockfileVersion 10.0 / importers:                                                 | document 1: lockfileVersion 10.0 is not supported (5.x, 6.x or 9.x)                                       |
      | 13  | pnpm-lock.yaml    | a second document without lockfileVersion                                         | document 2 has no top-level lockfileVersion                                                               |
      | 14  | pnpm-lock.yaml    | a dependency line without a colon                                                 | line 5 is not a YAML mapping: effect                                                                      |
      | 15  | pnpm-lock.yaml    | a line indented with a tab                                                        | line 3 is indented with a tab                                                                             |
      | 16  | pnpm-lock.yaml    | a package key without a version                                                   | line 3: package key effect has no version                                                                 |
      | 17  | pnpm-lock.yaml    | an importer dependency with a specifier only                                      | line 5: importers > . > dependencies > effect has no version                                              |
      | 18  | yarn.lock         | a block without the v1 header and without __metadata                              | neither a yarn v1 header nor __metadata                                                                   |
      | 19  | yarn.lock         | __metadata version 99                                                             | __metadata version 99 is not supported (4 to 8)                                                           |
      | 20  | yarn.lock         | __metadata without a version                                                      | __metadata has no version                                                                                 |
      | 21  | yarn.lock         | a header without the closing colon                                                | line 3 is not a block header: foo@^1.0.0                                                                  |
      | 22  | yarn.lock         | a block without version                                                           | block foo@^1.0.0 has no version                                                                           |
      | 23  | yarn.lock         | a block named foo                                                                 | block foo is not a package descriptor (name@range)                                                        |
      | 24  | yarn.lock         | an indented line before the first header                                          | line 2 is indented but belongs to no block                                                                |
      | 25  | pnpm-lock.yaml    | a document marker alone                                                           | the file has no YAML document                                                                             |
      | 26  | pnpm-lock.yaml    | packages with a scalar value                                                      | line 2: packages is not a map                                                                             |
      | 27  | pnpm-lock.yaml    | importer dependencies with a scalar value                                         | line 4: importers > . > dependencies is not a map                                                         |
      | 28  | pnpm-lock.yaml    | a list item under importer dependencies                                           | line 5: a list item under importers > . > dependencies                                                    |
      | 29  | pnpm-lock.yaml    | a list item under snapshots                                                       | line 3: a list item under snapshots                                                                       |
      | 30  | pnpm-lock.yaml    | a snapshot dependency with an empty map as value                                  | line 5: snapshots > foo@1.0.0 > dependencies > bar has no version                                         |
      | 31  | pnpm-lock.yaml    | v5 root dependencies with a scalar value                                          | line 2: dependencies is not a map                                                                         |
      | 32  | yarn.lock         | a classic dependency line without a range                                         | line 6 is not a dependency entry: effect                                                                  |
      | 33  | yarn.lock         | a dependency line indented six spaces                                             | line 6 has unexpected indentation                                                                         |
      | 34  | yarn.lock         | a line indented under the version field                                           | line 5 is indented under version, which is not a section                                                  |
      | 35  | yarn.lock         | a field indented three spaces                                                     | line 4 has unexpected indentation                                                                         |
      | 36  | yarn.lock         | berry dependencies with a value                                                   | line 6: dependencies is not a section                                                                     |
      | 37  | yarn.lock         | a berry dependency line without a colon                                           | line 7 is not a dependency entry: effect ^3.0.0                                                           |
      | 38  | yarn.lock         | a berry field without a colon                                                     | line 5 is not a field: version 1.0.0                                                                      |
      | 39  | package-lock.json | v1 that also has packages                                                         | lockfileVersion 1 has "packages", which only versions 2 and 3 have                                        |
      | 40  | package-lock.json | an entry whose dependencies are an array                                          | "packages" entry node_modules/foo: dependencies is not an object                                          |
      | 41  | package-lock.json | a root dependency whose range is a number                                         | "packages" entry "": dependencies entry foo is not a string                                               |
      | 42  | package-lock.json | an entry whose name is a number                                                   | "packages" entry node_modules/foo: name is not a string                                                   |
      | 43  | package-lock.json | v1 nested MAX_NPM_NESTING + 1 levels, and 100 000 levels                          | "dependencies" nest deeper than 256 levels                                                                |
      | 44  | pnpm-lock.yaml    | a second packages key                                                             | line 5: duplicate key packages                                                                            |
      | 45  | pnpm-lock.yaml    | a second dependencies key under one importer                                      | line 5: duplicate key importers > . > dependencies                                                        |
      | 46  | pnpm-lock.yaml    | dependencies indented under an importer whose value is an empty map               | line 4 is indented under importers > ., which has a value                                                 |
      | 47  | pnpm-lock.yaml    | an importer dependency without a package entry                                    | document 1: importers > . depends on effect@3.10.0, which has no entry in packages or snapshots           |
      | 48  | pnpm-lock.yaml    | a snapshot dependency without an entry                                            | document 1: snapshots > foo@1.0.0 depends on effect@3.10.0, which has no entry in packages or snapshots   |
      | 49  | package-lock.json | a root dependency without an entry                                                | "packages" entry "" depends on effect, which resolves to no entry (node_modules/effect)                   |
      | 50  | package-lock.json | a link without a resolved path                                                    | "packages" entry node_modules/app is a link without a resolved path                                       |
      | 51  | package-lock.json | a link whose target has no entry                                                  | "packages" entry node_modules/app links to packages/app, which has no entry                               |
      | 52  | yarn.lock         | a classic dependency that no block provides                                       | block foo@^1.0.0 depends on effect@^3.10.0, which no block provides                                       |
      | 53  | package-lock.json | a link to an entry that is itself a link                                          | "packages" entry node_modules/app links to node_modules/other, which is itself a link                     |
      | 54  | pnpm-lock.yaml    | an alias edge without an entry                                                    | document 1: snapshots > bar@1.0.0 depends on effect@3.10.0, which has no entry in packages or snapshots   |
      | 55  | pnpm-lock.yaml    | a v6 root dependency with a specifier only                                        | line 3: dependencies > effect has no version                                                              |
      | 56  | pnpm-lock.yaml    | packages written as block text                                                    | line 2: packages is not a map                                                                             |

  @RL-04
  Scenario: [RL-04] a file name the reader does not know is invalid (exceptional)
    Given a file named "bun.lock" or "package.json"
    When the reader reads it
    Then the reason is "<file> is not a lockfile this reader knows (pnpm-lock.yaml, package-lock.json, yarn.lock)"

  @RL-05
  Scenario: [RL-05] the reader and the walk are one walk
    Given every recognised lockfile of RL-01 and RL-02
    When both read it
    Then the chains of the walk equal the chains of the reader's items

  @RL-06
  Scenario: [RL-06] a boot dependency of pnpm without an entry makes the lockfile invalid (invalid, #905)
    Given a two-document pnpm lockfile whose first document names a version in packageManagerDependencies,
      and another one in configDependencies, that has no entry in that document
    When the reader reads each of them
    Then it returns the kind "invalid"
    And the reason names document 1, the importer and the dependency without an entry

  @RL-07
  Scenario: [RL-07] boot dependencies with their entries are read (#905)
    Given a two-document pnpm lockfile whose packageManagerDependencies and configDependencies all have entries
    When the reader reads it
    Then it returns the kind "ok" and no item

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { readLockfileEffects } from '../src/check/lockfile-reader.ts';
import { lockfileChains } from '../src/check/lockfile.ts';
import {
  PNPM,
  PROJECT,
  bootLock,
  CONFIG_ENTRY,
  MANAGER_ENTRY,
} from './support/lockfile-samples.ts';
import { FOUND, CLEAN, RECOGNISED } from './support/lockfile-found.ts';
import {
  EMPTY,
  NPM_INVALID,
  PNPM_INVALID,
  YARN_INVALID,
  BOOT_GAPS,
} from './support/lockfile-invalid.ts';

/** The chains of the reader's items; a lockfile it calls invalid fails the case with its reason. */
function readerChains(file: string, source: string): readonly string[] {
  const result = readLockfileEffects(file, source);
  if (result.kind === 'invalid') throw new Error(result.reason);
  return result.items.map((item) => item.chain);
}

describe('lockfile reader that fails closed', () => {
  it.each(FOUND)(
    '[RL-01] a recognised lockfile gives each Effect package with its real name and chain (%s)',
    (_shape, file, source, items) => {
      expect(readLockfileEffects(file, source)).toEqual({
        kind: 'ok',
        items: items.map(([name, chain]) => ({ name, chain })),
      });
    },
  );

  it.each(CLEAN)(
    '[RL-02] a recognised lockfile without Effect packages gives no item (%s)',
    (_shape, file, source) => {
      expect(readLockfileEffects(file, source)).toEqual({ kind: 'ok', items: [] });
    },
  );

  it.each([...EMPTY, ...NPM_INVALID, ...PNPM_INVALID, ...YARN_INVALID])(
    '[RL-03] a text the reader cannot prove it understands is invalid (row %s, %s)',
    (_row, file, source, reason) => {
      expect(readLockfileEffects(file, source)).toEqual({ kind: 'invalid', reason });
    },
  );

  it.each(['bun.lock', 'package.json'])(
    '[RL-04] a file name the reader does not know is invalid (%s)',
    (file) => {
      expect(readLockfileEffects(file, PROJECT)).toEqual({
        kind: 'invalid',
        reason: `${file} is not a lockfile this reader knows (pnpm-lock.yaml, package-lock.json, yarn.lock)`,
      });
    },
  );

  it.each(RECOGNISED)(
    '[RL-05] the reader and the walk are one walk (%s)',
    (_shape, file, source) => {
      const chains = readerChains(file, source);
      expect(lockfileChains(file, source)).toEqual(chains);
    },
  );

  it.each(BOOT_GAPS)(
    '[RL-06] a boot dependency of pnpm without an entry makes the lockfile invalid (%s)',
    (_field, dependency, source) => {
      const reason: unknown = expect.stringMatching(
        new RegExp(
          `^document 1: importers > \\.[^\\n]* depends on ${dependency}, which has no entry in packages or snapshots$`,
        ),
      );
      expect(readLockfileEffects(PNPM, source)).toEqual({ kind: 'invalid', reason });
    },
  );

  it('[RL-07] boot dependencies with their entries are read', () => {
    expect(readLockfileEffects(PNPM, bootLock(CONFIG_ENTRY, MANAGER_ENTRY))).toEqual({
      kind: 'ok',
      items: [],
    });
  });
});
