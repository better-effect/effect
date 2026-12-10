import path from 'node:path';
import { argv } from 'node:process';
import { pathToFileURL } from 'node:url';
import { err, ok, op, run, unreachable } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { isRecord } from '@better-effect/kernel/guards';
import { ExportMigrationError } from './export-migration-error.ts';
import { findingsOf } from './export-paths-model.ts';
import type { Finding, FindingKind, MappingFacts } from './export-paths-model.ts';
import { readBundles } from './render-export-migration.ts';
import { parseBundles } from './render-export-parse.ts';
import type { ModuleDoc } from './render-export-parse.ts';

export const MAPPING_FILE = 'packages/lint/src/mapping.ts';
export const STRICT_FLAG = '--strict';
export const LIST_FLAG = '--list';
export const ROOT_FLAG = '--root';
export const KINDS: readonly FindingKind[] = Object.freeze(['undecided', 'ambiguous', 'no-path']);
export const DEFAULT_LISTED: readonly FindingKind[] = Object.freeze(['undecided', 'ambiguous']);
const EXIT_OK = 0;
const EXIT_FINDINGS = 1;
const EXIT_ERROR = 2;

const failure = (message: string): Result<never, ExportMigrationError> =>
  err(new ExportMigrationError({ message }));

async function loadMapping(
  root: string,
): Promise<Result<ReadonlyMap<string, MappingFacts>, ExportMigrationError>> {
  const loaded: unknown = await import(pathToFileURL(path.join(root, MAPPING_FILE)).href);
  const table = isRecord(loaded) ? loaded['MAPPING'] : undefined;
  if (!Array.isArray(table)) return failure(`${MAPPING_FILE} does not export an array "MAPPING"`);
  const rows = new Map<string, MappingFacts>();
  for (const entry of table) {
    if (isRecord(entry) && typeof entry['key'] === 'string' && typeof entry['fix'] === 'string') {
      rows.set(entry['key'], { key: entry['key'], fix: entry['fix'] });
    }
  }
  return ok(rows);
}

function summaryLines(findings: readonly Finding[], total: number): readonly string[] {
  const byKind = KINDS.map(
    (kind) => `${kind} ${String(findings.filter((found) => found.kind === kind).length)}`,
  );
  return [
    `export-paths: ${String(findings.length)} of ${String(total)} Effect export rows have no single automatic path (${byKind.join(', ')})`,
  ];
}

function listedKinds(args: readonly string[]): readonly FindingKind[] {
  const at = args.indexOf(LIST_FLAG);
  const wanted = at === -1 ? undefined : args[at + 1];
  return KINDS.filter((kind) => kind === wanted).length === 0
    ? DEFAULT_LISTED
    : KINDS.filter((kind) => kind === wanted);
}

const lineOf = (found: Finding): string =>
  `export-paths: ${found.kind} ${found.module} ${found.name} (${found.disposition}): ${found.detail}`;

interface Report {
  readonly lines: readonly string[];
  readonly code: number;
}

function reportOf(args: readonly string[], findings: readonly Finding[], total: number): Report {
  const kinds = listedKinds(args);
  const lines = [
    ...summaryLines(findings, total),
    ...findings.filter((found) => kinds.includes(found.kind)).map(lineOf),
  ];
  const code = args.includes(STRICT_FLAG) && findings.length > 0 ? EXIT_FINDINGS : EXIT_OK;
  return { lines, code };
}

async function load(
  root: string,
): Promise<
  Result<readonly [readonly ModuleDoc[], ReadonlyMap<string, MappingFacts>], ExportMigrationError>
> {
  const bundles = readBundles(root);
  if (bundles.kind !== 'ok') return bundles;
  const docs = parseBundles(bundles.value);
  if (docs.kind !== 'ok') return docs;
  const mapping = await loadMapping(root);
  return mapping.kind === 'ok' ? ok([docs.value, mapping.value] as const) : mapping;
}

const program = (args: readonly string[], cwd: string): Op<Report, ExportMigrationError> =>
  op<{ errors: ExportMigrationError }>('export-paths')(async (ctx) => {
    const rootArg = args.indexOf(ROOT_FLAG);
    const root = rootArg === -1 ? cwd : path.resolve(cwd, args[rootArg + 1] ?? '');
    const loaded = await load(root);
    if (loaded.kind !== 'ok') {
      return loaded.kind === 'failure' ? ctx.fail(loaded.error) : unreachable(loaded.kind);
    }
    const [docs, mapping] = loaded.value;
    const total = docs.reduce((sum, doc) => sum + doc.rows.length, 0);
    return reportOf(args, findingsOf(docs, mapping), total);
  });

function describe(
  outcome: Exclude<Result<Report, ExportMigrationError>, { readonly kind: 'ok' }>,
): string {
  switch (outcome.kind) {
    case 'failure':
      return outcome.error.message;
    case 'defect':
      return outcome.defect instanceof Error ? outcome.defect.message : 'defect';
    case 'aborted':
      return 'aborted';
    default:
      return outcome satisfies never;
  }
}

export async function main(args: readonly string[], cwd: string): Promise<number> {
  const outcome = await run(program(args, cwd));
  if (outcome.kind === 'ok') {
    console.log(outcome.value.lines.join('\n'));
    return outcome.value.code;
  }
  console.error(describe(outcome));
  return EXIT_ERROR;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
