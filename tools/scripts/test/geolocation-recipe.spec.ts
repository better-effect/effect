import { fail } from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { isArray, propertyOf } from '@better-effect/kernel/guards';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import ts from 'typescript';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const PAGE = 'docs/migration/exports/platform/browser/Geolocation.md';
const SECTION = '\n## Use these instead\n';
const FENCE = /^```ts(?: reference)?\n([\s\S]*?)^```$/m;
const CHILD_TIMEOUT_MS = 120_000;
const SETUP_TIMEOUT_MS = 300_000;

const page = readFileSync(path.join(ROOT, PAGE), 'utf8');
const recipe = page.split(SECTION)[1]?.split('\n## ')[0] ?? '';
const introduction = recipe.split('\n```')[0] ?? '';
const sample = FENCE.exec(recipe)?.[1] ?? '';

const recipeSource = ts.createSourceFile(
  'recipe.ts',
  sample,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TS,
);

function namesCallee(expression: ts.Expression, name: string): boolean {
  return ts.isPropertyAccessExpression(expression) && expression.name.text === name;
}

function bodyExpression(body: ts.ConciseBody): ts.Expression | undefined {
  if (!ts.isBlock(body)) return body;
  const [statement] = body.statements;
  return statement && ts.isExpressionStatement(statement) ? statement.expression : undefined;
}

function isCall(node: ts.Node): node is ts.CallExpression {
  return ts.isCallExpression(node);
}

function isIdentifier(node: ts.Node): node is ts.Identifier {
  return ts.isIdentifier(node);
}

function forwardsClassifier(body: ts.Expression, failure: string): boolean {
  if (!isCall(body) || !namesCallee(body.expression, 'error')) return false;
  const [forwarded] = body.arguments;
  if (!forwarded || !isCall(forwarded)) return false;
  if (!isIdentifier(forwarded.expression) || forwarded.expression.text !== 'toGeolocationFailure') {
    return false;
  }
  const [cause] = forwarded.arguments;
  return cause !== undefined && isIdentifier(cause) && cause.text === failure;
}

function isWatchCallback(node: ts.Node): node is ts.ArrowFunction {
  if (!ts.isArrowFunction(node) || node.parameters.length !== 1) return false;
  const parent = node.parent;
  return isCall(parent) && namesCallee(parent.expression, 'watchPosition');
}

