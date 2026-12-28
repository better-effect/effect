import { describe, it } from '@rstest/core';
import {
  ALL_KINDS,
  IMPORT_CORE,
  LOST_KINDS,
  expectRepaired,
  expectSilent,
  lines,
} from '../support/result-lint.ts';

const PRELUDE = lines(
  IMPORT_CORE,
  "import type { Result } from '@better-effect/core';",
  'type R = Result<number, string>;',
  "type Lost = Exclude<R, { kind: 'ok' }>;",
);
const EARLY = "if (r.kind === 'ok') return r.value;";
const STORED = "const failed = r.kind === 'failure'; if (failed) return 1;";
const ONLY_FAILURE = "if (r.kind !== 'failure') return 0;";
const EXHAUSTED = lines(
  "if (r.kind === 'failure') return 0;",
  "if (r.kind === 'defect') return 1;",
  "if (r.kind === 'aborted') return 2;",
  'void (r satisfies never);',
);

function read(parameters: string, ...body: string[]): string {
  return lines(PRELUDE, `export function read(${parameters}) {`, ...body, '}');
}

function returned(parameters: string, before: string, call: string): string {
  return read(parameters, before, `return ${call};`);
}

const FIELDS = ['static text', 'text', 'static accessor text', 'accessor text'];

function box(field: string, value: string): string {
  const member =
    field === 'nested' ? `static inner = class { text = ${value}; }` : `${field} = ${value}`;
  return `String(class Box { ${member}; })`;
}

interface FieldCase {
  readonly field: string;
  readonly message: string;
  readonly call: string;
}

function eachField(check: (item: FieldCase) => void): void {
  for (const field of [...FIELDS, 'nested']) {
    const message = box(field, 'r.kind');
    check({ field, message, call: `unreachable(${message})` });
  }
}

