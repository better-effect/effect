import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ok } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import { run } from '../zf-extract.ts';

const SRC = 'ze-factory/legacy/agent-director/src';
const TESTS = 'ze-factory/legacy/test';
const TABLE = 'ze-factory/legacy/test/support/agent-director/layer-owners.ts';
const MODEL = 'ze-factory/contracts/model';
const PORTS = 'ze-factory/contracts/ports';
const NO_FORMAT = (): ReturnType<typeof ok<string>> => ok('');

const TABLE_TEXT = `export const MODULES = Object.freeze({
  model: Object.freeze(['constants', 'errors']),
  ports: Object.freeze(['ports']),
  claims: Object.freeze(['claim']),
});
`;

const CONSTANTS = "export const LIMIT = 3;\nexport type Mode = 'a' | 'b';\n";
const ERRORS =
  "import { LIMIT } from './constants.ts';\nexport function fail(): number {\n  return LIMIT;\n}\n";
const PORTS_TEXT =
  "import type { Mode } from './constants.ts';\nimport { Effect } from '@better-effect/kernel';\nexport interface Port {\n  readonly mode: Mode;\n  readonly effect: typeof Effect;\n}\n";

const BASE: Readonly<Record<string, string>> = {
  [TABLE]: TABLE_TEXT,
  [`${SRC}/constants.ts`]: CONSTANTS,
  [`${SRC}/errors.ts`]: ERRORS,
  [`${SRC}/ports.ts`]: PORTS_TEXT,
  [`${SRC}/claim.ts`]: 'export const claimed = 1;\n',
  [`${MODEL}/package.json`]: '{"name":"@better-effect/zf-model","dependencies":{}}\n',
  [`${PORTS}/package.json`]:
    '{"name":"@better-effect/zf-ports","dependencies":{"@better-effect/kernel":"workspace:*"}}\n',
};

const tempDirs: string[] = [];

function git(root: string, ...args: readonly string[]): string {
  return execFileSync(
    'git',
    [
      '-c',
      'user.name=zf-test',
      '-c',
      'user.email=zf@example.invalid',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd: root, encoding: 'utf8' },
  );
}

function write(root: string, relative: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
  writeFileSync(path.join(root, relative), text);
}

function repoWith(overrides: Readonly<Record<string, string>> = {}): string {
  const root = mkdtempSync(path.join(tmpdir(), 'zf-extract-'));
  tempDirs.push(root);
  git(root, 'init', '--quiet');
  for (const [relative, text] of Object.entries({ ...BASE, ...overrides }))
    write(root, relative, text);
  git(root, 'add', '-A');
  git(root, 'commit', '--quiet', '-m', 'base');
  return root;
}

function textOf(root: string, relative: string): string {
  return readFileSync(path.join(root, relative), 'utf8');
}

