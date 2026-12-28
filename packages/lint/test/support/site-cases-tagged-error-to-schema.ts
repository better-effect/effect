import type { SiteCase } from './site-case.ts';

export const TAGGED_ERROR_TO_SCHEMA_CASES: readonly SiteCase[] = [
  {
    rule: 'migrate-tagged-error',
    messageId: 'autoDataClass',
    code: 'class Point extends Data.Class<{ x: number }> {}',
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'autoDataError',
    code: 'class Plain extends Data.Error {}',
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'autoTaggedClass',
    code: "export class Tick extends Data.TaggedClass('Tick')<{ at: number }> {}",
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'autoTaggedError',
    code: "class A extends Data.TaggedError('B') {}",
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'autoErrorTagRead',
    code: "class Gone extends NamedError('Gone') {}\nconst is = (e: Gone) => e._tag === 'Gone';",
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'autoErrorTagSwitch',
    code: "class Gone extends NamedError('Gone') {}\nconst is = (e: Gone) => { switch (e._tag) { case 'Gone': return true; } };",
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'fallbackAnonymous',
    code: 'register(class extends Data.Error {});',
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'fallbackDataFields',
    code: "class A extends Data.TaggedClass('A')<Fields> {}\nclass B extends Data.Class<One & Two> {}",
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'fallbackSchemaError',
    code: "class P extends Schema.TaggedError<P>()('P', {}) {}",
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'noteErrorWire',
    code: "class Gone extends NamedError('Gone') {}\nconst wire = (e: unknown) => (e instanceof Gone ? JSON.stringify(e) : '');",
  },
  {
    rule: 'migrate-tagged-error',
    messageId: 'noteEquality',
    code: 'class Point extends Data.Class<{ x: number }> {}',
  },
  {
    rule: 'migrate-time',
    messageId: 'autoClockMover',
    code: "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nconst clock = fakeClock({ now: NOW_MS });\nconst t = op()(async ({ use }) => {\n  await use(TestClock.adjust(1000));\n  await use(TestClock.adjust('2 seconds'));\n  await use(TestClock.setTime(NOW_MS));\n});",
  },
  {
    rule: 'migrate-time',
    messageId: 'autoClockSet',
    code: "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nconst clock = fakeClock({ now: NOW_MS });\nconst t = op()(async ({ use }) => {\n  await use(TestClock.setTime(NOW_MS));\n});",
  },
  {
    rule: 'migrate-time',
    messageId: 'autoDuration',
    code: "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nconst t = Duration.seconds(a + b);",
  },
  {
    rule: 'migrate-time',
    messageId: 'autoFakeClock',
    code: "import { TestClock } from 'effect/testing';\nconst clock = TestClock.layer();",
  },
  {
    rule: 'migrate-time',
    messageId: 'autoNow',
    code: "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nrun(Clock.currentTimeMillis);",
    filename: 'src/sample.ts',
  },
  {
    rule: 'migrate-time',
    messageId: 'autoParseDuration',
    code: "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nconst nap = Effect.sleep(`${n} seconds`);",
  },
  {
    rule: 'migrate-time',
    messageId: 'fallbackClock',
    code: "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nawait use(TestClock.adjust(1000));",
  },
  {
    rule: 'migrate-time',
    messageId: 'pendingInner',
    code: "import { Clock, Duration, Effect, Layer, TestClock } from 'effect';\nconst fixedClock = fakeClock({ now: NOW_MS, sleep: 'real' });\nconst v = await Effect.runPromise(Effect.provide(program, fixedClock));",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoStruct',
    code: "import { Schema } from 'effect';\nconst Req = Schema.Struct({ id: aField });",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoString',
    code: "import { Schema } from 'effect';\nconst Name = Schema.String;",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoOptionalKey',
    code: "import { Schema } from 'effect';\nconst Req = Schema.Struct({ note: Schema.optionalKey(aField) });",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoTaggedStruct',
    code: "import { Schema } from 'effect';\nconst Circle = Schema.TaggedStruct('Circle', { radius: aField });",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoTaggedUnion',
    code: "import { Schema } from 'effect';\nconst Shape = Schema.TaggedUnion({ Circle: { radius: aField }, Dot: {} });",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoAnnotate',
    code: "import { Schema } from 'effect';\nconst Name = Schema.String.annotate({ message: 'Name must be text' });",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoMissingKey',
    code: "import { Schema } from 'effect';\nconst Name = Schema.String.annotateKey({ messageMissingKey: 'Name is required' });",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoNonEmpty',
    code: "import { Schema } from 'effect';\nconst Name = Schema.String.check(Schema.isNonEmpty());",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoFilterCheck',
    code: "import { Schema } from 'effect';\nconst isHttps = Schema.makeFilter<string>((value) => value.startsWith('https://') || `Must be https: ${value}`);",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoFilter',
    code: "import { Schema } from 'effect';\nconst isHttps = Schema.makeFilter<string>((value) => value.startsWith('https://') || 'Must be https');",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoFilterThrows',
    code: "import { Schema } from 'effect';\nconst Email = Schema.makeFilter<string>((value) => isEmail(value) || 'Invalid email');",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoFilterCheckThrows',
    code: "import { Schema } from 'effect';\nconst Name = Schema.makeFilter<string>((value) => { if (value === '') { throw new Error('empty'); } return true; });",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoSchemaType',
    code: "import { Schema } from 'effect';\nconst Req = Schema.Struct({ a: aField });\ntype Domain = typeof Req.Type;",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoDecode',
    code: "import { Schema } from 'effect';\nconst decodeReq = Schema.decodeUnknownEffect(Req);",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoSchemaError',
    code: "import { Schema } from 'effect';\nconst toBad = (error: Schema.SchemaError) => error.message;",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoErrorIssues',
    code: "import { Schema } from 'effect';\nconst toBad = (error: Schema.SchemaError) => error.issue;",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoIssueFormatter',
    code: "import { Schema, SchemaIssue } from 'effect';\nconst format = SchemaIssue.makeFormatterStandardSchemaV1();\nexport const first = (error: Schema.SchemaError) => format(error.issue).issues[0]?.message;",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoIssueRead',
    code: "import { Schema, SchemaIssue } from 'effect';\nconst format = SchemaIssue.makeFormatterStandardSchemaV1();\nexport const first = (error: Schema.SchemaError) => format(error.issue).issues[0]?.message;",
  },
  {
    rule: 'migrate-schema',
    messageId: 'autoIssueFormat',
    code: "import { Schema, SchemaIssue } from 'effect';\nconst format = SchemaIssue.makeFormatterStandardSchemaV1();\nexport const describe = (error: Schema.SchemaError) => format(error.issue);",
  },
];
