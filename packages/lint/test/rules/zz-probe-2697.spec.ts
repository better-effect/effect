import { expect, it } from '@rstest/core';
import { applied, compileErrorsOf, lint, lines, STRICT_DIR } from '../support/result-lint.ts';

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
probe('A04', stored + 'const a=ok,b=a,c=b,d=c,e=d,f=e; if (f) return 0; return @;');
probe('A05', stored + 'const a=ok,b=a,c=b,d=c,e=d,f=e; return f || @;');
probe(
  'A06',
  stored + "const failed = r.kind === 'failure'; if (ok || failed) return 0; return @;",
  lost,
);
probe('A07', "const ok: boolean = r.kind === 'ok'; if (ok) return 0; return @;");
probe('A08', "let ok = r.kind === 'ok'; if (ok) return 0; return @;");
it('A09', () => {
  const code = lines(
    header,
    'export function read(r:R) {',
    stored,
    'const loop = ok || loop; if (loop) return 0; return ' + box + '; }',
  );
  expect(lint(code)).toStrictEqual([]);
});
probe(
  'A10',
  stored + 'const done=ok; if(done) return 0; return @;',
  '',
  'r: R',
  box.replace('static text', 'accessor text'),
);
probe('A11', stored + 'const done=ok; if(!done) return @; return 0;');
probe('A12', stored + 'const done=ok; if(done || done) return 0; return @;');
probe('A13', "const done=!(r.kind !== 'ok'); if(done) return 0; return @;", all);
probe('B01', stored + 'return ok || @;', all);
probe('B02', stored + 'return ok ?? @;');
probe('B03', stored + 'return !ok && @;', all);
probe('B04', early + 'const value = flag ? 1 : undefined; return value ?? @;', all);
probe(
  'B05',
  stored + 'return ok ?? @;',
  '',
  'r: R',
  box.replace('static text', 'static accessor text'),
);
probe('B06', stored + 'return ok ?? @;', '', 'r: R', box.replace('static text', 'text'));
probe('B07', "return r.kind === 'ok' || @;", all);
probe('B08', "return r.kind !== 'ok' && @;", all);
probe('B09', "const failed = r.kind === 'failure'; return failed ?? @;", '', 'r: Lost');
probe('B10', 'const value = flag ? r.kind : undefined; return value ?? @;');
probe('C01', "switch(r.kind) { case 'ok': return 0; default: return @; }", all);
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
  'C07',
  "switch(r.kind) { case (r=next, 'ok'): return 0; case 'defect': return @; } return 0;",
  '',
  'r: R',
  "unreachable('x')",
);
probe(
  'C08',
  "switch(r.kind) { case 'ok': return 0; case (r=next, 'failure'): default: return @; }",
);
probe('C09', "switch(r.kind) { case 'ok': return 0; case 'failure': default: return @; }", all);
probe('C10', early + 'switch(flag) { case (r=next, true): return @; } return 0;');
probe('C11', "switch(r.kind) { case 'ok': return 0; case 'failure': return 1; } return @;", lost);
probe(
  'C12',
  "switch(r.kind) { case (r=next, 'ok'): return 0; case 'defect': return @; } return 0;",
);
probe('C13', early + 'switch(flag) {} return @;', all);
probe(
  'C14',
  "if(r.kind==='failure') return 0; switch(flag){case true: return @;} return 0;",
  lost,
  'r: Lost',
);
probe('D01', early + 'while(flag){if(on) return @;} return 0;', all);
probe(
  'D02',
  "if(box.value.kind === 'ok') return 0; while(flag){if(on) return @; box.value = next;} return 0;",
  '',
  boxed,
  member,
);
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
  'D05',
  "if(box.value.kind === 'ok') return 0; for(;flag;box.value=next){if(on) return @;} return 0;",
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
probe('D07', early + 'while(flag && @) {break;} return 0;', all);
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
probe(
  'D10',
  "if(box.value.kind === 'ok') return 0; const result=(box.value=next); return @;",
  '',
  boxed,
  member,
);
probe('D11', 'const r=load(), outcome=@; return outcome;', all, 'load: () => Lost');
probe('D12', 'const r=load(); const outcome=@; return outcome;', all, 'load: () => Lost');

function strict(name: string, extra: string, message: string, suggestion: boolean) {
  it(name, () => {
    const source = lines(
      "import { unreachable, type Result } from '@better-effect/core';",
      extra,
      "export function read(r: Result<number,string>) { if (r.kind === 'ok') return 0; return unreachable(" +
        message +
        ' + r.kind); }',
    );
    const output = applied(source, STRICT_DIR);
    expect({
      before: compileErrorsOf(source, STRICT_DIR),
      reports: lint(source, true, STRICT_DIR).length,
      edit: output !== source,
      after: compileErrorsOf(output, STRICT_DIR),
    }).toStrictEqual({ before: [], reports: 1, edit: suggestion, after: [] });
  });
}

strict('E01', "function label(n:number):string {return n ? label(n-1) : '';}", 'label(1)', false);
strict('E02', "const label=(n:number):string => n ? label(n-1) : '';", 'label(1)', true);
strict(
  'E03',
  "const label=function(n:number):string {return n ? label(n-1) : '';};",
  'label(1)',
  true,
);
strict(
  'E04',
  "const label=(n:number):string => n ? label(n-1) : ''; export const kept=label(2);",
  'label(1)',
  true,
);
strict('E05', "const label='hi';", 'label', false);
strict(
  'E06',
  "const label={read(n:number):string {return n ? label.read(n-1) : '';}};",
  'label.read(1)',
  true,
);
