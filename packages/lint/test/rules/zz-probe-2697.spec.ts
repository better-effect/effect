import { expect, it } from '@rstest/core';
import { applied, compileErrorsOf, lines, reportsOf } from '../support/result-lint.ts';

const HEAD = lines(
  `import { unreachable } from '@better-effect/core';`,
  `import type { Result } from '@better-effect/core';`,
  `type R = Result<number, string>;`,
  `type Lost = Exclude<R, { kind: 'ok' }>;`,
);
const BASE = `next: R, flag: boolean, on: boolean, note: () => void`;
const ALL = [`failure, defect, aborted`];
const LOST = [`defect, aborted`];
const NONE: string[] = [];
const BOX = `unreachable(String(class Box { static text = r.kind; }))`;
const MEMBER = `unreachable(String(class Box { static text = outcome.result.kind; }))`;

const kinds = (code: string): string[] =>
  reportsOf(code).map(({ message }) => /of kind (.*?), so/.exec(message)?.[1] ?? message);

function probe(name: string, params: string, body: string, want: string[], call = BOX): void {
  it(name, () => {
    const at = (target: string): string =>
      lines(HEAD, `export function read(${params}, ${BASE}) {`, body.replace(`@`, target), `}`);
    const code = at(call);
    const direct = kinds(
      at(call === MEMBER ? `unreachable(outcome.result.kind)` : `unreachable(r.kind)`),
    );
    const got = {
      compile: compileErrorsOf(code),
      direct,
      found: kinds(code),
      edit: compileErrorsOf(applied(code)),
    };
    expect(got).toStrictEqual({ compile: [], direct: want, found: want, edit: [] });
  });
}

probe(`P01 control: early return`, `r: R`, `if (r.kind === 'ok') return 0; return @;`, ALL);
probe(
  `P02 write in the else that stays`,
  `r: R`,
  `if (r.kind === 'ok') { return 0; } else { r = next; } return @;`,
  NONE,
);
probe(
  `P03 write in the then that stays`,
  `r: R`,
  `if (r.kind !== 'ok') { r = next; } else { return 0; } return @;`,
  NONE,
);
probe(
  `P04 write in a case that stays`,
  `r: R`,
  `switch (r.kind) { case 'ok': return 0; case 'failure': r = next; break; } return @;`,
  NONE,
);
probe(
  `P05 write in the clause of the call`,
  `r: R`,
  `switch (r.kind) { case 'ok': return 0; default: r = next; return @; }`,
  NONE,
);
probe(
  `P06 exit in the clause of the call`,
  `r: R`,
  `switch (r.kind) { case 'ok': return 0; default: if (r.kind === 'failure') return 1; return @; }`,
  LOST,
);
probe(
  `P07 defect clause, inner logical test`,
  `r: R`,
  `switch (r.kind) { case 'ok': return 0; case 'defect': if (flag && on) return @; } return 0;`,
  [`defect`],
);
probe(
  `P08 failure clause, inner logical test`,
  `r: R`,
  `switch (r.kind) { case 'ok': return 0; case 'failure': if (flag && on) return @; } return 0;`,
  NONE,
);
probe(
  `P09 break before the case, field message`,
  `r: R`,
  `switch (r.kind) { case 'ok': break; case 'defect': return @; } return 0;`,
  [`defect`],
);
probe(
  `P10 break before the case, plain message`,
  `r: R`,
  `switch (r.kind) { case 'ok': break; case 'defect': return @; } return 0;`,
  [`defect`],
  `unreachable('x')`,
);
probe(
  `P11 inner break before the case, plain message`,
  `r: R`,
  `switch (r.kind) { case 'ok': if (flag) break; return 1; case 'defect': return @; } return 0;`,
  [`defect`],
  `unreachable('x')`,
);
probe(
  `P12 default after a group of two`,
  `r: R`,
  `switch (r.kind) { case 'ok': case 'failure': return 0; default: return @; }`,
  LOST,
);
probe(
  `P13 default clause first`,
  `r: R`,
  `switch (r.kind) { default: return @; case 'ok': return 0; }`,
  ALL,
);
probe(
  `P14 root is a local const`,
  `load: () => R`,
  `const r = load(); if (r.kind === 'ok') return 0; return @;`,
  ALL,
);
probe(
  `P15 root is a destructured const`,
  `box: { readonly r: R }`,
  `const { r } = box; if (r.kind === 'ok') return 0; return @;`,
  ALL,
);
probe(
  `P16 member write later in the loop`,
  `outcome: { result: R }`,
  `if (outcome.result.kind === 'ok') return 0; while (flag) { if (on) return @; outcome.result = next; } return 0;`,
  NONE,
  MEMBER,
);
probe(
  `P17 member write in a declaration`,
  `outcome: { result: R }`,
  `if (outcome.result.kind === 'ok') return 0; const kept = (outcome.result = next); return @;`,
  NONE,
  MEMBER,
);
probe(
  `P18 call in a loop test, write in its body`,
  `r: R`,
  `if (r.kind === 'ok') return 0; while (flag && @) { r = next; } return 0;`,
  NONE,
);
probe(
  `P19 earlier switch, default that stays`,
  `r: R`,
  `switch (r.kind) { case 'ok': return 0; default: break; } return @;`,
  ALL,
);
probe(
  `P20 earlier switch, last case that stays`,
  `r: R`,
  `switch (r.kind) { case 'ok': return 0; case 'failure': note(); } return @;`,
  ALL,
);
probe(
  `P21 typed root with a value in a for head`,
  `failed: Extract<Lost, { kind: 'failure' }>`,
  `for (let r: Lost = failed; flag; ) { return @; } return 0;`,
  NONE,
);
