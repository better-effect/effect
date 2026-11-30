import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';

export type RowKind = 'spec' | 'open' | 'na';

export interface LedgerRow {
  readonly id: string;
  readonly kind: RowKind;
}

/** Raised for a malformed row line; `location` is `file:line`. */
export class RowParseError extends Error {
  readonly location: string;

  constructor(message: string, location: string) {
    super(message);
    this.location = location;
  }
}

/** Pattern every ledger id must match. */
export const LEDGER_ID_PATTERN = /^B-[A-Za-z0-9-]+$/;

function isRowKind(value: unknown): value is RowKind {
  return value === 'spec' || value === 'open' || value === 'na';
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseRows(text: string, file: string): readonly LedgerRow[] {
  const rows: LedgerRow[] = [];
  text.split('\n').forEach((raw, index) => {
    if (raw.trim() === '') {
      return;
    }
    const location = `${file}:${String(index + 1)}`;
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      throw new RowParseError(`${location}: invalid JSON`, location);
    }
    const id = isRecord(value) ? value['id'] : undefined;
    const kind = isRecord(value) ? value['kind'] : undefined;
    if (typeof id !== 'string' || !LEDGER_ID_PATTERN.test(id) || !isRowKind(kind)) {
      throw new RowParseError(`${location}: row needs a valid "id" and "kind"`, location);
    }
    rows.push({ id, kind });
  });
  return rows;
}

/** Bracket form `[B-...]` only, de-duplicated, in order of appearance. */
export function scanSpecIds(text: string): readonly string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/\[(B-[A-Za-z0-9-]+)\]/g)) {
    const id = match[1];
    if (id !== undefined) {
      found.add(id);
    }
  }
  return [...found];
}

export interface PackageCoverage {
  readonly name: string;
  readonly enforced: boolean;
  readonly spec: number;
  readonly covered: number;
  readonly allowed: number;
  readonly uncovered: readonly string[];
  readonly open: number;
  readonly na: number;
}

export interface CoverageInput {
  readonly rowsByPackage: ReadonlyMap<string, readonly LedgerRow[]>;
  readonly specIds: ReadonlySet<string>;
  readonly allowed: ReadonlySet<string>;
  readonly enforced: ReadonlySet<string>;
}

export function computeCoverage(input: CoverageInput): readonly PackageCoverage[] {
  const result: PackageCoverage[] = [];
  for (const [name, rows] of input.rowsByPackage) {
    let spec = 0;
    let covered = 0;
    let allowed = 0;
    let open = 0;
    let na = 0;
    const uncovered: string[] = [];
    for (const row of rows) {
      if (row.kind === 'open') {
        open++;
      } else if (row.kind === 'na') {
        na++;
      } else {
        spec++;
        if (input.specIds.has(row.id)) {
          covered++;
        } else if (input.allowed.has(row.id)) {
          allowed++;
        } else {
          uncovered.push(row.id);
        }
      }
    }
    result.push({
      name,
      enforced: input.enforced.has(name),
      spec,
      covered,
      allowed,
      uncovered,
      open,
      na,
    });
  }
  return result.sort((a, b) => a.name.localeCompare(b.name));
}

/** Defaults, relative to the working directory. */
export const DEFAULT_ROWS_DIR = 'ai-plans/rows';
export const DEFAULT_LEDGER = 'docs/architecture/phase2/behaviour-ledger-all.jsonl';
export const DEFAULT_ALLOW_FILE = 'docs/architecture/phase2/out-of-scope.json';
export const DEFAULT_ENFORCED_FILE = 'tools/scripts/coverage-enforced.json';
export const DEFAULT_PACKAGES_ROOT = 'packages';

/** Row files with this prefix are deliberately not built. */
export const OUT_OF_SCOPE_PREFIX = 'out-of-scope-';

interface Options {
  readonly rows: string;
  readonly ledger: string;
  readonly allow: string;
  readonly enforced: string;
  readonly packagesRoot: string;
  readonly json: boolean;
}

function parseArgs(args: readonly string[]): Options | string {
  const values = new Map<string, string>([
    ['--rows', DEFAULT_ROWS_DIR],
    ['--ledger', DEFAULT_LEDGER],
    ['--allow', DEFAULT_ALLOW_FILE],
    ['--enforced', DEFAULT_ENFORCED_FILE],
    ['--packages-root', DEFAULT_PACKAGES_ROOT],
  ]);
  let json = false;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? '';
    if (arg === '--json') {
      json = true;
    } else if (values.has(arg)) {
      const value = args[index + 1];
      if (value === undefined) {
        return `missing value for ${arg}`;
      }
      values.set(arg, value);
      index++;
    } else {
      return `unknown argument: ${arg}`;
    }
  }
  return {
    rows: values.get('--rows') ?? DEFAULT_ROWS_DIR,
    ledger: values.get('--ledger') ?? DEFAULT_LEDGER,
    allow: values.get('--allow') ?? DEFAULT_ALLOW_FILE,
    enforced: values.get('--enforced') ?? DEFAULT_ENFORCED_FILE,
    packagesRoot: values.get('--packages-root') ?? DEFAULT_PACKAGES_ROOT,
    json,
  };
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Entries of `key` in the JSON file, mapped by `pick`; undefined entries make it invalid. */
function readList(
  file: string,
  key: string,
  pick: (entry: unknown) => string | undefined,
): string[] {
  if (!existsSync(file)) {
    return [];
  }
  const data = readJson(file);
  const list = isRecord(data) ? data[key] : undefined;
  if (!Array.isArray(list)) {
    throw new Error(`${file}: expected a "${key}" array`);
  }
  return (list as readonly unknown[]).map((entry) => {
    const picked = pick(entry);
    if (picked === undefined) {
      throw new Error(`${file}: invalid entry in "${key}"`);
    }
    return picked;
  });
}

