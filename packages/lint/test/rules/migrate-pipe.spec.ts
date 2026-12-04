import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migratePipeRule } from '../../src/rules/migrate-pipe.ts';

// The feature omits imports from its examples and says the file imports Effect, Layer, Schedule and pipe
// from effect (Background); this header is prepended to code and output of those scenarios.
const HEADER = "import { Effect, Layer, Schedule, pipe } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;

const valid: ValidCase[] = [
  {
    name: '[migrate-pipe] a Node stream pipe is ignored',
    code: withHeader('readable.pipe(writable);'),
  },
  {
    name: '[migrate-pipe] a pipe function that is not the effect one is ignored',
    code: ["import { pipe } from 'ramda';", 'const n = pipe(a, b);'].join('\n'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-pipe] a single pipe argument',
    code: withHeader('x.pipe(Effect.map(f));'),
    errors: [reportAt('autoPipe', 2, 1)],
    output: withHeader('Effect.map(x, f);'),
  },
  {
    name: '[migrate-pipe] several arguments nest left to right',
    code: withHeader('x.pipe(Effect.map(f), Effect.mapError(g));'),
    errors: [report('autoPipe')],
    output: withHeader('Effect.mapError(Effect.map(x, f), g);'),
  },
  {
    name: '[migrate-pipe] the function form pipe from effect',
    code: withHeader('pipe(x, Effect.map(f));'),
    errors: [report('autoPipe')],
    output: withHeader('Effect.map(x, f);'),
  },
  {
    name: '[migrate-pipe] layer pipes',
    code: withHeader('Layer.mergeAll(a, b).pipe(Layer.provideMerge(c));'),
    errors: [report('autoPipe')],
    output: withHeader('Layer.provideMerge(Layer.mergeAll(a, b), c);'),
  },
  {
    name: '[migrate-pipe] a pipeline of retry and catchTag with object arguments',
    code: withHeader(
      [
        'attempt.pipe(',
        '  Effect.retry({ times: 1, schedule: Schedule.spaced(delay) }),',
        "  Effect.catchTag('Busy', (e) => Effect.succeed(e.outcome)),",
        ');',
      ].join('\n'),
    ),
    errors: [report('autoPipe')],
    output: withHeader(
      "Effect.catchTag(Effect.retry(attempt, { times: 1, schedule: Schedule.spaced(delay) }), 'Busy', (e) => Effect.succeed(e.outcome));",
    ),
  },
  {
    name: '[migrate-pipe] a pipeline whose receiver is a call',
    code: withHeader(
      'fanOut(event, startedAt).pipe(Effect.catchTags({ Missing: () => reply(400) }));',
    ),
    errors: [report('autoPipe')],
    output: withHeader(
      'Effect.catchTags(fanOut(event, startedAt), { Missing: () => reply(400) });',
    ),
  },
  {
    name: '[migrate-pipe] a bare member reference as argument',
    code: withHeader('x.pipe(Effect.asVoid);'),
    errors: [report('autoPipe')],
    output: withHeader('Effect.asVoid(x);'),
  },
  {
    name: '[migrate-pipe] the receiver text is moved once and comments inside it are kept',
    code: withHeader(['load(id) // c', '  .pipe(Effect.tap(log));'].join('\n')),
    errors: [report('autoPipe')],
    output: withHeader(['Effect.tap(load(id) // c', ', log);'].join('\n')),
  },
  {
    name: '[migrate-pipe] the inner pipe is rewritten first (pass 1, outer not fixed in the same pass)',
    code: withHeader('a.pipe(Effect.map((v) => v.pipe(Effect.as(1))));'),
    errors: [report('autoPipe'), report('autoPipe')],
    output: withHeader('a.pipe(Effect.map((v) => Effect.as(v, 1)));'),
    followUp: true,
  },
  {
    name: '[migrate-pipe] the inner pipe is rewritten first (pass 2 rewrites the outer pipeline)',
    code: withHeader('a.pipe(Effect.map((v) => Effect.as(v, 1)));'),
    errors: [report('autoPipe')],
    output: withHeader('Effect.map(a, (v) => Effect.as(v, 1));'),
  },
  {
    name: '[migrate-pipe] a namespace import of effect/Effect is recognised',
    code: ["import * as Effect from 'effect/Effect';", 'x.pipe(Effect.map(f));'].join('\n'),
    errors: [report('autoPipe')],
    output: ["import * as Effect from 'effect/Effect';", 'Effect.map(x, f);'].join('\n'),
  },
  {
    name: '[migrate-pipe] an aliased effect namespace is recognised by its local name',
    code: ["import { Effect as E } from 'effect';", 'x.pipe(E.map(f), E.tap(g));'].join('\n'),
    errors: [report('autoPipe')],
    output: ["import { Effect as E } from 'effect';", 'E.tap(E.map(x, f), g);'].join('\n'),
  },
  {
    name: '[migrate-pipe] a pipe on this',
    code: withHeader('class S { run() { return this.job.pipe(Effect.map(f)); } }'),
    errors: [report('autoPipe')],
    output: withHeader('class S { run() { return Effect.map(this.job, f); } }'),
  },
  {
    name: '[migrate-pipe] a sequence-expression receiver keeps its parentheses',
    code: withHeader('(a, b).pipe(Effect.map(f));'),
    errors: [report('autoPipe')],
    output: withHeader('Effect.map((a, b), f);'),
  },
  {
    name: '[migrate-pipe] pipe with zero arguments',
    code: withHeader('const same = x.pipe();'),
    errors: [report('autoPipe')],
    output: withHeader('const same = x;'),
  },
  {
    name: '[migrate-pipe] an argument that is not a dual effect member in a pipeline that has effect members',
    code: withHeader('x.pipe(Effect.map(f), myOperator);'),
    errors: [report('manualPipeArg')],
    output: null,
  },
  {
    name: '[migrate-pipe] spread arguments',
    code: withHeader('Effect.succeed(1).pipe(...ops);'),
    errors: [report('manualPipeShape')],
    output: null,
  },
  {
    name: '[migrate-pipe] optional call',
    code: withHeader('x?.pipe(Effect.map(f));'),
    errors: [report('manualPipeShape')],
    output: null,
  },
];

runRuleCases('migrate-pipe', migratePipeRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
