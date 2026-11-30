import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import ts from 'typescript';

/** One banned word, the text that says what to write instead, and phrases that stay allowed. */
export interface BannedWord {
  readonly word: string;
  readonly fix: string;
  readonly allowedPhrases: readonly string[];
}

/** One hit of a banned word in a published file. */
export interface Finding {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly word: string;
  readonly fix: string;
  /** Expiry date of the allow-list entry that used to hide this hit. */
  readonly expired?: string;
}

export interface ScanOptions {
  /** Repository root; every reported path is relative to it. */
  readonly root: string;
  /** Today as `YYYY-MM-DD`; allow-list entries expire after this date. */
  readonly today: string;
}

/** A known hit that is tolerated until `expires` (`YYYY-MM-DD`). */
export interface AllowEntry {
  readonly file: string;
  readonly text: string;
  readonly reason: string;
  readonly expires: string;
}

/** Finding id, shared with the lint plan (§3.4 row 2). */
export const FINDING_ID = 'be/banned-word';

/** Allow-list file, relative to the scanned root. */
export const ALLOW_LIST_FILE = 'tools/scripts/banned-words-allow.json';

/** Words we do not publish (DL-51, G3 CC-08), each with its per-word exceptions. */
export const BANNED_WORDS: readonly BannedWord[] = [
  {
    word: 'adapter',
    fix: 'say airlock (inbound or outbound) or recipe',
    allowedPhrases: ['ports and adapters'],
  },
];

/** Folders holding users' code or build output; never scanned. */
export const SKIPPED_DIRECTORIES: readonly string[] = [
  'node_modules',
  'dist',
  'out-tsc',
  'coverage',
  'fixtures',
  '__fixtures__',
];

/** Doc folders whose every text file is prose. */
export const DOC_DIRECTORIES: readonly string[] = [
  'docs/migration',
  'docs/agent-guide',
  'docs/rules',
];

/** Source folder whose string texts are agent-facing docs (replacement texts of the mapping). */
export const MAPPING_DIRECTORY = 'packages/lint/src/mapping';

const SOURCE_EXTENSIONS: readonly string[] = ['.ts', '.tsx', '.mts', '.cts'];
const DOC_EXTENSIONS: readonly string[] = ['.md', '.txt', '.ts', '.tsx', '.js', '.mjs', '.json'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SCOPED_PACKAGE = /@[\w.~-]+\/[\w.~-]+/g;
/** A module specifier with the statement head that names its bindings (`import x from 'pkg'`, `require('pkg')`). */
const MODULE_SPECIFIER =
  /(?:\b(?:import|export)\b[^'"]*?\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)(['"])([^'"]+)\1/g;
const OWN_SCOPE = '@better-effect/';

class AllowListError extends Error {
  override readonly name = 'AllowListError';
}

interface Hit {
  readonly file: string;
  readonly line: number;
  readonly word: BannedWord;
  readonly source: string;
}

function toPosix(relative: string): string {
  return relative.split(path.sep).join('/');
}

function listFiles(root: string, directory: string, extensions: readonly string[]): string[] {
  const absolute = path.join(root, directory);
  if (!existsSync(absolute) || !statSync(absolute).isDirectory()) {
    return [];
  }
  const out: string[] = [];
  for (const entry of readdirSync(absolute, { withFileTypes: true })) {
    const relative = `${directory}/${entry.name}`;
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.includes(entry.name)) {
        out.push(...listFiles(root, relative, extensions));
      }
    } else if (extensions.some((extension) => entry.name.endsWith(extension))) {
      out.push(relative);
    }
  }
  return out.sort();
}