describe('[no-unreachable-rethrow] an initializer in the message', () => {
  it('[NUR-133] [regression] a switch keeps the exact guarded kind', () => {
    eachField(({ call }) => {
      const code = read(
        'r: R',
        'switch (r.kind) {',
        "case 'defect':",
        `return ${call};`,
        '}',
        'return 0;',
      );
      expectRepaired(code, call, { kinds: 'defect' });
    });
  });

  it('[NUR-108] an early return excludes ok at call entry', () => {
    eachField(({ call }) => {
      expectRepaired(returned('r: R', EARLY, call), call);
    });
  });

  it('[NUR-109] the declared result already excludes ok', () => {
    eachField(({ call }) => {
      expectRepaired(returned('r: Lost', '', call), call);
    });
  });

  it('[NUR-110] only a defect reaches the call', () => {
    eachField(({ call }) => {
      const code = returned('r: Lost', "if (r.kind !== 'defect') return 0;", call);
      expectRepaired(code, call, { kinds: 'defect' });
    });
  });

  it('[NUR-111] only an abort reaches the call', () => {
    eachField(({ call }) => {
      const code = returned('r: Lost', "if (r.kind !== 'aborted') return 0;", call);
      expectRepaired(code, call, { kinds: 'aborted' });
    });
  });

  it('[NUR-112] stored and direct tests apply together', () => {
    eachField(({ call }) => {
      expectRepaired(returned('r: R', lines(EARLY, STORED), call), call, { kinds: LOST_KINDS });
    });
  });

  it('[NUR-113] the full member path identifies the result', () => {
    eachField(({ field }) => {
      const result = 'outcome.result';
      const target = `unreachable(${box(field, 'outcome.result.kind')})`;
      const before = "if (outcome.result.kind === 'ok') return 0;";
      const code = returned('outcome: { readonly result: R }', before, target);
      expectRepaired(code, target, { result });
    });
  });

  it('[NUR-114] a repeated read preserves the same result', () => {
    eachField(({ field }) => {
      const target = `unreachable(${box(field, 'r.kind + r.kind')})`;
      expectRepaired(returned('r: R', EARLY, target), target);
    });
  });

  it('[NUR-115] a later direct read cannot replace the first result', () => {
    eachField(({ message }) => {
      const target = `unreachable(${message} + other.kind)`;
      expectRepaired(returned('r: R, other: Lost', EARLY, target), target);
    });
  });

  it('[NUR-116] [regression] a direct read can come first', () => {
    eachField(({ message }) => {
      const target = `unreachable(other.kind + ${message})`;
      const code = returned('r: R, other: Lost', EARLY, target);
      expectRepaired(code, target, { result: 'other', kinds: ALL_KINDS });
    });
  });

  it('[NUR-117] [regression] a surrounding guard narrows the argument', () => {
    eachField(({ call }) => {
      expectRepaired(read('r: R', `if (r.kind !== 'ok') return ${call};`, 'return 0;'), call);
    });
  });

  it('[NUR-118] [regression] failure alone is silent', () => {
    eachField(({ call }) => {
      expectSilent(returned('r: Lost', ONLY_FAILURE, call));
    });
  });

  it('[NUR-119] [regression] exhausted results are silent', () => {
    eachField(({ call }) => {
      expectSilent(returned('r: Lost', EXHAUSTED, call));
    });
  });

  it('[NUR-120] failure in the first position rules out a competing result', () => {
    eachField(({ message }) => {
      const target = `unreachable(${message} + other.kind)`;
      expectSilent(returned('r: Lost, other: Lost', ONLY_FAILURE, target));
    });
  });

  it('[NUR-121] [regression] reassignment can restore ok', () => {
    eachField(({ call }) => {
      expectSilent(returned('r: R, next: R', lines(EARLY, 'r = next;'), call));
    });
  });

  it('[NUR-130] a stored condition can precede the enclosing guard', () => {
    eachField(({ call }) => {
      const code = read(
        'r: R',
        "const failed = r.kind === 'failure';",
        "if (r.kind !== 'ok') {",
        'if (failed) return 1;',
        `return ${call};`,
        '}',
        'return 0;',
      );
      expectRepaired(code, call, { kinds: LOST_KINDS });
    });
  });

  it('[NUR-131] [regression] a comparison inside the argument cannot prove the result', () => {
    eachField(({ field }) => {
      const target = `unreachable(${box(field, "r.kind !== 'ok' ? r.kind : 'ok'")})`;
      expectSilent(returned('r: R', '', target));
    });
  });

  it('[NUR-132] [regression] a missing payload prevents a suggestion and a report', () => {
    eachField(({ call }) => {
      expectSilent(returned("r: { kind: 'defect', defect?: unknown }", '', call));
    });
  });

  it('[NUR-122] [regression] a conditional write invalidates an earlier exit', () => {
    eachField(({ call }) => {
      const before = lines(EARLY, 'if (flag) r = next;');
      expectSilent(returned('r: R, next: R, flag: boolean', before, call));
    });
  });
});

