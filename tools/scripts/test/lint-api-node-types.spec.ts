import { ok } from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { execPath } from 'node:process';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { isRecord } from '@better-effect/kernel/guards';
import { SOURCE_CONDITION } from '@better-effect/tools-lint-api';
import type { PublicApi } from '@better-effect/tools-lint-api';
import { apiOk } from './support/lint-api-entries.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from './support/lint-api-sources.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const READER_URL = pathToFileURL(
  path.resolve(import.meta.dirname, '../../../packages/tools/lint-api/src/index.ts'),
).href;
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
  return apiOk(root, SOURCES);
}

function diagnosticsOf({ root, program }: PublicApi): readonly string[] {
  return [...program.getGlobalDiagnostics(), ...program.getSemanticDiagnostics()].map(
    ({ file, code, messageText }) => {
      const where = file === undefined ? '(global)' : path.relative(root, file.fileName);
      return `${where} TS${String(code)} ${ts.flattenDiagnosticMessageText(messageText, '\n')}`;
    },
  );
}

function returnOf(api: PublicApi, name: string) {
  const checker = api.program.getTypeChecker();
  const declarations = api.entries.flatMap(
    (entry) =>
      api.program.getSourceFile(entry.file)?.statements.filter(ts.isFunctionDeclaration) ?? [],
  );
  const declaration = declarations.find((node) => node.name?.text === name);
  ok(declaration !== undefined, `the fixture declares no function "${name}"`);
  const signature = checker.getSignatureFromDeclaration(declaration);
  ok(signature !== undefined, `the checker has no signature for "${name}"`);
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

const CHILD_SCRIPT = `
import { cwd, stdout } from 'node:process';
import { publicEntries, readPublicApi } from ${JSON.stringify(READER_URL)};
const repository = { root: cwd(), packages: 'packages' };
const entries = publicEntries(repository);
const api = entries.kind === 'ok' ? readPublicApi(repository, entries.value) : entries;
if (api.kind !== 'ok') throw new Error('the API check failed');
const diagnostics = [...api.value.program.getGlobalDiagnostics(), ...api.value.program.getSemanticDiagnostics()];
const pad = api.value.signatures.find((signature) => signature.name === 'pad');
stdout.write(JSON.stringify({ typeText: pad?.parameters[0]?.typeText, codes: diagnostics.map((diagnostic) => diagnostic.code) }));
`;

function readFromInside(root: string): unknown {
  const output = execFileSync(
    execPath,
    [`--conditions=${SOURCE_CONDITION}`, '--input-type=module', '--eval', CHILD_SCRIPT],
    { cwd: root, encoding: 'utf8' },
  );
  return JSON.parse(output);
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

afterEach(removeFixtureRoots);

describe('lint:api Node types', () => {
  it(
    '[NT-01] the program over the repository has no diagnostic (valid)',
    () => {
      expect(diagnosticsOf(readApi(REPO_ROOT))).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NT-02] a written Node type is read as that type (valid)',
    () => {
      const api = readApi(nodeFixture());
      expect(returnOf(api, 'raw')).toStrictEqual({ typeName: 'Buffer', isAny: false });
      expect(returnOf(api, 'pipe')).toStrictEqual({ typeName: 'Readable', isAny: false });
      expect(diagnosticsOf(api)).toStrictEqual([]);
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
      expect(field(report, 'codes')).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );
});