function watchForwardsClassifier(): boolean {
  let forwards = false;
  const visit = (node: ts.Node): void => {
    if (forwards) return;
    const [parameter] = ts.isArrowFunction(node) ? node.parameters : [];
    if (isWatchCallback(node) && parameter && isIdentifier(parameter.name)) {
      const body = bodyExpression(node.body);
      if (body && forwardsClassifier(body, parameter.name.text)) forwards = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(recipeSource);
  return forwards;
}

const TSCONFIG = {
  extends: path.join(ROOT, 'tsconfig.base.json'),
  compilerOptions: {
    noEmit: true,
    composite: false,
    declaration: false,
    emitDeclarationOnly: false,
    isolatedDeclarations: false,
  },
  files: ['main.ts'],
};

const PROBE = [
  "import { run as runProbe } from '@better-effect/core';",
  'let raised = { code: 0 };',
  'const cleared: number[] = [];',
  "Object.defineProperty(globalThis, 'navigator', {",
  '  configurable: true,',
  '  value: {',
  '    geolocation: {',
  '      getCurrentPosition(_found: PositionCallback, failed: PositionErrorCallback): void {',
  '        failed(raised as GeolocationPositionError);',
  '      },',
  '      watchPosition(_found: PositionCallback, failed: PositionErrorCallback): number {',
  '        failed(raised as GeolocationPositionError);',
  '        return 7;',
  '      },',
  '      clearWatch(id: number): void {',
  '        cleared.push(id);',
  '      },',
  '    },',
  '  },',
  '});',
  'const classified = (failure: GeolocationFailure, cause: unknown) => ({',
  '  classes: [PermissionDenied, PositionUnavailable, PositionTimeout]',
  '    .filter((candidate) => failure instanceof candidate)',
  '    .map((candidate) => candidate.name),',
  '  name: failure.name,',
  '  sameCause: failure.cause === cause,',
  "  ownCode: Object.hasOwn(failure, 'code'),",
  '});',
  'const classifiedCode = (code: number) => {',
  '  const cause = { code };',
  '  return { code, ...classified(toGeolocationFailure(cause), cause) };',
  '};',
  'const fromOperation = async (code: number) => {',
  '  raised = { code };',
  '  const result = await runProbe(currentPosition());',
  "  if (result.kind !== 'failure') return { kind: result.kind };",
  '  return { kind: result.kind, ...classified(result.error, raised) };',
  '};',
  'const fromWatch = async (code: number) => {',
  '  raised = { code };',
  '  try {',
  '    await positions().getReader().read();',
  "    return { kind: 'read' };",
  '  } catch (failure) {',
  "    return { kind: 'rejected', ...classified(failure as GeolocationFailure, raised) };",
  '  }',
  '};',
  'console.log(',
  '  JSON.stringify({',
  '    known: [1, 2, 3].map(classifiedCode),',
  '    unknown: [0, 4, 99].map(classifiedCode),',
  '    operation: [await fromOperation(1), await fromOperation(3)],',
  '    watch: [await fromWatch(1), await fromWatch(2)],',
  '  }),',
  ');',
  '',
].join('\n');

interface Classified {
  readonly classes: readonly string[];
  readonly name: string;
  readonly sameCause: boolean;
  readonly ownCode: boolean;
}

interface CodeReport extends Classified {
  readonly code: number;
}

interface PortReport extends Classified {
  readonly kind: string;
}

interface ProbeReport {
  readonly known: readonly CodeReport[];
  readonly unknown: readonly CodeReport[];
  readonly operation: readonly PortReport[];
  readonly watch: readonly PortReport[];
}

const PROBE_KEYS: readonly string[] = ['known', 'unknown', 'operation', 'watch'];

const isProbeReport = (value: unknown): value is ProbeReport =>
  typeof value === 'object' &&
  value !== null &&
  PROBE_KEYS.every((key) => propertyOf(value, key, isArray) !== undefined);

const classifiedAs = (name: string): Classified => ({
  classes: [name],
  name,
  sameCause: true,
  ownCode: false,
});

interface ChildResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly output: string;
}

function runNode(cwd: string, args: readonly string[]): ChildResult {
  const child = spawnSync(process.execPath, args, {
    cwd,
    encoding: 'utf8',
    timeout: CHILD_TIMEOUT_MS,
  });
  return { status: child.status, stdout: child.stdout, output: `${child.stdout}${child.stderr}` };
}

let workspace = '';
let compiled: ChildResult = { status: null, stdout: '', output: 'the compiler did not run' };
let probed: ChildResult = { status: null, stdout: '', output: 'the probe did not run' };

function report(): ProbeReport {
  expect(probed.status, probed.output).toBe(0);
  const parsed: unknown = JSON.parse(probed.stdout);
  return isProbeReport(parsed) ? parsed : fail(probed.output);
}

describe('the Geolocation migration recipe', () => {
  beforeAll(() => {
    workspace = mkdtempSync(path.join(tmpdir(), 'geolocation-recipe-'));
    const scope = path.join(workspace, 'node_modules', '@better-effect');
    mkdirSync(scope, { recursive: true });
    symlinkSync(path.join(ROOT, 'packages/core'), path.join(scope, 'core'), 'dir');
    writeFileSync(path.join(workspace, 'package.json'), JSON.stringify({ type: 'module' }));
    writeFileSync(path.join(workspace, 'tsconfig.json'), JSON.stringify(TSCONFIG));
    writeFileSync(path.join(workspace, 'main.ts'), `${sample}\n${PROBE}`);
    compiled = runNode(workspace, [path.join(ROOT, 'node_modules/typescript/bin/tsc'), '-p', '.']);
    probed = runNode(workspace, ['--conditions=@better-effect/source', 'main.ts']);
  }, SETUP_TIMEOUT_MS);

  afterAll(() => {
    rmSync(workspace, { recursive: true, force: true });
  });

  it('[GL-01] the page writes the full failure union name in its table, summaries and sample', () => {
    expect(page).not.toMatch(/\bGeoFailure\b/);
    expect(page).not.toMatch(/\btoGeoFailure\b/);
    const unions = page.split('\n').filter((line) => line.includes('type GeolocationFailure = '));
    expect(unions).toHaveLength(5);
  });

  it('[GL-4169-1] the current-position airlock and the watch callback both call the full classifier name', () => {
    expect(watchForwardsClassifier()).toBe(true);
    expect(sample).toContain('classify: toGeolocationFailure');
  });

  it('[GL-4169-2] the recipe introduces a flat union of three error classes with no wrapper around it', () => {
    expect(introduction).toMatch(/\bflat\b/i);
    expect(introduction).toMatch(/\bunion\b/i);
    expect(introduction).toMatch(/\bthree\b/i);
    expect(introduction).not.toMatch(/\bfourth\b|\bwrapped in\b/i);
  });

  it('[GL-4169-3] the sample type-checks on its own under the strict and DOM settings', () => {
    expect(compiled.status, compiled.output).toBe(0);
  });

  it('[GL-02] the platform codes 1, 2 and 3 become their error class and keep the cause', () => {
    expect(report().known).toEqual([
      { code: 1, ...classifiedAs('PermissionDenied') },
      { code: 2, ...classifiedAs('PositionUnavailable') },
      { code: 3, ...classifiedAs('PositionTimeout') },
    ]);
  });

  it('[GL-03] an unrecognized numeric code becomes PositionUnavailable with no code field of its own', () => {
    expect(report().unknown).toEqual([
      { code: 0, ...classifiedAs('PositionUnavailable') },
      { code: 4, ...classifiedAs('PositionUnavailable') },
      { code: 99, ...classifiedAs('PositionUnavailable') },
    ]);
  });

  it('[GL-04] the current-position operation fails with the classified error of a fake port', () => {
    expect(report().operation).toEqual([
      { kind: 'failure', ...classifiedAs('PermissionDenied') },
      { kind: 'failure', ...classifiedAs('PositionTimeout') },
    ]);
  });

  it('[GL-4169-4] the watch stream errors with the classified error of a fake port', () => {
    expect(report().watch).toEqual([
      { kind: 'rejected', ...classifiedAs('PermissionDenied') },
      { kind: 'rejected', ...classifiedAs('PositionUnavailable') },
    ]);
  });
});
