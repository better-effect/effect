/*
@tools @ci
Feature: lint:api reads Node-typed public positions as their types
  The shared reader of the CI API check builds one TypeScript program over every published entry. A public
  position typed with a Node name is read as that type and not as "any". Neither the folder the check is run
  from nor what the checked root has installed makes a difference. This is repository tooling with no
  upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  "The diagnostics" of a public API are the global and the semantic diagnostics of its program; option
  diagnostics are not part of them. "The Node fixture" is a temporary root without a node_modules folder,
  holding the repository's tsconfig.base.json and one package "demo" whose src/index.ts is
    """
    import type { Readable } from 'node:stream';
    export declare function raw(): Buffer;
    export declare function pipe(input: Readable): Readable;
    export function pad(chunk = Buffer.alloc(0)): void {
      void chunk;
    }
    """

  Scenario: [NT-01] the program over the repository has no diagnostic (valid)
    Given the repository
    When the public API of its published entries is read
    Then the diagnostics are an empty list, and a failure shows the file, code and message of each

  Scenario: [NT-02] a written Node type is read as that type (valid)
    Given the Node fixture
    When its public API is read
    Then the checker gives "raw" a return type named "Buffer" and "pipe" a return type named "Readable"
    And neither of the two is "any"
    And the diagnostics are an empty list

  Scenario: [NT-03] a parameter inferred from a Node value keeps its type (invalid)
    Given the Node fixture
    When its public API is read
    Then the signature "pad" has exactly one parameter, and the text of its type starts with "Buffer"

  Scenario: [NT-04] a root outside the repository is read the same way (exceptional)
    Given the Node fixture
    When a separate Node process whose working directory is that root reads its public API
    Then the type text of the parameter of "pad" starts with "Buffer"
    And the diagnostics are an empty list

Unit tests are generated from this BDD description.
*/

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { execPath } from 'node:process';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { publicEntries, readPublicApi } from '../lint-api.ts';
import type { PublicApi } from '../lint-api.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const READER_URL = pathToFileURL(path.resolve(import.meta.dirname, '../lint-api.ts')).href;
// Each case builds a TypeScript program; the default timeout is too short on a loaded runner.
const CHECK_TIMEOUT_MS = 60_000;
const BUFFER_TYPE = /^Buffer\b/;
const NODE_SOURCE = [
  "import type { Readable } from 'node:stream';",
  'export declare function raw(): Buffer;',
  'export declare function pipe(input: Readable): Readable;',
  'export function pad(chunk = Buffer.alloc(0)): void {',
  '  void chunk;',
  '}',
  '',
].join('\n');

function nodeFixture(): string {
  return createFixtureRoot({ demo: NODE_SOURCE });
}

function readApi(root: string): PublicApi {
  return readPublicApi(root, publicEntries(root));
}

function diagnosticsOf({ root, program }: PublicApi): readonly string[] {
  return [...program.getGlobalDiagnostics(), ...program.getSemanticDiagnostics()].map(
    ({ file, code, messageText }) => {
      const where = file === undefined ? '(global)' : path.relative(root, file.fileName);
      return `${where} TS${String(code)} ${ts.flattenDiagnosticMessageText(messageText, '\n')}`;
    },
  );
}

/** What the checker says the function declared under `name` in the one entry returns. */
function returnOf(api: PublicApi, name: string) {
  const checker = api.program.getTypeChecker();
  const declarations = api.entries.flatMap(
    (entry) =>
      api.program.getSourceFile(entry.file)?.statements.filter(ts.isFunctionDeclaration) ?? [],
  );
  const declaration = declarations.find((node) => node.name?.text === name);
  if (declaration === undefined) throw new Error(`the fixture declares no function "${name}"`);
  const signature = checker.getSignatureFromDeclaration(declaration);
  if (signature === undefined) throw new Error(`the checker has no signature for "${name}"`);
  const returned = checker.getReturnTypeOfSignature(signature);
  return {
    typeName: returned.getSymbol()?.name,
    isAny: (returned.flags & ts.TypeFlags.Any) !== 0,
  };
}

function parameterTypes(api: PublicApi, name: string): readonly string[] {
  return api.signatures
    .filter((signature) => signature.name === name)
    .flatMap((signature) => signature.parameters.map((parameter) => parameter.typeText));
}

/** The script of the child process: it reads the root it is started in and prints one JSON object. */
const CHILD_SCRIPT = `
import { cwd, stdout } from 'node:process';
import { publicEntries, readPublicApi } from ${JSON.stringify(READER_URL)};
const api = readPublicApi(cwd(), publicEntries(cwd()));
const diagnostics = [...api.program.getGlobalDiagnostics(), ...api.program.getSemanticDiagnostics()];
const pad = api.signatures.find((signature) => signature.name === 'pad');
stdout.write(JSON.stringify({ typeText: pad?.parameters[0]?.typeText, codes: diagnostics.map((diagnostic) => diagnostic.code) }));
`;

function readFromInside(root: string): unknown {
  const output = execFileSync(execPath, ['--input-type=module', '--eval', CHILD_SCRIPT], {
    cwd: root,
    encoding: 'utf8',
  });
  return JSON.parse(output);
}

function field(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

afterEach(removeFixtureRoots);

describe('lint:api Node types', () => {
  it(
    '[NT-01] the program over the repository has no diagnostic (valid)',
    () => {
      expect(diagnosticsOf(readApi(REPO_ROOT))).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NT-02] a written Node type is read as that type (valid)',
    () => {
      const api = readApi(nodeFixture());
      expect(returnOf(api, 'raw')).toEqual({ typeName: 'Buffer', isAny: false });
      expect(returnOf(api, 'pipe')).toEqual({ typeName: 'Readable', isAny: false });
      expect(diagnosticsOf(api)).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NT-03] a parameter inferred from a Node value keeps its type (invalid)',
    () => {
      const types = parameterTypes(readApi(nodeFixture()), 'pad');
      expect(types).toHaveLength(1);
      expect(types[0]).toMatch(BUFFER_TYPE);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NT-04] a root outside the repository is read the same way (exceptional)',
    () => {
      const report = readFromInside(nodeFixture());
      expect(String(field(report, 'typeText'))).toMatch(BUFFER_TYPE);
      expect(field(report, 'codes')).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );
});