function packageNames(root: string): string[] {
  const packages = path.join(root, 'packages');
  if (!existsSync(packages)) {
    return [];
  }
  return readdirSync(packages, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/** Blanks out the parts of a line that may contain a banned word: allowed phrases and third-party package names. */
function maskAllowed(text: string, word: BannedWord): string {
  const blank = (part: string): string => ' '.repeat(part.length);
  let masked = text.toLowerCase();
  for (const phrase of word.allowedPhrases) {
    masked = masked.split(phrase.toLowerCase()).join(blank(phrase));
  }
  masked = masked.replace(MODULE_SPECIFIER, (whole: string, _quote: string, specifier: string) =>
    specifier.startsWith('.') || specifier.startsWith(OWN_SCOPE) ? whole : blank(whole),
  );
  return masked.replace(SCOPED_PACKAGE, (name: string) =>
    name.startsWith(OWN_SCOPE) ? name : blank(name),
  );
}

function proseHits(file: string, lines: readonly string[], firstLine: number): Hit[] {
  const hits: Hit[] = [];
  lines.forEach((text, index) => {
    for (const word of BANNED_WORDS) {
      if (maskAllowed(text, word).includes(word.word.toLowerCase())) {
        hits.push({ file, line: firstLine + index, word, source: text });
      }
    }
  });
  return hits;
}

function lineOf(source: ts.SourceFile, position: number): number {
  return source.getLineAndCharacterOfPosition(position).line + 1;
}

function hasExport(node: ts.Node): boolean {
  return (
    ts.canHaveModifiers(node) &&
    (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
  );
}

function bindingNames(name: ts.BindingName): ts.Identifier[] {
  if (ts.isIdentifier(name)) {
    return [name];
  }
  return name.elements.flatMap((element) =>
    ts.isOmittedExpression(element) ? [] : bindingNames(element.name),
  );
}

/** Name nodes of the exports of one module (its public names). */
function exportedNames(source: ts.SourceFile): ts.Node[] {
  const names: ts.Node[] = [];
  for (const statement of source.statements) {
    if (ts.isExportDeclaration(statement)) {
      const clause = statement.exportClause;
      if (clause !== undefined && ts.isNamedExports(clause)) {
        names.push(...clause.elements.map((element) => element.name));
      } else if (clause !== undefined) {
        names.push(clause.name);
      }
    } else if (hasExport(statement)) {
      if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          names.push(...bindingNames(declaration.name));
        }
      } else if (
        (ts.isFunctionDeclaration(statement) ||
          ts.isClassDeclaration(statement) ||
          ts.isInterfaceDeclaration(statement) ||
          ts.isTypeAliasDeclaration(statement) ||
          ts.isEnumDeclaration(statement) ||
          ts.isModuleDeclaration(statement)) &&
        statement.name !== undefined
      ) {
        names.push(statement.name);
      }
    }
  }
  return names;
}

function sourceLines(text: string): string[] {
  return text.split(/\r?\n/);
}

function exportHits(file: string, text: string): Hit[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const lines = sourceLines(text);
  const hits: Hit[] = [];
  for (const name of exportedNames(source)) {
    const identifier = name.getText(source).toLowerCase();
    const line = lineOf(source, name.getStart(source));
    for (const word of BANNED_WORDS) {
      if (identifier.includes(word.word.toLowerCase())) {
        hits.push({ file, line, word, source: lines[line - 1] ?? '' });
      }
    }
  }
  return hits;
}

function mappingHits(file: string, text: string): Hit[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const hits: Hit[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      const start = node.getStart(source);
      hits.push(...proseHits(file, sourceLines(node.getText(source)), lineOf(source, start)));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}

function collectHits(root: string): Hit[] {
  const hits: Hit[] = [];
  const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');
  for (const name of packageNames(root)) {
    const readme = `packages/${name}/README.md`;
    if (existsSync(path.join(root, readme))) {
      hits.push(...proseHits(readme, sourceLines(read(readme)), 1));
    }
    for (const file of listFiles(root, `packages/${name}/src`, SOURCE_EXTENSIONS)) {
      hits.push(
        ...(file.startsWith(`${MAPPING_DIRECTORY}/`)
          ? mappingHits(file, read(file))
          : exportHits(file, read(file))),
      );
    }
  }
  for (const directory of DOC_DIRECTORIES) {
    for (const file of listFiles(root, directory, DOC_EXTENSIONS)) {
      hits.push(...proseHits(file, sourceLines(read(file)), 1));
    }
  }
  return hits;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parses the allow-list; every entry needs a file, the matching text, a reason and an expiry date. */
export function parseAllowList(text: string): readonly AllowEntry[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new AllowListError('invalid banned-words allow-list: not valid JSON');
  }
  if (!Array.isArray(data)) {
    throw new AllowListError('invalid banned-words allow-list: expected an array');
  }
  return data.map((entry: unknown, index: number): AllowEntry => {
    const value = (key: string): unknown => (isRecord(entry) ? entry[key] : undefined);
    const file = value('file');
    const match = value('text');
    const reason = value('reason');
    const expires = value('expires');
    if (
      typeof file !== 'string' ||
      typeof match !== 'string' ||
      match === '' ||
      typeof reason !== 'string' ||
      typeof expires !== 'string' ||
      !DATE.test(expires)
    ) {
      throw new AllowListError(
        `invalid banned-words allow-list: entry ${String(index)} needs file, text, reason and expires (YYYY-MM-DD)`,
      );
    }
    return { file, text: match, reason, expires };
  });
}

function readAllowList(root: string): readonly AllowEntry[] {
  const file = path.join(root, ALLOW_LIST_FILE);
  return existsSync(file) ? parseAllowList(readFileSync(file, 'utf8')) : [];
}

/** Finds every banned word in the scanned files of `root`, minus live allow-list entries. */
export function scan(options: ScanOptions): readonly Finding[] {
  const allowList = readAllowList(options.root);
  const findings: Finding[] = [];
  for (const hit of collectHits(options.root)) {
    const entry = allowList.find(
      (candidate) => candidate.file === toPosix(hit.file) && hit.source.includes(candidate.text),
    );
    if (entry !== undefined && entry.expires >= options.today) {
      continue;
    }
    const finding: Finding = {
      id: FINDING_ID,
      file: hit.file,
      line: hit.line,
      word: hit.word.word,
      fix: hit.word.fix,
    };
    findings.push(entry === undefined ? finding : { ...finding, expired: entry.expires });
  }
  return findings;
}

function formatFinding(finding: Finding): string {
  const note =
    finding.expired === undefined ? '' : ` (allow-list entry expired ${finding.expired})`;
  return `${finding.file}:${String(finding.line)}: ${finding.id} "${finding.word}": ${finding.fix}${note}`;
}

/** CLI: `node tools/scripts/banned-words.ts [--json]`; exit 0 clean, 1 findings, 2 usage or allow-list error. */
export function main(
  args: readonly string[],
  cwd: string,
  today: string = new Date().toISOString().slice(0, 10),
): Promise<number> {
  const unknown = args.filter((arg) => arg !== '--json');
  if (unknown.length > 0) {
    console.error(`unknown option: ${unknown.join(' ')}`);
    return Promise.resolve(2);
  }
  let findings: readonly Finding[];
  try {
    findings = scan({ root: cwd, today });
  } catch (error) {
    if (error instanceof AllowListError) {
      console.error(error.message);
      return Promise.resolve(2);
    }
    throw error;
  }
  if (args.includes('--json')) {
    console.log(JSON.stringify(findings));
  } else {
    for (const finding of findings) {
      console.error(formatFinding(finding));
    }
    console.log(`banned words: ${String(findings.length)} findings`);
  }
  return Promise.resolve(findings.length > 0 ? 1 : 0);
}

if (argv[1] === import.meta.filename) {
  process.exitCode = await main(argv.slice(2), process.cwd());
}
