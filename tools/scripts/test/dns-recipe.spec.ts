import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from '@rstest/core';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const EXPORTS = path.join(ROOT, 'docs/migration/exports');
const CANONICAL_PAGE = path.join(EXPORTS, 'platform/node-shared/NodeDns.md');
const TSC = path.join(ROOT, 'node_modules/typescript/bin/tsc');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const CHILD_TIMEOUT_MS = 90_000;
const PROBE_TIMEOUT_MS = 200_000;
const PROBE_FILE = 'probe.ts';
const HOSTNAME = 'mail.example.test';
const CELL_BORDER = /(?<!\\)\|/;
const OLD_IDENTIFIERS = /\bDnsFailed\b|\btoDnsFailed\b|'UNKNOWN'/;
const OLD_REASON_SHAPE = /new Dns\w*\(\{[^}]*\breason\b/;

const NODE_KINDS: readonly (readonly [string, string])[] = Object.freeze([
  ['ENOTFOUND', 'NotFound'],
  ['ENODATA', 'NotFound'],
  ['ENONAME', 'NotFound'],
  ['ETIMEOUT', 'Timeout'],
  ['ETIMEDOUT', 'Timeout'],
  ['EREFUSED', 'Refused'],
  ['ECONNREFUSED', 'Refused'],
  ['EAI_AGAIN', 'Temporary'],
  ['ESERVFAIL', 'Temporary'],
]);

const NODE_UNLISTED: readonly string[] = Object.freeze([
  'EBADRESP',
  'EBADNAME',
  'ECONNRESET',
  'ECANCELLED',
  'enotfound',
  'constructor',
  'toString',
  '__proto__',
]);

const DENO_KINDS: readonly (readonly [string, string])[] = Object.freeze([
  ['NotFound', 'NotFound'],
  ['TimedOut', 'Timeout'],
  ['ConnectionRefused', 'Refused'],
]);

const DENO_UNLISTED: readonly string[] = Object.freeze([
  'PermissionDenied',
  'ConnectionReset',
  'constructor',
]);

const NODE_ABSENT: readonly (readonly [string, string])[] = Object.freeze([
  ['a plain Error', "new Error('synthetic')"],
  ['a numeric code', '{ code: 7 }'],
  ['an object code', '{ code: { value: 1 } }'],
  ['null', 'null'],
  ['undefined', 'undefined'],
  ['a thrown string', "'ENOTFOUND'"],
]);

const DENO_ABSENT: readonly (readonly [string, string])[] = Object.freeze([
  ['an empty object', '{}'],
  ['a numeric name', '{ name: 7 }'],
  ['null', 'null'],
  ['undefined', 'undefined'],
  ['a thrown string', "'NotFound'"],
]);

const PROBE_LINES: readonly string[] = Object.freeze([
  '',
  "import { airlock as probeAirlock, run as probeRun } from '@better-effect/core';",
  'type ProbeSame<A, B> =',
  '  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;',
  "type ProbeOptionalCode<E> = {} extends Pick<E, 'code' & keyof E> ? true : false;",
  "type ProbeKinds = 'NotFound' | 'Timeout' | 'Refused' | 'Temporary' | 'Unknown';",
  'export const probeTypes: [',
  '  ProbeSame<DnsErrorKind, ProbeKinds>,',
  "  ProbeSame<DnsError['kind'], DnsErrorKind>,",
  "  ProbeSame<DnsError['hostname'], string>,",
  "  ProbeSame<DnsError['code'], string | undefined>,",
  "  ProbeSame<DnsError['cause'], unknown>,",
  '  ProbeOptionalCode<DnsError>,',
  '  ProbeSame<ReturnType<ReturnType<typeof toDnsError>>, DnsError>,',
  '] = [true, true, true, true, true, true, true];',
  'const probeSee = (error: Error, cause: unknown) => ({',
  '  className: error.constructor.name,',
  '  name: error.name,',
  '  isError: error instanceof Error,',
  '  isDnsError: error instanceof DnsError,',
  "  keepsCause: Object.hasOwn(error, 'cause') && Reflect.get(error, 'cause') === cause,",
  "  hasOwnCode: Object.hasOwn(error, 'code'),",
  "  code: Reflect.get(error, 'code') ?? null,",
  "  kind: Reflect.get(error, 'kind') ?? null,",
  "  hostname: Reflect.get(error, 'hostname') ?? null,",
  '});',
  'const probeNode = (cause: unknown) => probeSee(toDnsError(probeHostname)(cause), cause);',
  'const probeNodeCode = (code: string) => probeNode(Object.assign(new Error(code), { code }));',
  'const probeDeno = (cause: unknown) =>',
  '  probeSee(toDnsError(probeHostname, DENO_DNS_ERROR_KIND, readDenoDnsName)(cause), cause);',
  'const probeDenoName = (name: string) => probeDeno(Object.assign(new Error(name), { name }));',
  'const probeCancelled = () => Object.assign(new Error(`queryMx ECANCELLED`), { code: probeCode });',
  'const probeResolver = (rejectWith: () => unknown = probeCancelled) => {',
  '  const rejecters: ((reason: unknown) => void)[] = [];',
  '  const resolvers: ((value: string[]) => void)[] = [];',
  '  const state = { cancelCalls: 0 };',
  '  return {',
  '    state,',
  '    cancel: () => {',
  '      state.cancelCalls += 1;',
  '      for (const reject of rejecters.splice(0)) reject(rejectWith());',
  '    },',
  '    query: () =>',
  '      new Promise<string[]>((resolve, reject) => {',
  '        resolvers.push(resolve);',
  '        rejecters.push(reject);',
  '      }),',
  '    pending: () => rejecters.length,',
  '    answer: (value: string[]) => {',
  '      for (const resolve of resolvers.splice(0)) resolve(value);',
  '      rejecters.splice(0);',
  '    },',
  '  };',
  '};',
  'const probeUntilPending = async (resolver: { pending(): number }) => {',
  '  while (resolver.pending() === 0) await new Promise((resolve) => setTimeout(resolve, 1));',
  '};',
  'const probeOutcome = (result: Awaited<ReturnType<typeof probeRun>>, reason: unknown, classified: number) => ({',
  '  kind: result.kind,',
  "  sameReason: result.kind === 'aborted' && Object.is(result.reason, reason),",
  "  error: result.kind === 'failure' && result.error instanceof Error ? probeSee(result.error, result.error.cause) : null,",
  '  classified,',
  '});',
  'const probeOperation = (resolver: ReturnType<typeof probeResolver>, signalOf: { count: number }) =>',
  '  probeAirlock({',
  '    classify: (cause: unknown) => {',
  '      signalOf.count += 1;',
  '      return toDnsError(probeHostname)(cause);',
  '    },',
  '  })((signal) => queryDns(resolver, signal, () => resolver.query()));',
  'const probeOwnCancel = async (rejectWith?: () => unknown) => {',
  '  const resolver = probeResolver(rejectWith);',
  '  const calls = { count: 0 };',
  '  const controller = new AbortController();',
  "  const reason = new Error('the caller gave up');",
  '  const running = probeRun(probeOperation(resolver, calls), {}, { signal: controller.signal });',
  '  await probeUntilPending(resolver);',
  '  controller.abort(reason);',
  '  return { ...probeOutcome(await running, reason, calls.count), cancelCalls: resolver.state.cancelCalls };',
  '};',
  'const probeOutsideCancel = async () => {',
  '  const resolver = probeResolver();',
  '  const calls = { count: 0 };',
  '  const controller = new AbortController();',
  '  const running = probeRun(probeOperation(resolver, calls), {}, { signal: controller.signal });',
  '  await probeUntilPending(resolver);',
  '  resolver.cancel();',
  '  return {',
  '    ...probeOutcome(await running, undefined, calls.count),',
  '    signalAborted: controller.signal.aborted,',
  '  };',
  '};',
  'const probeSettled = async () => {',
  '  const resolver = probeResolver();',
  '  const calls = { count: 0 };',
  '  const controller = new AbortController();',
  '  const running = probeRun(probeOperation(resolver, calls), {}, { signal: controller.signal });',
  '  await probeUntilPending(resolver);',
  "  resolver.answer(['mx.example.test']);",
  '  const result = await running;',
  "  controller.abort(new Error('late'));",
  '  return {',
  '    kind: result.kind,',
  "    value: result.kind === 'ok' ? result.value : null,",
  '    cancelCalls: resolver.state.cancelCalls,',
  '  };',
  '};',
  'console.log(',
  '  JSON.stringify({',
  `    node: Object.fromEntries(${JSON.stringify([...NODE_KINDS.map(([code]) => code), ...NODE_UNLISTED])}.map((code) => [code, probeNodeCode(code)])),`,
  `    nodeAbsent: { ${NODE_ABSENT.map(([label, source]) => `${JSON.stringify(label)}: probeNode(${source})`).join(', ')} },`,
  `    deno: Object.fromEntries(${JSON.stringify([...DENO_KINDS.map(([name]) => name), ...DENO_UNLISTED])}.map((name) => [name, probeDenoName(name)])),`,
  `    denoAbsent: { ${DENO_ABSENT.map(([label, source]) => `${JSON.stringify(label)}: probeDeno(${source})`).join(', ')} },`,
  '    ownCancel: await probeOwnCancel(),',
  "    ownCancelOtherError: await probeOwnCancel(() => Object.assign(new Error('late'), { code: 'ETIMEOUT' })),",
  '    outsideCancel: await probeOutsideCancel(),',
  '    settled: await probeSettled(),',
  '  }),',
  ');',
  '',
]);

interface Seen {
  readonly className: string;
  readonly name: string;
  readonly isError: boolean;
  readonly isDnsError: boolean;
  readonly keepsCause: boolean;
  readonly hasOwnCode: boolean;
  readonly code: string | null;
  readonly kind: string | null;
  readonly hostname: string | null;
}

interface Outcome {
  readonly kind: string;
  readonly sameReason: boolean;
  readonly error: Seen | null;
  readonly classified: number;
}

interface Report {
  readonly node: Readonly<Record<string, Seen>>;
  readonly nodeAbsent: Readonly<Record<string, Seen>>;
  readonly deno: Readonly<Record<string, Seen>>;
  readonly denoAbsent: Readonly<Record<string, Seen>>;
  readonly ownCancel: Outcome & { readonly cancelCalls: number };
  readonly ownCancelOtherError: Outcome & { readonly cancelCalls: number };
  readonly outsideCancel: Outcome & { readonly signalAborted: boolean };
  readonly settled: {
    readonly kind: string;
    readonly value: unknown;
    readonly cancelCalls: number;
  };
}

type Observed =
  | { readonly kind: 'ran'; readonly report: Report }
  | { readonly kind: 'unavailable'; readonly reason: string };

const unavailable = (reason: string): Observed => ({ kind: 'unavailable', reason });

const readPage = (file: string): string => readFileSync(file, 'utf8');

const tsFences = (page: string): readonly string[] =>
  [...page.matchAll(/^```ts(?: reference)?\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? '');

function runNode(cwd: string, args: readonly string[]) {
  return spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: CHILD_TIMEOUT_MS });
}

function writeProject(directory: string, example: string): void {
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
  const constants = [
    `const probeHostname = ${JSON.stringify(HOSTNAME)};`,
    "const probeCode = 'ECANCELLED';",
  ];
  writeFileSync(
    path.join(directory, PROBE_FILE),
    `${example}\n${constants.join('\n')}${PROBE_LINES.join('\n')}`,
  );
}

const REPORT_KEYS: readonly string[] = Object.freeze([
  'node',
  'nodeAbsent',
  'deno',
  'denoAbsent',
  'ownCancel',
  'ownCancelOtherError',
  'outsideCancel',
  'settled',
]);

const isReport = (value: unknown): value is Report =>
  typeof value === 'object' && value !== null && REPORT_KEYS.every((key) => key in value);

function compileAndRun(directory: string): Observed {
  const compiled = runNode(directory, [TSC, '-p', 'tsconfig.json']);
  if (compiled.status !== 0)
    return unavailable(`the example does not type-check:\n${compiled.stdout}`);
  const ran = runNode(directory, [SOURCE_CONDITION, PROBE_FILE]);
  if (ran.status !== 0) return unavailable(`the example does not run:\n${ran.stderr}`);
  const parsed: unknown = JSON.parse(ran.stdout);
  if (!isReport(parsed))
    return unavailable(`the probe printed an unexpected shape:\n${ran.stdout}`);
  return { kind: 'ran', report: parsed };
}

function observeExample(): Observed {
  const fences = tsFences(readPage(CANONICAL_PAGE));
  const [example, ...others] = fences;
  if (example === undefined || others.length > 0) {
    return unavailable(
      `expected exactly one ts fence on the NodeDns page, found ${String(fences.length)}`,
    );
  }
  const directory = mkdtempSync(path.join(tmpdir(), 'dns-recipe-'));
  try {
    writeProject(directory, example);
    return compileAndRun(directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function seenFor(group: Readonly<Record<string, Seen>>, key: string): Seen {
  const seen = group[key];
  assert.ok(seen, `the probe reported nothing for ${key}`);
  return seen;
}

describe('the NodeDns recipe example', () => {
  const holder: { observed: Observed } = { observed: unavailable('the probe did not run') };

  beforeAll(() => {
    holder.observed = observeExample();
  }, PROBE_TIMEOUT_MS);

  const report = (): Report => {
    const { observed } = holder;
    if (observed.kind === 'unavailable') assert.fail(observed.reason);
    return observed.report;
  };

  it('[DN-4169-1] type-checks and builds a DnsError that carries the kind, code, hostname and cause', () => {
    expect(seenFor(report().node, 'ENOTFOUND')).toMatchObject({
      className: 'DnsError',
      name: 'DnsError',
      isError: true,
      isDnsError: true,
      hostname: HOSTNAME,
    });
  });

  for (const [code, kind] of NODE_KINDS) {
    it(`[DN-4169-2] maps the Node code ${code} to ${kind} and keeps the code, cause and hostname`, () => {
      expect(seenFor(report().node, code)).toMatchObject({
        kind,
        code,
        keepsCause: true,
        hasOwnCode: true,
        hostname: HOSTNAME,
      });
    });
  }

  for (const code of NODE_UNLISTED) {
    it(`[DN-4169-3] keeps the unlisted Node code ${code} as the code of an Unknown failure`, () => {
      expect(seenFor(report().node, code)).toMatchObject({
        kind: 'Unknown',
        code,
        keepsCause: true,
        hasOwnCode: true,
        hostname: HOSTNAME,
      });
    });
  }

  for (const [label] of NODE_ABSENT) {
    it(`[DN-4169-4] adds no code property and the kind Unknown for ${label}`, () => {
      expect(seenFor(report().nodeAbsent, label)).toMatchObject({
        kind: 'Unknown',
        hasOwnCode: false,
        keepsCause: true,
        hostname: HOSTNAME,
      });
    });
  }

  for (const [name, kind] of DENO_KINDS) {
    it(`[DN-4169-5] maps the Deno error name ${name} to ${kind} and keeps the name as the code`, () => {
      expect(seenFor(report().deno, name)).toMatchObject({
        className: 'DnsError',
        kind,
        code: name,
        keepsCause: true,
        hostname: HOSTNAME,
      });
    });
  }

  for (const name of DENO_UNLISTED) {
    it(`[DN-4169-6] keeps the unlisted Deno error name ${name} as the code of an Unknown failure`, () => {
      expect(seenFor(report().deno, name)).toMatchObject({
        kind: 'Unknown',
        code: name,
        hasOwnCode: true,
        keepsCause: true,
      });
    });
  }

  for (const [label] of DENO_ABSENT) {
    it(`[DN-4169-7] adds no code property for ${label} read with the Deno reader`, () => {
      expect(seenFor(report().denoAbsent, label)).toMatchObject({
        kind: 'Unknown',
        hasOwnCode: false,
        keepsCause: true,
      });
    });
  }

  it('[DN-4169-8] a query cancelled by the op own signal ends aborted with the same reason and no classifier call', () => {
    expect(report().ownCancel).toMatchObject({
      kind: 'aborted',
      sameReason: true,
      classified: 0,
      cancelCalls: 1,
      error: null,
    });
  });

  it('[DN-4169-9] a query that fails with another error after the op own cancel is still classified', () => {
    expect(report().ownCancelOtherError).toMatchObject({
      kind: 'failure',
      classified: 1,
      error: { className: 'DnsError', kind: 'Timeout', code: 'ETIMEOUT' },
    });
  });

  it('[DN-4169-10] the abort listener is gone once the query has settled', () => {
    expect(report().settled).toStrictEqual({
      kind: 'ok',
      value: ['mx.example.test'],
      cancelCalls: 0,
    });
  });

  it('[DN-05] a query cancelled from outside while the op signal is active fails with an Unknown DnsError', () => {
    expect(report().outsideCancel).toMatchObject({
      kind: 'failure',
      sameReason: false,
      classified: 1,
      signalAborted: false,
      error: {
        className: 'DnsError',
        kind: 'Unknown',
        code: 'ECANCELLED',
        keepsCause: true,
        hostname: HOSTNAME,
      },
    });
  });
});

interface Counts {
  readonly core: number;
  readonly package: number;
  readonly platform: number;
  readonly 'not-needed': number;
}

const AFFECTED_PAGES: readonly (readonly [string, Counts])[] = Object.freeze([
  ['effect/net/AddressResolver', { core: 0, package: 0, platform: 4, 'not-needed': 2 }],
  ['effect/net/Dns', { core: 1, package: 0, platform: 29, 'not-needed': 3 }],
  ['platform/bun/BunDns', { core: 0, package: 1, platform: 2, 'not-needed': 1 }],
  ['platform/deno/DenoAddressResolver', { core: 0, package: 0, platform: 0, 'not-needed': 1 }],
  ['platform/deno/DenoDns', { core: 0, package: 1, platform: 2, 'not-needed': 1 }],
  ['platform/node-shared/NodeDns', { core: 1, package: 1, platform: 9, 'not-needed': 3 }],
  ['platform/node/NodeAddressResolver', { core: 0, package: 0, platform: 0, 'not-needed': 1 }],
  ['platform/node/NodeDns', { core: 0, package: 1, platform: 2, 'not-needed': 1 }],
]);

const INDEX_PAGES: readonly string[] = Object.freeze([
  'README',
  'platform/deno/index',
  'platform/node-shared/index',
]);

const pageOf = (name: string): string => readPage(path.join(EXPORTS, `${name}.md`));

function dispositionCounts(page: string): Counts {
  const counts = { core: 0, package: 0, platform: 0, 'not-needed': 0 };
  for (const line of page.split('\n')) {
    if (!line.startsWith('| <a id=')) continue;
    const disposition = line.split(CELL_BORDER)[3]?.trim();
    if (
      disposition === 'core' ||
      disposition === 'package' ||
      disposition === 'platform' ||
      disposition === 'not-needed'
    ) {
      counts[disposition] += 1;
    }
  }
  return counts;
}

describe('the rendered DNS pages', () => {
  for (const [name] of AFFECTED_PAGES) {
    it(`[DN-06] ${name} writes none of the replaced identifiers`, () => {
      const page = pageOf(name);
      expect(OLD_IDENTIFIERS.test(page), OLD_IDENTIFIERS.exec(page)?.[0]).toBe(false);
      expect(OLD_REASON_SHAPE.test(page)).toBe(false);
    });

    it(`[DN-4169-11] ${name} classifies with the curried toDnsError`, () => {
      expect(pageOf(name)).toContain('toDnsError(');
    });

    it(`[DN-4169-12] [regression] ${name} keeps its operations and dispositions`, () => {
      const expected = AFFECTED_PAGES.find(([page]) => page === name)?.[1];
      expect(dispositionCounts(pageOf(name))).toStrictEqual(expected);
    });
  }

  for (const name of INDEX_PAGES) {
    it(`[DN-4169-13] ${name} writes none of the replaced identifiers`, () => {
      const page = pageOf(name);
      expect(OLD_IDENTIFIERS.test(page), OLD_IDENTIFIERS.exec(page)?.[0]).toBe(false);
    });
  }

  it('[DN-4169-14] the Deno page reads the error name through the Deno reader and table', () => {
    const page = pageOf('platform/deno/DenoDns');
    expect(page).toContain('readDenoDnsName');
    expect(page).toContain('DENO_DNS_ERROR_KIND');
  });

  it('[DN-4169-15] the Node pages classify through the Node table and reader the canonical sample defines', () => {
    const sample = tsFences(readPage(CANONICAL_PAGE)).join('\n');
    expect(sample).toContain('NODE_DNS_ERROR_KIND');
    expect(sample).toContain('readNodeDnsCode');
  });

  it('[DN-4169-16] [regression] only the NodeDns page holds an executable sample of the error class', () => {
    const others = AFFECTED_PAGES.map(([name]) => name).filter(
      (name) => name !== 'platform/node-shared/NodeDns',
    );
    expect(others).not.toHaveLength(0);
    for (const name of others) {
      expect(
        tsFences(pageOf(name)).some((fence) => /\bclass DnsError\b/.test(fence)),
        name,
      ).toBe(false);
    }
  });

  it('[DN-07] the NodeDns page says after the sample that queryDns needs one Resolver per op', () => {
    const page = readPage(CANONICAL_PAGE);
    const afterSample = page.slice(page.lastIndexOf('\n```\n'));
    expect(afterSample).toContain('`queryDns` needs one `Resolver` per op');
    expect(afterSample).toContain('`resolver.cancel()` drops every pending query on that resolver');
  });

  it('[DN-08] the Bun page wires a function that makes a resolver, not one shared resolver', () => {
    const page = pageOf('platform/bun/BunDns');
    expect(page).not.toMatch(/\bresolver: \(/);
    expect(page).toContain('newResolver: () => () => new Resolver()');
    expect(page).toContain('newResolver: ({ settings }: { settings: Settings }) => () =>');
  });

  it('[DN-09] the Node page makes the resolver inside the op that passes it to queryDns', () => {
    expect(pageOf('platform/node/NodeDns')).toContain(
      'const r = new Resolver(); return queryDns(r, signal, () => r.resolve4(name));',
    );
  });
});
