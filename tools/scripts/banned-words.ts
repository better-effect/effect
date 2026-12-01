import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import ts from 'typescript';

/** One banned word, the text that says what to write instead, and phrases that stay allowed. */
export interface BannedWord {
  readonly word: string;
  readonly fix: string;
  readonly allowedPhrases: readonly string[];
  /** The word is accepted only as the `scope` exit option (code) or inside a code span that calls `scope(` (prose). */
  readonly scopeOptionOnly?: true;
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

/** `onExit` names only the exit mode of `scope`; the process-main callback is `onShutdown` (DL-55, PC-119). */
const ON_EXIT: BannedWord = {
  word: 'onExit',
  fix: 'onExit is only the exit mode option of scope(fn, { onExit }); use onShutdown for a process-main callback',
  allowedPhrases: [],
  scopeOptionOnly: true,
};

/** Words we do not publish (DL-51, G3 CC-08, DL-55), each with its per-word exceptions. */
export const BANNED_WORDS: readonly BannedWord[] = [
  {
    word: 'adapter',
    fix: 'say airlock (inbound or outbound) or recipe',
    allowedPhrases: ['ports and adapters'],
  },
  ON_EXIT,
];

/** Words that are banned wherever they appear; the others have a context rule. */
const PLAIN_WORDS: readonly BannedWord[] = BANNED_WORDS.filter((word) => !word.scopeOptionOnly);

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

/**
 * Generated pages whose wording is the Drive master's (per-export pages built from the mirrored
 * conversion bundles, which quote Effect names such as ChatAdapter); docs/architecture is not scanned either.
 * The words are fixed in the Drive document, then the pages are regenerated.
 */
export const GENERATED_FROM_DRIVE: readonly string[] = ['docs/migration/exports'];

/** Source folder whose string texts are agent-facing docs (replacement texts of the mapping). */
export const MAPPING_DIRECTORY = 'packages/lint/src/mapping';

const SOURCE_EXTENSIONS: readonly string[] = ['.ts', '.tsx', '.mts', '.cts'];
const DOC_EXTENSIONS: readonly string[] = ['.md', '.txt', '.ts', '.tsx', '.js', '.mjs', '.json'];
const DOC_CODE_EXTENSIONS: readonly string[] = ['.ts', '.tsx', '.js', '.mjs'];
const CODE_FENCE_LANGUAGES: readonly string[] = [
  'ts',
  'tsx',
  'typescript',
  'js',
  'jsx',
  'javascript',
  'mts',
];
const MAPPING_DATA_KEYS: readonly string[] = ['member', 'from'];
const CODE_SPAN = /(`+)(.+?)\1/g;
const SCOPE_CALL = 'scope(';
/** The word as a whole name, not inside a longer one (`missingOnExit`), and not the Effect member `Effect.onExit`. */
const ON_EXIT_NAME = /(?<![\w$])(?<!Effect\.)onExit(?![\w$])/gi;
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
      if (!SKIPPED_DIRECTORIES.includes(entry.name) && !GENERATED_FROM_DRIVE.includes(relative)) {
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
    for (const word of PLAIN_WORDS) {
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

/** Names of an `export { a, b as c }` or `export * as ns from` declaration. */
function exportDeclarationNames(statement: ts.ExportDeclaration): ts.Node[] {
  const clause = statement.exportClause;
  if (clause === undefined) {
    return [];
  }
  return ts.isNamedExports(clause) ? clause.elements.map((element) => element.name) : [clause.name];
}

/** Name of an exported function, class, interface, type alias, enum or namespace. */
function declarationNameOf(statement: ts.Statement): ts.Node | undefined {
  return ts.isFunctionDeclaration(statement) ||
    ts.isClassDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement) ||
    ts.isEnumDeclaration(statement) ||
    ts.isModuleDeclaration(statement)
    ? statement.name
    : undefined;
}

/** Names of one statement with the `export` modifier. */
function exportedStatementNames(statement: ts.Statement): ts.Node[] {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.flatMap((declaration) =>
      bindingNames(declaration.name),
    );
  }
  const name = declarationNameOf(statement);
  return name === undefined ? [] : [name];
}

function statementExportNames(statement: ts.Statement): ts.Node[] {
  if (ts.isExportDeclaration(statement)) {
    return exportDeclarationNames(statement);
  }
  return hasExport(statement) ? exportedStatementNames(statement) : [];
}

/** Name nodes of the exports of one module (its public names). */
function exportedNames(source: ts.SourceFile): ts.Node[] {
  return source.statements.flatMap(statementExportNames);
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
    for (const word of PLAIN_WORDS) {
      if (identifier.includes(word.word.toLowerCase())) {
        hits.push({ file, line, word, source: lines[line - 1] ?? '' });
      }
    }
  }
  return hits;
}

const ON_EXIT_LOWER = ON_EXIT.word.toLowerCase();

function onExitHit(file: string, line: number, source: string): Hit {
  return { file, line, word: ON_EXIT, source };
}

/** Declarations and members whose `name` can be spelled `onExit`. */
function hasDeclaredName(node: ts.Node): node is ts.Node & { readonly name: ts.Node } {
  return NAMED_DECLARATION_GUARDS.some((guard) => guard(node));
}

const NAMED_DECLARATION_GUARDS: readonly ((node: ts.Node) => boolean)[] = [
  ts.isPropertySignature,
  ts.isPropertyDeclaration,
  ts.isMethodSignature,
  ts.isMethodDeclaration,
  ts.isPropertyAssignment,
  ts.isShorthandPropertyAssignment,
  ts.isParameter,
  ts.isVariableDeclaration,
  ts.isFunctionDeclaration,
  ts.isClassDeclaration,
  ts.isInterfaceDeclaration,
  ts.isTypeAliasDeclaration,
  ts.isEnumMember,
  ts.isGetAccessorDeclaration,
  ts.isSetAccessorDeclaration,
  ts.isExportSpecifier,
];

/** Name node of a declaration or object member, when the node has one that can be spelled `onExit`. */
function declaredName(node: ts.Node): ts.Node | undefined {
  return hasDeclaredName(node) ? node.name : undefined;
}

function isScopeOptionsMember(node: ts.Node): boolean {
  if (!ts.isPropertySignature(node) && !ts.isMethodSignature(node)) {
    return false;
  }
  const owner = node.parent;
  if (ts.isInterfaceDeclaration(owner)) {
    return owner.name.text === 'ScopeOptions';
  }
  return (
    ts.isTypeLiteralNode(owner) &&
    ts.isTypeAliasDeclaration(owner.parent) &&
    owner.parent.name.text === 'ScopeOptions'
  );
}

function isScopeCallOptions(node: ts.Node): boolean {
  if (!ts.isPropertyAssignment(node) && !ts.isShorthandPropertyAssignment(node)) {
    return false;
  }
  const literal = node.parent;
  const call = literal.parent;
  if (!ts.isCallExpression(call) || call.arguments[1] !== literal) {
    return false;
  }
  const callee = call.expression;
  return (
    (ts.isIdentifier(callee) && callee.text === 'scope') ||
    (ts.isPropertyAccessExpression(callee) && callee.name.text === 'scope')
  );
}

/** `onExit` declared or used as a member key in code, outside the two accepted places. */
function onExitCodeHits(file: string, text: string, firstLine: number): Hit[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const lines = sourceLines(text);
  const hits: Hit[] = [];
  const visit = (node: ts.Node): void => {
    const name = declaredName(node);
    if (
      name !== undefined &&
      (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) &&
      name.text.toLowerCase() === ON_EXIT_LOWER &&
      !isScopeOptionsMember(node) &&
      !isScopeCallOptions(node)
    ) {
      const line = lineOf(source, name.getStart(source));
      hits.push(onExitHit(file, firstLine + line - 1, lines[line - 1] ?? ''));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}

/** True when the character at `index` lies inside a code span of the line that calls `scope(`. */
function inScopeSpan(text: string, index: number): boolean {
  for (const match of text.matchAll(CODE_SPAN)) {
    const start = match.index;
    if (
      index >= start &&
      index < start + match[0].length &&
      (match[2] ?? '').includes(SCOPE_CALL)
    ) {
      return true;
    }
  }
  return false;
}

function onExitProseLine(text: string): boolean {
  return [...text.matchAll(ON_EXIT_NAME)].some((match) => !inScopeSpan(text, match.index));
}

const FENCE_MARKER = /^(```+|~~~+)(.*)$/;

/** A fence line closes the open fence when it repeats the marker and carries no info string. */
function closesFence(open: string, trimmed: string, marker: RegExpExecArray | null): boolean {
  return marker !== null && trimmed.startsWith(open) && (marker[2] ?? '').trim() === '';
}

function openFence(
  marker: RegExpExecArray,
  start: number,
): { readonly marker: string; readonly language: string; readonly start: number } {
  const language = (marker[2] ?? '').trim().split(/\s+/)[0] ?? '';
  return {
    marker: (marker[1] ?? '').slice(0, 3),
    language: language.toLowerCase(),
    start,
  };
}

/** `onExit` in prose lines: accepted only inside a code span that calls `scope(`; fenced blocks are judged as a whole. */
function onExitProseHits(file: string, lines: readonly string[], firstLine: number): Hit[] {
  const hits: Hit[] = [];
  let fence:
    | { readonly marker: string; readonly language: string; readonly start: number }
    | undefined;
  const closeFence = (end: number): void => {
    const open = fence;
    if (open === undefined) {
      return;
    }
    const body = lines.slice(open.start + 1, end);
    if (CODE_FENCE_LANGUAGES.includes(open.language)) {
      hits.push(...onExitCodeHits(file, body.join('\n'), firstLine + open.start + 1));
    } else if (!body.some((row) => row.includes(SCOPE_CALL))) {
      body.forEach((row, offset) => {
        if (onExitProseLine(row)) {
          hits.push(onExitHit(file, firstLine + open.start + 1 + offset, row));
        }
      });
    }
    fence = undefined;
  };
  lines.forEach((text, index) => {
    const marker = FENCE_MARKER.exec(text.trimStart());
    if (fence !== undefined) {
      if (closesFence(fence.marker, text.trimStart(), marker)) {
        closeFence(index);
      }
    } else if (marker !== null) {
      fence = openFence(marker, index);
    } else if (onExitProseLine(text)) {
      hits.push(onExitHit(file, firstLine + index, text));
    }
  });
  closeFence(lines.length);
  return hits;
}

/** The one place a bare `onExit` string is data: the Effect member name of a mapping entry. */
function isMappingDataKey(node: ts.Node): boolean {
  return (
    ts.isStringLiteral(node) &&
    node.text === ON_EXIT.word &&
    ts.isPropertyAssignment(node.parent) &&
    node.parent.initializer === node &&
    ts.isIdentifier(node.parent.name) &&
    MAPPING_DATA_KEYS.includes(node.parent.name.text)
  );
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
      const lines = sourceLines(node.getText(source));
      hits.push(...proseHits(file, lines, lineOf(source, start)));
      if (!isMappingDataKey(node)) {
        hits.push(...onExitProseHits(file, lines, lineOf(source, start)));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...hits, ...onExitCodeHits(file, text, 1)];
}

function collectHits(root: string): Hit[] {
  const hits: Hit[] = [];
  const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');
  for (const name of packageNames(root)) {
    const readme = `packages/${name}/README.md`;
    if (existsSync(path.join(root, readme))) {
      const lines = sourceLines(read(readme));
      hits.push(...proseHits(readme, lines, 1), ...onExitProseHits(readme, lines, 1));
    }
    for (const file of listFiles(root, `packages/${name}/src`, SOURCE_EXTENSIONS)) {
      hits.push(
        ...(file.startsWith(`${MAPPING_DIRECTORY}/`)
          ? mappingHits(file, read(file))
          : [...exportHits(file, read(file)), ...onExitCodeHits(file, read(file), 1)]),
      );
    }
  }
  for (const directory of DOC_DIRECTORIES) {
    for (const file of listFiles(root, directory, DOC_EXTENSIONS)) {
      const lines = sourceLines(read(file));
      hits.push(...proseHits(file, lines, 1));
      hits.push(
        ...(DOC_CODE_EXTENSIONS.some((extension) => file.endsWith(extension))
          ? onExitCodeHits(file, read(file), 1)
          : onExitProseHits(file, lines, 1)),
      );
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