function findSpecFiles(dir: string, out: string[]): void {
  if (!existsSync(dir)) {
    return;
  }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      findSpecFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.spec.ts')) {
      out.push(full);
    }
  }
}

function discoverSpecFiles(packagesRoot: string): readonly string[] {
  const files: string[] = [];
  if (!existsSync(packagesRoot)) {
    return files;
  }
  for (const entry of readdirSync(packagesRoot, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      findSpecFiles(path.join(packagesRoot, entry.name, 'test'), files);
    }
  }
  return files.sort();
}

function formatPackage(item: PackageCoverage): string[] {
  const pending = !item.enforced && item.uncovered.length > 0 ? ' (pending)' : '';
  const lines = [
    `${item.name}: ${String(item.covered)}/${String(item.spec)} spec rows covered${pending}, ${String(item.allowed)} allowed, ${String(item.open)} open, ${String(item.na)} na`,
  ];
  for (const id of item.enforced ? item.uncovered : []) {
    lines.push(`  ${id}`);
  }
  return lines;
}

export function main(args: readonly string[], cwd: string): Promise<number> {
  const options = parseArgs(args);
  if (typeof options === 'string') {
    console.error(options);
    return Promise.resolve(2);
  }
  const resolve = (target: string): string => path.resolve(cwd, target);
  const display = (target: string): string => path.relative(cwd, resolve(target));
  try {
    const ledgerIds = new Set(
      parseRows(readFileSync(resolve(options.ledger), 'utf8'), display(options.ledger)).map(
        (row) => row.id,
      ),
    );
    const allowed = new Set(
      readList(resolve(options.allow), 'rows', (entry) =>
        isRecord(entry) && typeof entry['id'] === 'string' ? entry['id'] : undefined,
      ),
    );
    const enforced = new Set(
      readList(resolve(options.enforced), 'packages', (entry) =>
        typeof entry === 'string' ? entry : undefined,
      ),
    );
    const errors: string[] = [];
    for (const id of allowed) {
      if (!ledgerIds.has(id)) {
        errors.push(`unknown ledger id ${id} in allow-list`);
      }
    }
    const specIds = new Set<string>();
    for (const file of discoverSpecFiles(resolve(options.packagesRoot))) {
      for (const id of scanSpecIds(readFileSync(file, 'utf8'))) {
        specIds.add(id);
        if (!ledgerIds.has(id)) {
          errors.push(`unknown ledger id ${id} in ${path.relative(cwd, file)}`);
        }
      }
    }
    const rowsByPackage = new Map<string, readonly LedgerRow[]>();
    const rowsDir = resolve(options.rows);
    if (existsSync(rowsDir)) {
      for (const name of readdirSync(rowsDir).sort()) {
        if (name.endsWith('.jsonl') && !name.startsWith(OUT_OF_SCOPE_PREFIX)) {
          const file = path.join(rowsDir, name);
          rowsByPackage.set(
            name.slice(0, -'.jsonl'.length),
            parseRows(readFileSync(file, 'utf8'), path.relative(cwd, file)),
          );
        }
      }
    } else {
      console.warn(`warning: rows not found at ${options.rows}; coverage skipped`);
    }
    const coverage = computeCoverage({ rowsByPackage, specIds, allowed, enforced });
    for (const item of coverage) {
      if (item.enforced && item.uncovered.length > 0) {
        errors.push(`${item.name}: ${String(item.uncovered.length)} uncovered spec rows`);
      }
    }
    if (options.json) {
      console.log(
        JSON.stringify(errors.length > 0 ? { packages: coverage, errors } : { packages: coverage }),
      );
    } else {
      for (const item of coverage) {
        for (const line of formatPackage(item)) {
          console.log(line);
        }
      }
      for (const message of errors) {
        console.error(message);
      }
    }
    return Promise.resolve(errors.length > 0 ? 1 : 0);
  } catch (error) {
    if (error instanceof RowParseError) {
      console.error(error.message);
    } else {
      console.error(error instanceof Error ? error.message : String(error));
    }
    return Promise.resolve(2);
  }
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