describe('[no-unreachable-rethrow] the exits before an initializer in the message', () => {
  it('[NUR-134] an exit on either of two kinds excludes both', () => {
    eachField(({ call }) => {
      const before = "if (r.kind === 'ok' || r.kind === 'failure') return 0;";
      expectRepaired(returned('r: R', before, call), call, { kinds: LOST_KINDS });
    });
  });

  it('[NUR-135] an earlier switch excludes each case that returns', () => {
    eachField(({ call }) => {
      const before = "switch (r.kind) { case 'ok': case 'failure': return 0; }";
      expectRepaired(returned('r: R', before, call), call, { kinds: LOST_KINDS });
    });
  });

  it('[NUR-136] continue and break leave the path to the call', () => {
    eachField(({ call }) => {
      for (const exit of ['continue', 'break']) {
        const loop = `for (const r of list) { if (r.kind === 'ok') ${exit}; return ${call}; }`;
        expectRepaired(read('list: readonly R[]', loop, 'return 0;'), call);
      }
    });
  });

  it('[NUR-137] [regression] a type predicate gives no proof', () => {
    eachField(({ call }) => {
      const parameters = 'r: R, isLost: (value: R) => value is Lost';
      expectSilent(returned(parameters, 'if (!isLost(r)) return 0;', call));
    });
  });

  it('[NUR-138] [regression] an unknown exit never names a kind that cannot reach the call', () => {
    eachField(({ call }) => {
      const parameters =
        "r: Lost, isFailure: (value: Lost) => value is Extract<Lost, { kind: 'failure' }>";
      expectSilent(returned(parameters, 'if (isFailure(r)) return 0;', call));
    });
  });

  it('[NUR-139] a negated test with two comparisons excludes both kinds', () => {
    eachField(({ call }) => {
      const before = "if (!(r.kind !== 'ok' && r.kind !== 'failure')) return 0;";
      expectRepaired(returned('r: R', before, call), call, { kinds: LOST_KINDS });
    });
  });

  it('[NUR-140] [regression] an exit that also needs a flag gives no proof', () => {
    eachField(({ call }) => {
      const before = "if (r.kind === 'failure' && flag) return 0;";
      expectSilent(returned('r: Lost, flag: boolean', before, call));
    });
  });

  it('[NUR-141] a default clause excludes the kinds of the other clauses', () => {
    eachField(({ call }) => {
      const code = read(
        'r: R',
        'switch (r.kind) {',
        "case 'ok':",
        'return 0;',
        'default:',
        `return ${call};`,
        '}',
      );
      expectRepaired(code, call);
    });
  });

  it('[NUR-142] [regression] a stored test of a mutable member gives no proof', () => {
    eachField(({ field }) => {
      const before = "const done = outcome.result.kind === 'ok'; if (done) return 0;";
      const target = `unreachable(${box(field, 'outcome.result.kind')})`;
      expectSilent(returned('outcome: { result: R }', before, target));
    });
  });

  it('[NUR-143] [regression] a later write in the same loop can restore ok', () => {
    eachField(({ call }) => {
      const loop = `while (flag) { if (stop) return ${call}; r = next; }`;
      expectSilent(read('r: R, next: R, flag: boolean, stop: boolean', EARLY, loop, 'return 0;'));
    });
  });

  it('[NUR-144] [regression] an assertion call gives no proof', () => {
    eachField(({ call }) => {
      const parameters =
        "r: Lost, check: (value: Lost) => asserts value is Exclude<Lost, { kind: 'failure' }>";
      expectSilent(returned(parameters, 'check(r);', call));
    });
  });

  it('[NUR-145] [regression] a case that can break keeps its kind', () => {
    eachField(({ call }) => {
      const before = "switch (r.kind) { case 'ok': if (flag) break; return 0; }";
      expectSilent(returned('r: R, flag: boolean', before, call));
    });
  });

  it('[NUR-146] [regression] an exit outside the function of the call gives no proof', () => {
    eachField(({ call }) => {
      expectSilent(read('r: Lost', "if (r.kind === 'failure') return 0;", `return () => ${call};`));
    });
  });

  it('[NUR-147] a short circuit before the call excludes its kind', () => {
    eachField(({ call }) => {
      expectRepaired(read('r: R', `return r.kind === 'ok' || ${call};`), call);
    });
  });

  it('[NUR-148] [regression] a case that falls into the default clause keeps its kind', () => {
    eachField(({ call }) => {
      const code = read(
        'r: R, note: () => void',
        'switch (r.kind) {',
        "case 'ok':",
        'note();',
        'default:',
        `return ${call};`,
        '}',
      );
      expectSilent(code);
    });
  });

  it('[NUR-149] [regression] an earlier case that falls into a leaving default gives no proof', () => {
    eachField(({ call }) => {
      const before =
        "switch (r.kind) { case 'defect': break; case 'failure': note(); default: return 0; }";
      expectSilent(returned('r: R, note: () => void', before, call));
    });
  });

  it('[NUR-150] [regression] a write earlier in the same statement can restore ok', () => {
    eachField(({ call }) => {
      expectSilent(returned('r: R, next: R', EARLY, `[(r = next), ${call}]`));
    });
  });

  it('[NUR-151] [regression] a write in a try block can restore ok in its catch clause', () => {
    eachField(({ call }) => {
      const attempt = `try { r = next; note(); } catch { return ${call}; }`;
      expectSilent(read('r: R, next: R, note: () => void', EARLY, attempt, 'return 0;'));
    });
  });

  it('[NUR-152] a comparison on the left of && excludes ok', () => {
    eachField(({ call }) => {
      expectRepaired(read('r: R', `return r.kind !== 'ok' && ${call};`), call);
    });
  });

  it('[NUR-153] a throw excludes the ok kind', () => {
    eachField(({ call }) => {
      const before = "if (r.kind === 'ok') throw new Error('ok');";
      expectRepaired(returned('r: R', before, call), call);
    });
  });

  it('[NUR-154] an exit in the else branch excludes ok', () => {
    eachField(({ call }) => {
      const before = "if (r.kind !== 'ok') note(); else return 0;";
      expectRepaired(returned('r: R, note: () => void', before, call), call);
    });
  });

  it('[NUR-155] a leaving default preserves the kinds of cases that stay', () => {
    eachField(({ call }) => {
      const before = "switch (r.kind) { case 'defect': break; default: return 0; }";
      expectRepaired(returned('r: R', before, call), call, { kinds: 'defect' });
    });
  });

  it('[NUR-156] [regression] a break at the end of a case keeps its kind', () => {
    eachField(({ call }) => {
      const before = "switch (r.kind) { case 'ok': break; case 'failure': return 0; }";
      expectSilent(returned('r: R', before, call));
    });
  });

  it('[NUR-157] [regression] a typed stored test gives no proof', () => {
    eachField(({ call }) => {
      const before = "const done: boolean = r.kind === 'ok'; if (done) return 0;";
      expectSilent(returned('r: R', before, call));
    });
  });

  it('[NUR-158] [regression] a stored test invalidated by a later write gives no proof', () => {
    eachField(({ call }) => {
      const before = "const done = r.kind === 'ok'; if (done) return 0;";
      const after = `if (flag) return ${call}; r = next; return r.kind;`;
      expectSilent(read('r: R, next: R, flag: boolean', before, after));
    });
  });

  it('[NUR-159] [regression] a typed root with an initializer gives no proof', () => {
    eachField(({ call }) => {
      const parameters = "failed: Extract<Lost, { kind: 'failure' }>";
      expectSilent(returned(parameters, 'const r: Lost = failed;', call));
    });
  });

  it('[NUR-160] [regression] a root outside the static block gives no proof', () => {
    eachField(({ call }) => {
      const before = "if (r.kind === 'failure') return 0;";
      expectSilent(read('r: Lost', before, `return class { static { ${call}; } };`));
    });
  });

  it('[NUR-161] [regression] a root outside the initializer gives no proof', () => {
    eachField(({ call }) => {
      const before = "if (r.kind === 'failure') return 0;";
      expectSilent(read('r: Lost', before, `return class { text: string = ${call}; };`));
    });
  });
});

