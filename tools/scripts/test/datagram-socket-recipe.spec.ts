import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { isRecordOrArray as isRecord } from '@better-effect/kernel/guards';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const PAGE = path.join(ROOT, 'docs/migration/exports/effect/socket/DatagramSocket.md');
const TSC = path.join(ROOT, 'node_modules/typescript/bin/tsc');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const CHILD_TIMEOUT_MS = 90_000;
const PROBE_TIMEOUT_MS = 200_000;
const PROBE_FILE = 'probe.ts';
const COMPILE_COMMAND = `${process.execPath} ${TSC} -p tsconfig.json`;
const RUN_COMMAND = `${process.execPath} ${SOURCE_CONDITION} ${PROBE_FILE}`;
const CLASSIFICATION_HEADING = /^### .*error classification/i;
const HEADING = /^#{1,3} /;
const OLD_IDENTIFIERS =
  /\b(?:IoKind|UdpFailure|UdpBindFailed|UdpReceiveFailed|UdpSendFailed|UdpClosed)\b/g;
const GUARD_NAME_FIRST =
  /\berror\s*(?:\?\.|\.)\s*name\s*[!=]==?\s*(['"\x60])DatagramSocket(?:Read|Write)Error\1/;
const GUARD_CLASS_FIRST =
  /(['"\x60])DatagramSocket(?:Read|Write)Error\1\s*[!=]==?\s*(?:[\w$]+\s*(?:\?\.|\.)\s*)*\berror\s*(?:\?\.|\.)\s*name\b/;
const LIFECYCLE_NAMES = Object.freeze(['DatagramSocketOpenError', 'DatagramSocketClosedError']);
const LIFECYCLE_INCLUSION = /\b(?:adds?|belongs?|declares?|includes?|lists?|puts?)\b/i;
const LIFECYCLE_CONDITION =
  /\b(?:if|when(?:ever)?|(?:for|of) an op that)\b[^.!?]*\b(?:(?:can|could|may)\s+(?:raise|fail|return|produce|report)|raises|fails)\b/i;
const LIFECYCLE_NEGATION =
  /\b(?:not|never|no|none|without|cannot|can't|isn't|aren't|doesn't|don't|may|omit\w*|exclud\w*|leaves? out|left out)\b/i;
const CELL_BORDER = /(?<!\\)\|/;
const HOST = '192.0.2.7';
const PORT = 41_234;

const ERRNO_KINDS: readonly (readonly [string, string])[] = Object.freeze([
  ['EMSGSIZE', 'MessageTooLarge'],
  ['ENETUNREACH', 'Unreachable'],
  ['EHOSTUNREACH', 'Unreachable'],
  ['ECONNREFUSED', 'ConnectionRefused'],
  ['EACCES', 'PermissionDenied'],
]);

const UNLISTED_ERRNO = 'EAGAIN';
const OPEN_ERRNO = 'EADDRINUSE';

const BARE_CAUSES: readonly (readonly [string, string])[] = Object.freeze([
  ['a plain Error', "new Error('synthetic')"],
  ['a numeric code', '{ code: 7 }'],
  ['null', 'null'],
  ['undefined', 'undefined'],
  ['a thrown string', "'synthetic'"],
]);

const PROBE_LINES: readonly string[] = Object.freeze([
  '',
  'type ProbeSame<A, B> =',
  '  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;',
  "type ProbeOptionalCode<E> = {} extends Pick<E, 'code' & keyof E> ? true : false;",
  'type ProbeKinds =',
  "  'MessageTooLarge' | 'Unreachable' | 'ConnectionRefused' | 'PermissionDenied' | 'Unknown';",
  'export const probeTypes: [',
  '  ProbeSame<DatagramSocketFailure, DatagramSocketReadError | DatagramSocketWriteError>,',
  '  ProbeSame<IoErrorKind, ProbeKinds>,',
  "  ProbeSame<DatagramSocketReadError['kind'], IoErrorKind>,",
  "  ProbeSame<DatagramSocketWriteError['kind'], IoErrorKind>,",
  '  ProbeOptionalCode<DatagramSocketOpenError>,',
  '  ProbeOptionalCode<DatagramSocketReadError>,',
  '  ProbeOptionalCode<DatagramSocketWriteError>,',
  "  ProbeSame<DatagramSocketOpenError['code'], string | undefined>,",
  "  ProbeSame<DatagramSocketReadError['code'], string | undefined>,",
  "  ProbeSame<DatagramSocketWriteError['code'], string | undefined>,",
  '] = [true, true, true, true, true, true, true, true, true, true];',
  'const probeSee = (error: Error, cause: unknown) => ({',
  '  className: error.constructor.name,',
  '  name: error.name,',
  '  isError: error instanceof Error,',
  "  keepsCause: Object.hasOwn(error, 'cause') && Reflect.get(error, 'cause') === cause,",
  "  hasOwnCode: Object.hasOwn(error, 'code'),",
  "  code: Reflect.get(error, 'code') ?? null,",
  "  kind: Reflect.get(error, 'kind') ?? null,",
  "  host: Reflect.get(error, 'host') ?? null,",
  "  port: Reflect.get(error, 'port') ?? null,",
  '});',
  'const probeAll = (cause: unknown) => ({',
  '  read: probeSee(toDatagramSocketReadError(cause), cause),',
  `  write: probeSee(toDatagramSocketWriteError(cause, { host: '${HOST}', port: ${String(PORT)} }), cause),`,
  '  open: probeSee(toDatagramSocketOpenError(cause), cause),',
  '});',
  'const probeErrno = (code: string) => probeAll(Object.assign(new Error(code), { code }));',
  'const probeClosed: Error = new DatagramSocketClosedError();',
  'console.log(',
  '  JSON.stringify({',
  `    errno: Object.fromEntries(${JSON.stringify([...ERRNO_KINDS.map(([code]) => code), UNLISTED_ERRNO, OPEN_ERRNO])}.map((code) => [code, probeErrno(code)])),`,
  `    bare: { ${BARE_CAUSES.map(([label, source]) => `${JSON.stringify(label)}: probeAll(${source})`).join(', ')} },`,
  '    closed: probeSee(probeClosed, undefined),',
  '  }),',
  ');',
  '',
]);

interface Built {
  readonly read: unknown;
  readonly write: unknown;
  readonly open: unknown;
}

interface Report {
  readonly errno: Readonly<Record<string, Built>>;
  readonly bare: Readonly<Record<string, Built>>;
  readonly closed: unknown;
}

const isBuilt = (value: unknown): value is Built =>
  isRecord(value) && 'read' in value && 'write' in value && 'open' in value;

const isBuiltGroup = (value: unknown): value is Readonly<Record<string, Built>> =>
  isRecord(value) && Object.values(value).every(isBuilt);

function reportOf(text: string): Report | undefined {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) return undefined;
  const { errno, bare, closed } = parsed;
  return isBuiltGroup(errno) && isBuiltGroup(bare) && closed !== undefined
    ? { errno, bare, closed }
    : undefined;
}

type Observed =
  | { readonly kind: 'ran'; readonly report: Report }
  | { readonly kind: 'unavailable'; readonly reason: string };

const unavailable = (reason: string): Observed => ({ kind: 'unavailable', reason });

const readPage = (): string => readFileSync(PAGE, 'utf8');

function linesUnder(page: string, heading: RegExp, end: RegExp): readonly string[] {
  const lines = page.split('\n');
  const start = lines.findIndex((line) => heading.test(line));
  if (start === -1) return [];
  const after = lines.slice(start + 1);
  const length = after.findIndex((line) => end.test(line));
  return length === -1 ? after : after.slice(0, length);
}

function classificationFences(page: string): readonly string[] {
  const body = linesUnder(page, CLASSIFICATION_HEADING, HEADING).join('\n');
  return [...body.matchAll(/^```ts(?: reference)?\n([\s\S]*?)^```$/gm)].map(
    (match) => match[1] ?? '',
  );
}

interface StepLimits {
  readonly compileMs: number;
  readonly runMs: number;
}

const STEP_LIMITS: StepLimits = Object.freeze({
  compileMs: CHILD_TIMEOUT_MS,
  runMs: CHILD_TIMEOUT_MS,
});

function runNode(cwd: string, args: readonly string[], timeout: number) {
  return spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout });
}

function writeProject(directory: string, source: string): void {
  const scope = path.join(directory, 'node_modules/@better-effect');
  mkdirSync(scope, { recursive: true });
  symlinkSync(path.join(ROOT, 'packages/core'), path.join(scope, 'core'), 'junction');
  writeFileSync(path.join(directory, 'package.json'), '{ "type": "module" }\n');
  writeFileSync(
    path.join(directory, 'tsconfig.json'),
    JSON.stringify({
      extends: path.join(ROOT, 'tsconfig.base.json'),
      compilerOptions: {
        composite: false,
        declaration: false,
        emitDeclarationOnly: false,
        noEmit: true,
        isolatedDeclarations: false,
        rewriteRelativeImportExtensions: false,
        types: ['node'],
        typeRoots: [path.join(ROOT, 'node_modules/@types')],
      },
      files: [PROBE_FILE],
    }),
  );
  writeFileSync(path.join(directory, PROBE_FILE), source);
}

type NodeChild = ReturnType<typeof runNode>;
type DetailValue = string | number | null | undefined;

const detail = (label: string, value: DetailValue): readonly string[] =>
  value === null || value === undefined || value === '' ? [] : [`${label}: ${String(value)}`];

function stepFailure(what: string, args: readonly string[], child: NodeChild): string | undefined {
  if (child.error === undefined && child.status === 0) return undefined;
  return [
    what,
    `command: ${[process.execPath, ...args].join(' ')}`,
    ...detail('error', child.error?.message),
    ...detail('signal', child.signal),
    ...detail('exit code', child.status),
    ...detail('stdout', child.stdout),
    ...detail('stderr', child.stderr),
  ].join('\n');
}

function compileAndRun(directory: string, limits: StepLimits = STEP_LIMITS): Observed {
  const compileArgs = [TSC, '-p', 'tsconfig.json'];
  const compiled = runNode(directory, compileArgs, limits.compileMs);
  const typeFailure = stepFailure('the type check of the example failed', compileArgs, compiled);
  if (typeFailure !== undefined) return unavailable(typeFailure);
  const runArgs = [SOURCE_CONDITION, PROBE_FILE];
  const ran = runNode(directory, runArgs, limits.runMs);
  const runFailure = stepFailure('the run of the example failed', runArgs, ran);
  if (runFailure !== undefined) return unavailable(runFailure);
  const report = reportOf(ran.stdout);
  if (report === undefined)
    return unavailable(`the probe printed an unexpected shape:\n${ran.stdout}`);
  return { kind: 'ran', report };
}

function inScratch<T>(body: (directory: string) => T): T {
  const directory = mkdtempSync(path.join(tmpdir(), 'datagram-recipe-'));
  try {
    return body(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function observeExample(): Observed {
  const fences = classificationFences(readPage());
  const [example, ...others] = fences;
  if (example === undefined || others.length > 0) {
    return unavailable(
      `expected one ts fence under an "error classification" heading, found ${String(fences.length)}`,
    );
  }
  return inScratch((directory) => {
    writeProject(directory, `${example}${PROBE_LINES.join('\n')}`);
    return compileAndRun(directory);
  });
}

function failureText(observed: Observed): string {
  if (observed.kind === 'ran') assert.fail('the probe ran without a failure');
  return observed.reason;
}

const failureOf = (source: string, limits: StepLimits = STEP_LIMITS): string =>
  inScratch((directory) => {
    writeProject(directory, source);
    return failureText(compileAndRun(directory, limits));
  });

function builtFor(group: Readonly<Record<string, Built>>, key: string): Built {
  const built = group[key];
  assert.ok(built, `the probe reported nothing for ${key}`);
  return built;
}

describe('the DatagramSocket recipe example', () => {
  const holder: { observed: Observed } = { observed: unavailable('the probe did not run') };

  beforeAll(() => {
    holder.observed = observeExample();
  }, PROBE_TIMEOUT_MS);

  const report = (): Report => {
    const { observed } = holder;
    if (observed.kind === 'unavailable') assert.fail(observed.reason);
    return observed.report;
  };

  it('[DS-4169-16] type-checks and builds read and write errors under the decided class names', () => {
    const { read, write } = builtFor(report().errno, 'EMSGSIZE');
    expect(read).toMatchObject({
      className: 'DatagramSocketReadError',
      name: 'DatagramSocketReadError',
      isError: true,
    });
    expect(write).toMatchObject({
      className: 'DatagramSocketWriteError',
      name: 'DatagramSocketWriteError',
      isError: true,
    });
  });

  it('[DS-4169-17] declares the open and closed errors as classes of their own', () => {
    const { open } = builtFor(report().errno, OPEN_ERRNO);
    expect(open).toMatchObject({
      className: 'DatagramSocketOpenError',
      name: 'DatagramSocketOpenError',
      isError: true,
    });
    expect(report().closed).toMatchObject({
      className: 'DatagramSocketClosedError',
      name: 'DatagramSocketClosedError',
      isError: true,
    });
  });

  for (const [code, kind] of ERRNO_KINDS) {
    it(`[DS-4169-18] maps ${code} to ${kind} and keeps the cause, the code and the destination`, () => {
      const { read, write } = builtFor(report().errno, code);
      expect(read).toMatchObject({ kind, code, keepsCause: true });
      expect(write).toMatchObject({ kind, code, keepsCause: true, host: HOST, port: PORT });
    });
  }

  it('[DS-4169-19] keeps an unlisted errno as the code of an Unknown failure', () => {
    const { read, write } = builtFor(report().errno, UNLISTED_ERRNO);
    expect(read).toMatchObject({ kind: 'Unknown', code: UNLISTED_ERRNO, keepsCause: true });
    expect(write).toMatchObject({ kind: 'Unknown', code: UNLISTED_ERRNO, keepsCause: true });
  });

  for (const [label] of BARE_CAUSES) {
    it(`[DS-4169-20] adds no code property for ${label}`, () => {
      const { read, write, open } = builtFor(report().bare, label);
      expect(read).toMatchObject({ kind: 'Unknown', hasOwnCode: false, keepsCause: true });
      expect(write).toMatchObject({ kind: 'Unknown', hasOwnCode: false, keepsCause: true });
      expect(open).toMatchObject({ hasOwnCode: false, keepsCause: true });
    });
  }

  it('[DS-4169-21] keeps the errno and the cause of an open failure', () => {
    const { open } = builtFor(report().errno, OPEN_ERRNO);
    expect(open).toMatchObject({ hasOwnCode: true, code: OPEN_ERRNO, keepsCause: true });
  });
});

const VALID_SOURCE = 'export const count: number = 1;\n';
const MISTYPED_SOURCE = "export const count: number = 'text';\n";
const KILLED_SOURCE = [
  "import { writeSync } from 'node:fs';",
  "writeSync(1, 'probe stdout\\n');",
  "writeSync(2, 'probe stderr\\n');",
  "process.kill(process.pid, 'SIGKILL');",
  '',
].join('\n');

describe('the failure report of the recipe probe', () => {
  it('[DS-20] names the compiler command and the launch error, and leaves out absent details', () => {
    const text = inScratch((directory) =>
      failureText(compileAndRun(path.join(directory, 'missing'))),
    );
    expect(text).toContain(COMPILE_COMMAND);
    expect(text).toContain('ENOENT');
    expect(text).not.toMatch(/\b(?:undefined|null)\b/);
  });

  it('[DS-21] names the compiler command, the timeout and the signal when the compiler times out', () => {
    const text = failureOf(VALID_SOURCE, { ...STEP_LIMITS, compileMs: 1 });
    expect(text).toContain(COMPILE_COMMAND);
    expect(text).toContain('ETIMEDOUT');
    expect(text).toContain('SIGTERM');
  });

  it(
    '[DS-22] names the Node command, the timeout and the signal when the run times out',
    () => {
      const text = failureOf(VALID_SOURCE, { ...STEP_LIMITS, runMs: 1 });
      expect(text).toContain(RUN_COMMAND);
      expect(text).toContain('ETIMEDOUT');
      expect(text).toContain('SIGTERM');
    },
    PROBE_TIMEOUT_MS,
  );

  it(
    '[DS-23] names the Node command, the signal and both outputs when a signal ends the run',
    () => {
      const text = failureOf(KILLED_SOURCE);
      expect(text).toContain(RUN_COMMAND);
      expect(text).toContain('SIGKILL');
      expect(text).toContain('probe stdout');
      expect(text).toContain('probe stderr');
    },
    PROBE_TIMEOUT_MS,
  );

  it(
    '[DS-24] names the compiler command, the exit code and the finding when the type check fails',
    () => {
      const text = failureOf(MISTYPED_SOURCE);
      expect(text).toContain(COMPILE_COMMAND);
      expect(text).toContain('exit code: ');
      expect(text).toContain('TS2322');
    },
    PROBE_TIMEOUT_MS,
  );
});

const LIFECYCLE_STATEMENTS: readonly (readonly [string, boolean])[] = Object.freeze([
  ['An op lists `DatagramSocketClosedError` in its `errors` when it can raise it.', true],
  ['When an op can fail with `DatagramSocketClosedError`, it adds it to its `errors`.', true],
  ['List `DatagramSocketClosedError` in the `errors` of an op that can raise it.', true],
  ['An op includes `DatagramSocketClosedError` in its `errors` if it can return it.', true],
  ['An op lists `DatagramSocketOpenError` in its `errors` when it can raise it.', false],
  ['An op lists `DatagramSocketClosedError` when it can raise it.', false],
  ['An op lists `DatagramSocketClosedError` in its `errors`.', false],
  ['An op does not list `DatagramSocketClosedError` in its `errors` when it can raise it.', false],
  ['An op never lists `DatagramSocketClosedError` in its `errors` when it can raise it.', false],
  [
    'An op does not include `DatagramSocketClosedError` in its `errors` when it can raise it.',
    false,
  ],
  ['An op does not add `DatagramSocketClosedError` to its `errors` when it can raise it.', false],
  ["`DatagramSocketClosedError` does not belong in an op's `errors` when it can raise it.", false],
  ['An op omits `DatagramSocketClosedError` from its `errors` when it can raise it.', false],
  ['An op lists `DatagramSocketClosedError` in its `errors` only when it cannot raise it.', false],
  ['An op may list `DatagramSocketClosedError` in its `errors` when it can raise it.', false],
]);

const splitStatements = (notes: string): readonly string[] =>
  notes.split(/(?<=[.!?])\s+|\n(?=\s*[-*]\s)/);

const isLifecycleGuidance = (statement: string, name: string): boolean =>
  statement.includes(name) &&
  statement.includes('`errors`') &&
  LIFECYCLE_INCLUSION.test(statement) &&
  LIFECYCLE_CONDITION.test(statement) &&
  !LIFECYCLE_NEGATION.test(statement);

interface PageRow {
  readonly instead: string;
  readonly why: string;
}

function apiRow(name: string, kind: string, section = 'Becomes a better-effect API'): PageRow {
  const rows = linesUnder(readPage(), new RegExp(`^## ${section}$`), /^## /);
  const found = rows
    .map((line) => line.split(CELL_BORDER).map((cell) => cell.trim()))
    .find(
      (cells) => cells[1]?.endsWith(`\`DatagramSocket.${name}\``) === true && cells[2] === kind,
    );
  assert.ok(found, `no ${kind} row for ${name} under "${section}"`);
  return { instead: found[4] ?? '', why: found[5] ?? '' };
}

const DECIDED_ROWS: readonly (readonly [string, string, string])[] = Object.freeze([
  ['IoErrorKind', 'type', 'IoErrorKind'],
  ['DatagramSocketOpenError', 'class', 'DatagramSocketOpenError'],
  ['DatagramSocketReadError', 'class', 'DatagramSocketReadError'],
  ['DatagramSocketWriteError', 'class', 'DatagramSocketWriteError'],
  ['DatagramSocketClosedError', 'class', 'DatagramSocketClosedError'],
  ['DatagramSocketErrorReason', 'type', 'DatagramSocketFailure'],
]);

describe('the rendered DatagramSocket page', () => {
  for (const [name, kind, decided] of DECIDED_ROWS) {
    it(`[DS-4169-22] the ${name} ${kind} row writes ${decided}`, () => {
      expect(apiRow(name, kind).instead).toMatch(new RegExp(`\\b${decided}\\b`));
    });
  }

  it('[DS-4169-23] the error guard row narrows by a decided class name', () => {
    const guard = apiRow('isDatagramSocketError', 'const').instead;
    const samples: readonly (readonly [string, boolean])[] = [
      [guard, true],
      ["error.name === 'DatagramSocketReadError'", true],
      ["error.name == 'DatagramSocketReadError'", true],
      ["error.name !== 'DatagramSocketReadError'", false],
      ["error.name != 'DatagramSocketReadError'", false],
      ["'DatagramSocketReadError' === error.name", true],
      ["'DatagramSocketReadError' == error.name", true],
      ["'DatagramSocketReadError' !== error.name", false],
      ["'DatagramSocketReadError' != error.name", false],
      ['outcome.error.name === "DatagramSocketWriteError"', true],
      ['outcome.error.name == "DatagramSocketWriteError"', true],
      ['"DatagramSocketWriteError" === outcome.error.name', true],
      ['"DatagramSocketWriteError" == outcome.error.name', true],
      ['error.name !== "DatagramSocketWriteError"', false],
      ['"DatagramSocketWriteError" != error.name', false],
      ["r.error?.name === 'DatagramSocketReadError'", true],
      ['`DatagramSocketWriteError` === r.error?.name', true],
      ["error.name === 'UdpReceiveFailed'", false],
    ];
    for (const [sample, accepted] of samples) {
      expect(GUARD_NAME_FIRST.test(sample) || GUARD_CLASS_FIRST.test(sample), sample).toBe(
        accepted,
      );
    }
  });

  it('[DS-4169-24] the notes say an op lists the open or closed class in its errors', () => {
    const notes = linesUnder(readPage(), /^## Notes and gaps$/, /^## /).join('\n');
    for (const name of LIFECYCLE_NAMES) {
      expect(
        splitStatements(notes).some((statement) => isLifecycleGuidance(statement, name)),
        name,
      ).toBe(true);
    }
  });

  for (const [statement, accepted] of LIFECYCLE_STATEMENTS) {
    it(`[DS-4169-25] [regression] lifecycle guidance check ${accepted ? 'accepts' : 'rejects'}: ${statement}`, () => {
      expect(isLifecycleGuidance(statement, 'DatagramSocketClosedError')).toBe(accepted);
    });
  }

  it('[DS-4169-26] no replaced recipe identifier is left on the page', () => {
    expect(readPage().match(OLD_IDENTIFIERS) ?? []).toStrictEqual([]);
  });

  it('[DS-4169-27] [regression] a close caused by the caller abort stays aborted', () => {
    expect(apiRow('DatagramSocketClosedError', 'class').why).toContain('`aborted`');
  });

  it('[DS-4169-28] [regression] the platform recipe still opens a native socket', () => {
    const socket = apiRow(
      'DatagramSocket',
      'interface',
      'Becomes plain JavaScript or a standard API',
    );
    expect(socket.instead).toContain('createSocket(');
  });
});
