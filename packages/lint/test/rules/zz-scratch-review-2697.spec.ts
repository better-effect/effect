import { expect, it } from '@rstest/core';
import { applied, compileErrorsOf, lint, lines } from '../support/result-lint.ts';

const header = lines(
  "import { unreachable, type Result } from '@better-effect/core';",
  'type R = Result<number, string>;',
  "type Lost = Exclude<R, {kind: 'ok'}>;",
);
const all = 'failure, defect, aborted';
const lost = 'defect, aborted';
const early = "if (r.kind === 'ok') return 0;";
const stored = "const ok = r.kind === 'ok';";
const box = 'unreachable(String(class Box { static text = r.kind; }))';
const member = box.replace('r.kind', 'box.value.kind');
const boxed = 'box: {value:R}';

function probe(name: string, body: string, want = '', parameters = 'r: R', call = box) {
  it(name, () => {
    const source = lines(
      header,
      'export function read(' + parameters + ', next: R, flag: boolean, on: boolean) {',
      body.replace('@', call),
      '}',
    );
    const before = compileErrorsOf(source);
    const found = lint(source);
    const output = applied(source);
    const actual = {
      before,
      reports: found.map((item) => /of kind (.*?), so/.exec(item.message)?.[1] ?? item.message),
      edit: output !== source,
      after: compileErrorsOf(output),
    };
    expect(actual).toStrictEqual({
      before: [],
      reports: want ? [want] : [],
      edit: !!want,
      after: [],
    });
  });
}

probe('A01', stored + 'if (ok) return 0; return @;', all);
probe('A02', stored + 'const done = ok; if (done) return 0; return @;');
probe('A03', stored + 'const bad = !ok; return bad ? @ : 0;');
probe('A04', stored + 'const a=ok,b=a,c=b; if (c) return 0; return @;');
probe('A05', stored + 'const a=ok,b=a,c=b; return c || @;');
probe(
  'A06',
  stored + "const failed = r.kind === 'failure'; if (ok || failed) return 0; return @;",
  lost,
);
it('A09', () => {
  const code = lines(
    header,
    'export function read(r:R) {',
    stored,
    'const loop = ok || loop; if (loop) return 0; return ' + box + '; }',
  );
  expect(lint(code)).toStrictEqual([]);
});
probe('A12', stored + 'const done=ok; if(done || done) return 0; return @;');
probe('B01', stored + 'return ok || @;', all);
probe('B02', stored + 'return ok ?? @;');
probe('B04', early + 'const value = flag ? 1 : undefined; return value ?? @;', all);
probe('B09', "const failed = r.kind === 'failure'; return failed ?? @;", '', 'r: Lost');
probe('C02', early + 'switch(flag) { case true: return @; } return 0;', all);
probe('C03', early + 'switch(flag) { default: return @; }', all);
probe('C04', "switch(r.kind) { case 'ok': return 0; case 'failure': break; } return @;", all);
probe(
  'C05',
  "switch(r.kind) { case 'ok': return 0; case 'failure': if (flag) break; return 1; } return @;",
);
probe(
  'C06',
  "switch(r.kind) { case (r=next, 'ok'): return 0; case 'defect': if(flag && on) return @; } return 0;",
);
probe(
  'C08',
  "switch(r.kind) { case 'ok': return 0; case (r=next, 'failure'): default: return @; }",
);
probe('C09', "switch(r.kind) { case 'ok': return 0; case 'failure': default: return @; }", all);
probe('C10', early + 'switch(flag) { case (r=next, true): return @; } return 0;');
probe(
  'C12',
  "switch(r.kind) { case (r=next, 'ok'): return 0; case 'defect': return @; } return 0;",
);
probe(
  'C14',
  "if(r.kind==='failure') return 0; switch(flag){case true: return @;} return 0;",
  lost,
  'r: Lost',
);
probe('D01', early + 'while(flag){if(on) return @;} return 0;', all);
probe(
  'D03',
  "const alias=box; if(box.value.kind === 'ok') return 0; while(flag){if(on) return @; alias.value = next;} return 0;",
  '',
  boxed,
  member,
);
probe(
  'D04',
  "const alias=box; if(box.value.kind === 'ok') return 0; const result=(alias.value=next); return @;",
  '',
  boxed,
  member,
);
probe(
  'D06',
  "for(let r=load();flag;r=next){if(r.kind==='ok') continue; return @;} return 0;",
  all,
  'load: () => R',
);
probe(
  'D08',
  "const alias=box; const other=alias; if(box.value.kind === 'ok') return 0; const result=(other.value=next); return @;",
  '',
  boxed,
  member,
);
probe(
  'D09',
  "if(box.value.kind === 'ok') return 0; const result=(other.value=next); return @;",
  all,
  'box: {value:R}, other: {value:R}',
  member,
);
probe('D11', 'const r=load(), outcome=@; return outcome;', all, 'load: () => Lost');
probe('D12', 'const r=load(); const outcome=@; return outcome;', all, 'load: () => Lost');