function inside(field: string, value: string): string {
  return read(
    'r: R',
    "if (r.kind !== 'ok') {",
    `return class Box { ${field}: string = ${value}; };`,
    '}',
    'return 0;',
  );
}

describe('[no-unreachable-rethrow] a call in an initializer', () => {
  it('[NUR-123] a static accessor cannot borrow an outer guard', () => {
    expectSilent(inside('static accessor text', "unreachable('plain')"));
  });

  it('[NUR-124] an instance accessor cannot borrow an outer guard', () => {
    expectSilent(inside('accessor text', "unreachable('plain')"));
  });

  it('[NUR-125] [regression] ordinary fields cannot borrow an outer guard', () => {
    for (const field of ['text', 'static text']) {
      expectSilent(inside(field, "unreachable('plain')"));
    }
  });

  it('[NUR-126] [regression] a direct read in an initializer can still include ok', () => {
    for (const field of FIELDS) expectSilent(inside(field, 'unreachable(String(r.kind))'));
  });

  it('[NUR-127] [regression] an accessor can use a guard inside its own initializer', () => {
    const call = "unreachable('plain')";
    for (const field of ['accessor text', 'static accessor text']) {
      const code = inside(field, `r.kind !== 'ok' ? ${call} : 'ok'`);
      expectRepaired(code, call);
    }
  });

  it('[NUR-128] [regression] the class name cannot escape the message', () => {
    const call =
      'unreachable(String(class Box { static result = r; static text = Box.result.kind; }))';
    expectSilent(returned('r: Lost', '', call));
  });

  it('[NUR-129] [regression] a nested function body supplies no read', () => {
    const call = 'unreachable(String(class Box { text = () => r.kind; }))';
    expectSilent(returned('r: R', EARLY, call));
  });
});
