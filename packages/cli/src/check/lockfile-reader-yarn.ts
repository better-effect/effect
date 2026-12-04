import { parseYarnBlocks, yarnDepTarget, yarnDescriptors, yarnToken } from './lockfile.ts';
import { firstProblem, OPTIONAL_DEPENDENCIES, onContent } from './lockfile-checks.ts';

const YARN_METADATA_VERSIONS: readonly string[] = ['4', '5', '6', '7', '8'];
const YARN_CLASSIC_HEADER = '# yarn lockfile v1';
const YARN_METADATA = '__metadata';
const YARN_INDENTS: readonly number[] = [0, 2, 4, 6];

// ---- yarn.lock ----

/** Where the line pass stands: the open block, its open key at indent 2, and a sub-header at 4. */
interface YarnScope {
  readonly classic: boolean;
  block: boolean;
  key: string | undefined;
  section: boolean;
  sub: boolean;
}

const isYarnDependencies = (key: string): boolean =>
  key === 'dependencies' || key === OPTIONAL_DEPENDENCIES;

/** Whether the text after a key is a value: classic `<key> <value>`, berry `<key>: <value>`. */
function hasYarnValue(rest: string, classic: boolean): boolean {
  const separated = classic ? /^\s/.test(rest) : /^:\s/.test(rest);
  const value = rest.replace(/^:?\s*/, '').trim();
  return separated && value !== '' && value !== '""' && value !== "''";
}

function yarnHeaderProblem(scope: YarnScope, body: string, line: number): string | undefined {
  if (!body.endsWith(':')) return `line ${String(line)} is not a block header: ${body}`;
  Object.assign(scope, { block: true, key: undefined, section: false, sub: false });
  const descriptors = yarnDescriptors(body);
  if (descriptors[0] === YARN_METADATA) return undefined;
  const bare = descriptors.find((descriptor) => descriptor.indexOf('@', 1) < 0);
  return bare === undefined ? undefined : `block ${bare} is not a package descriptor (name@range)`;
}

function yarnKeyProblem(scope: YarnScope, body: string, line: number): string | undefined {
  const { token, rest } = yarnToken(body);
  const section = rest.trim() === ':';
  Object.assign(scope, { key: token, section, sub: false });
  if (section) return undefined;
  if (isYarnDependencies(token)) return `line ${String(line)}: ${token} is not a section`;
  return hasYarnValue(rest, scope.classic)
    ? undefined
    : `line ${String(line)} is not a field: ${body}`;
}

function yarnEntryProblem(scope: YarnScope, body: string, line: number): string | undefined {
  const { key } = scope;
  if (key === undefined) return `line ${String(line)} has unexpected indentation`;
  if (!scope.section) {
    return `line ${String(line)} is indented under ${key}, which is not a section`;
  }
  const { token, rest } = yarnToken(body);
  const entry = token !== '' && hasYarnValue(rest, scope.classic);
  if (isYarnDependencies(key)) {
    return entry ? undefined : `line ${String(line)} is not a dependency entry: ${body}`;
  }
  scope.sub = rest.trim() === ':';
  return entry || scope.sub ? undefined : `line ${String(line)} is not a field: ${body}`;
}

function yarnIndentProblem(
  scope: YarnScope,
  body: string,
  indent: number,
  line: number,
): string | undefined {
  if (!YARN_INDENTS.includes(indent)) return `line ${String(line)} has unexpected indentation`;
  if (indent === 0) return yarnHeaderProblem(scope, body, line);
  if (!scope.block) return `line ${String(line)} is indented but belongs to no block`;
  if (indent === 2) return yarnKeyProblem(scope, body, line);
  if (indent === 4) return yarnEntryProblem(scope, body, line);
  return scope.sub ? undefined : `line ${String(line)} has unexpected indentation`;
}

const yarnLineProblem = (scope: YarnScope, raw: string, line: number): string | undefined =>
  onContent(raw, line, (body, indent) => yarnIndentProblem(scope, body, indent, line));

/** Positive evidence of the format: the classic header line, or a supported `__metadata` block. */
function yarnMetadataProblem(text: string): string | undefined {
  const metadata = parseYarnBlocks(text).find((block) => block.descriptors[0] === YARN_METADATA);
  if (metadata === undefined) return 'neither a yarn v1 header nor __metadata';
  if (metadata.version === '') return '__metadata has no version';
  if (YARN_METADATA_VERSIONS.includes(metadata.version)) return undefined;
  return `__metadata version ${metadata.version} is not supported (4 to 8)`;
}

export function yarnProblem(text: string): string | undefined {
  const lines = text.split(/\r?\n/);
  const classic = lines.some((line) => line.trim() === YARN_CLASSIC_HEADER);
  const unsupported = classic ? undefined : yarnMetadataProblem(text);
  if (unsupported !== undefined) return unsupported;
  const scope: YarnScope = { classic, block: false, key: undefined, section: false, sub: false };
  const problem = firstProblem(lines, (raw, index) => yarnLineProblem(scope, raw, index + 1));
  if (problem !== undefined) return problem;
  return firstProblem(parseYarnBlocks(text), ({ descriptors, version }) => {
    const [first = ''] = descriptors;
    return first === YARN_METADATA || version !== '' ? undefined : `block ${first} has no version`;
  });
}

export function yarnGapProblem(text: string): string | undefined {
  const blocks = parseYarnBlocks(text);
  const byDescriptor = new Map(
    blocks.flatMap(({ descriptors }) =>
      descriptors.map((descriptor) => [descriptor, descriptors[0] ?? ''] as const),
    ),
  );
  return firstProblem(blocks, ({ descriptors, deps }) => {
    const gap = deps.find((dep) => !dep.optional && yarnDepTarget(byDescriptor, dep) === undefined);
    if (gap === undefined) return undefined;
    return `block ${descriptors[0] ?? ''} depends on ${gap.name}@${gap.range}, which no block provides`;
  });
}