function exec(root: string, ...args: readonly string[]): ReturnType<typeof run> {
  return run(args, root, NO_FORMAT);
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('zf-extract: unit tests generated from this BDD description: Given a temp repo with a legacy folder and an owner table, When a worker moves an owner, writes shims, moves specs and checks, Then the moved files import only their own package or extracted packages, each old path re-exports exactly the old names, and a missing precondition stops the move (ZFX-01, ZFX-02, ZFX-03, ZFX-04, ZFX-05, ZFX-06, ZFX-07, ZFX-08, ZFX-09, ZFX-10), and an import of a module whose shim has several targets is split by name, each binding going to the deep path of its own file (ZFX-11)', () => {
  it('[ZFX-01] a two-module owner moves under src, keeps its mutual import, and a later owner imports it through the package (valid)', () => {
    const root = repoWith();
    expect(exec(root, 'move', '--owner', 'model', '--dry-run')).toStrictEqual({
      code: 0,
      lines: [
        `would move constants.ts -> ${MODEL}/src/constants.ts`,
        `would move errors.ts -> ${MODEL}/src/errors.ts`,
      ],
    });
    expect(textOf(root, `${SRC}/errors.ts`)).toBe(ERRORS);
    expect(exec(root, 'move', '--owner', 'model')).toStrictEqual({
      code: 0,
      lines: [
        `moved constants.ts -> ${MODEL}/src/constants.ts`,
        `moved errors.ts -> ${MODEL}/src/errors.ts`,
      ],
    });
    expect(textOf(root, `${MODEL}/src/errors.ts`)).toBe(ERRORS);
    expect(textOf(root, `${MODEL}/src/constants.ts`)).toBe(CONSTANTS);
    git(root, 'commit', '--quiet', '-m', 'model');
    expect(exec(root, 'move', '--owner', 'ports').code).toBe(0);
    expect(textOf(root, `${PORTS}/src/ports.ts`)).toBe(
      PORTS_TEXT.replace("'./constants.ts'", "'@better-effect/zf-model/internal/constants.ts'"),
    );
    expect(existsSync(path.join(root, `${SRC}/claim.ts`))).toBe(true);
  });

  it('[ZFX-02] a shim lists the values and the types in separate sorted lines, keeps default, and has no comment (valid)', () => {
    const root = repoWith({
      [`${SRC}/constants.ts`]: `${CONSTANTS}export const alpha = 1;\nexport default function main(): void {}\nexport interface Zed {\n  readonly z: number;\n}\nexport type Alpha = number;\n`,
    });
    expect(exec(root, 'move', '--owner', 'model').code).toBe(0);
    expect(textOf(root, `${SRC}/constants.ts`)).toBe(
      "export { LIMIT, alpha, default } from '@better-effect/zf-model/internal/constants.ts';\nexport type { Alpha, Mode, Zed } from '@better-effect/zf-model/internal/constants.ts';\n",
    );
    expect(textOf(root, `${SRC}/errors.ts`)).toBe(
      "export { fail } from '@better-effect/zf-model/internal/errors.ts';\n",
    );
  });

  it('[ZFX-03] the shim names every export of the module, including a renamed re-export and a type re-export (valid)', () => {
    const root = repoWith({
      [`${SRC}/errors.ts`]: `${ERRORS}export { LIMIT as LIMIT_ALIAS } from './constants.ts';\nexport type { Mode } from './constants.ts';\n`,
    });
    expect(exec(root, 'move', '--owner', 'model').code).toBe(0);
    expect(textOf(root, `${SRC}/errors.ts`)).toBe(
      "export { LIMIT_ALIAS, fail } from '@better-effect/zf-model/internal/errors.ts';\nexport type { Mode } from '@better-effect/zf-model/internal/errors.ts';\n",
    );
  });

  it('[ZFX-04] an import of an owner that is not extracted stops the move with exit 2, names the edge and touches nothing (invalid)', () => {
    const root = repoWith();
    expect(exec(root, 'move', '--owner', 'ports')).toStrictEqual({
      code: 2,
      lines: ['ports.ts -> constants.ts (model)'],
    });
    expect(textOf(root, `${SRC}/ports.ts`)).toBe(PORTS_TEXT);
    expect(git(root, 'status', '--porcelain')).toBe('');
    expect(existsSync(path.join(root, `${PORTS}/src`))).toBe(false);
  });

  it('[ZFX-05] a module that the table does not list, and a listed module without a file, stop the move (invalid)', () => {
    const unlisted = repoWith({
      [`${SRC}/claim.ts`]: "import { x } from './mystery.ts';\nexport const y = x;\n",
    });
    expect(exec(unlisted, 'move', '--owner', 'claims')).toStrictEqual({
      code: 2,
      lines: ['claim.ts -> mystery.ts (not in the owner table)'],
    });
    const ghost = repoWith({
      [TABLE]: TABLE_TEXT.replace("['constants', 'errors']", "['constants', 'errors', 'ghost']"),
    });
    expect(exec(ghost, 'move', '--owner', 'model')).toStrictEqual({
      code: 2,
      lines: ['ghost.ts: the module file is missing'],
    });
  });

  it('[ZFX-06] specs moves a spec and rewrites its imports, and refuses a spec that needs support files or a module that is not extracted (invalid)', () => {
    const root = repoWith({
      [`${TESTS}/agent-director-constants.spec.ts`]:
        "import { LIMIT } from '../agent-director/src/constants.ts';\nimport { fail } from '../agent-director/src/errors.ts';\nexport const both = [LIMIT, fail];\n",
      [`${TESTS}/agent-director-ports.spec.ts`]:
        "import { Port } from '../agent-director/src/ports.ts';\nexport type P = Port;\n",
      [`${TESTS}/agent-director-bench.spec.ts`]:
        "import { bench } from './support/agent-director/bench.ts';\nexport const b = bench;\n",
    });
    expect(exec(root, 'move', '--owner', 'model').code).toBe(0);
    git(root, 'commit', '--quiet', '-m', 'model');
    expect(exec(root, 'specs', '--owner', 'model', '--names', 'constants')).toStrictEqual({
      code: 0,
      lines: [`moved ${TESTS}/agent-director-constants.spec.ts -> ${MODEL}/test/constants.spec.ts`],
    });
    expect(textOf(root, `${MODEL}/test/constants.spec.ts`)).toBe(
      "import { LIMIT } from '../src/constants.ts';\nimport { fail } from '../src/errors.ts';\nexport const both = [LIMIT, fail];\n",
    );
    expect(exec(root, 'specs', '--owner', 'claims', '--names', 'ports')).toStrictEqual({
      code: 2,
      lines: ['agent-director-ports.spec.ts -> ports.ts (ports)'],
    });
    expect(exec(root, 'specs', '--owner', 'model', '--names', 'bench')).toStrictEqual({
      code: 2,
      lines: [
        "agent-director-bench.spec.ts: the import './support/agent-director/bench.ts' is not a module of agent-director/src",
      ],
    });
  });

  it('[ZFX-07] check reports a shim with another statement and a moved file whose relative import leaves the package or names an undeclared package (invalid)', () => {
    const root = repoWith();
    expect(exec(root, 'check', '--owner', 'model').code).toBe(1);
    expect(exec(root, 'move', '--owner', 'model').code).toBe(0);
    expect(exec(root, 'check', '--owner', 'model')).toStrictEqual({
      code: 0,
      lines: ['zf-extract check: model: 0 problems'],
    });
    write(
      root,
      `${SRC}/errors.ts`,
      "export { fail } from '@better-effect/zf-model/internal/errors.ts';\nexport const extra = 1;\n",
    );
    write(
      root,
      `${MODEL}/src/errors.ts`,
      "import { other } from '../../other.ts';\nimport { state } from '@better-effect/zf-state/internal/state-cell.ts';\nexport const both = [other, state];\n",
    );
    expect(exec(root, 'check', '--owner', 'model')).toStrictEqual({
      code: 1,
      lines: [
        'errors.ts: not an export-from line: export const extra = 1;',
        "src/errors.ts: the relative import '../../other.ts' leaves the package",
        'src/errors.ts: @better-effect/zf-state is not a declared dependency',
      ],
    });
  });

  it('[ZFX-08] deps lists the package imports of an owner that its manifest does not declare yet (valid)', () => {
    const root = repoWith();
    expect(exec(root, 'deps', '--owner', 'ports')).toStrictEqual({
      code: 0,
      lines: ['ports: @better-effect/zf-model'],
    });
    expect(exec(root, 'deps', '--owner', 'model')).toStrictEqual({ code: 0, lines: [] });
  });

  it('[ZFX-09] a file that reads import.meta.dirname or imports a non-module file is moved and reported as a fix by hand (exceptional)', () => {
    const root = repoWith({
      [`${SRC}/errors.ts`]: `${ERRORS}export const here = import.meta.dirname;\nexport const data = import('./data.json');\n`,
    });
    expect(exec(root, 'move', '--owner', 'model')).toStrictEqual({
      code: 0,
      lines: [
        `moved constants.ts -> ${MODEL}/src/constants.ts`,
        `moved errors.ts -> ${MODEL}/src/errors.ts`,
        "fix by hand: errors.ts: the import './data.json' is not a module of src",
        'fix by hand: errors.ts: import.meta.dirname',
      ],
    });
    expect(existsSync(path.join(root, `${MODEL}/src/errors.ts`))).toBe(true);
  });

  it('[ZFX-10] an unreadable owner table, an unknown owner and a dirty work tree stop with exit 2 (exceptional)', () => {
    const root = repoWith();
    expect(exec(root, 'move', '--owner', 'nobody')).toStrictEqual({
      code: 2,
      lines: [
        'usage: node --conditions=@better-effect/source tools/scripts/zf-extract.ts <move|specs|check|deps> --owner <owner> [--names a,b] [--dry-run]',
      ],
    });
    write(root, `${SRC}/constants.ts`, `${CONSTANTS}export const dirty = true;\n`);
    expect(exec(root, 'move', '--owner', 'model')).toStrictEqual({
      code: 2,
      lines: [`zf-extract: the work tree has changes in: ${SRC}/constants.ts`],
    });
    rmSync(path.join(root, TABLE));
    expect(exec(root, 'move', '--owner', 'model')).toStrictEqual({
      code: 2,
      lines: [`zf-extract: the owner table ${TABLE} is not readable`],
    });
  });

  it('[ZFX-11] an import of a module with a multi-target shim is split by name into one import per target, and a default import or an unknown name stops the move (valid, invalid)', () => {
    const shim =
      "export { run } from '@better-effect/zf-ports/internal/exec.ts';\nexport type { Exec } from '@better-effect/zf-ports/internal/exec.ts';\nexport type { Tracker } from '@better-effect/zf-ports/internal/tracker.ts';\n";
    const claim =
      "import { run, type Exec } from './ports.ts';\nimport type { Tracker as Track } from './ports.ts';\nexport { run as again } from './ports.ts';\nexport const claimed = (e: Exec, t: Track): number => run(e, t);\n";
    const root = repoWith({
      [`${SRC}/ports.ts`]: shim,
      [`${SRC}/claim.ts`]: claim,
      [`${TESTS}/agent-director-claim.spec.ts`]:
        "import type { Tracker } from '../agent-director/src/ports.ts';\nexport type T = Tracker;\n",
    });
    expect(exec(root, 'move', '--owner', 'claims').code).toBe(0);
    expect(textOf(root, 'ze-factory/domain/claims/src/claim.ts')).toBe(
      "import { run } from '@better-effect/zf-ports/internal/exec.ts';\nimport type { Exec } from '@better-effect/zf-ports/internal/exec.ts';\nimport type { Tracker as Track } from '@better-effect/zf-ports/internal/tracker.ts';\nexport { run as again } from '@better-effect/zf-ports/internal/exec.ts';\nexport const claimed = (e: Exec, t: Track): number => run(e, t);\n",
    );
    git(root, 'commit', '--quiet', '-m', 'claims');
    expect(exec(root, 'specs', '--owner', 'claims', '--names', 'claim').code).toBe(0);
    expect(textOf(root, 'ze-factory/domain/claims/test/claim.spec.ts')).toBe(
      "import type { Tracker } from '@better-effect/zf-ports/internal/tracker.ts';\nexport type T = Tracker;\n",
    );
    const odd = repoWith({
      [`${SRC}/ports.ts`]: shim,
      [`${SRC}/claim.ts`]:
        "import ports, { Nope } from './ports.ts';\nimport * as all from './ports.ts';\nexport const x = [ports, Nope, all];\n",
    });
    expect(exec(odd, 'move', '--owner', 'claims')).toStrictEqual({
      code: 2,
      lines: [
        'claim.ts -> ./ports.ts: a default, namespace or star form of a split module',
        'claim.ts -> ./ports.ts: a default, namespace or star form of a split module',
      ],
    });
    const unknown = repoWith({
      [`${SRC}/ports.ts`]: shim,
      [`${SRC}/claim.ts`]: "import type { Nope } from './ports.ts';\nexport type X = Nope;\n",
    });
    expect(exec(unknown, 'move', '--owner', 'claims')).toStrictEqual({
      code: 2,
      lines: ["claim.ts -> ./ports.ts: 'Nope' is not exported by the split module"],
    });
  });
});
