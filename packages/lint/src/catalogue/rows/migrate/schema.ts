import type { CatalogueRow } from '../../row-types.ts';
import { migrate } from '../factory.ts';

const SEE_RULE = 'see `#rule-migrate-schema`';

export const SCHEMA_ROWS: readonly CatalogueRow[] = Object.freeze([
  Object.freeze(
    migrate(
      'migrate-schema',
      'Effect Schema values, decoding and issue reads become zod/mini and @better-effect/schema',
      'fix',
      {
        autoStruct: [
          'An Effect struct schema has a direct counterpart',
          `Write \`z.object({ ... })\` from \`zod/mini\`; ${SEE_RULE}`,
        ],
        autoString: [
          'An Effect string schema has a direct counterpart',
          `Write \`z.string()\`; ${SEE_RULE}`,
        ],
        autoOptionalKey: [
          'An optional key is an optional schema in the shape',
          `Write \`z.optional(schema)\`; ${SEE_RULE}`,
        ],
        autoAnnotate: [
          'A custom message is the `error` parameter of the schema',
          `Pass the message as the \`error\` option, as in \`z.string({ error: 'message' })\`; ${SEE_RULE}`,
        ],
        autoMissingKey: [
          'A message for a missing key is an `error` callback that looks at the input',
          `Write \`z.string({ error: (issue) => (issue.input === undefined ? 'missing key message' : 'type message') })\`; ${SEE_RULE}`,
        ],
        fallbackAnnotate: [
          'This annotation has no counterpart',
          `Write the \`z\` schema by hand without this annotation; ${SEE_RULE}`,
        ],
        autoNonEmpty: [
          'A non-empty check is a minimum length of one',
          `Write \`z.minLength(1, { error: 'message' })\`; ${SEE_RULE}`,
        ],
        autoFilter: [
          'A filter that returns `true` or a message is a refinement',
          `Write \`z.refine<T>(test, { error: 'message' })\`; ${SEE_RULE}`,
        ],
        autoFilterCheck: [
          'A filter that returns `true` or a message, written as a block or with a computed message, is a custom check',
          `Write \`z.check<T>((ctx) => { ... ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true }) })\`, with the function kept as it is; ${SEE_RULE}`,
        ],
        fallbackFilter: [
          'This filter builds its message at run time',
          `Write a \`z.check\` that pushes the issue by hand; ${SEE_RULE}`,
        ],
        autoFilterThrows: [
          'A filter that returns `true` or a message is a refinement; this one can throw, and a throw now ends the decode as a defect, not an issue',
          `Write \`z.refine<T>(test, { error: 'message' })\`; a value the check rejects is an issue, and an exception it throws still propagates as a defect; ${SEE_RULE}`,
        ],
        autoFilterCheckThrows: [
          'A filter that returns `true` or a message, written as a block or with a computed message, is a custom check; this one can throw, and a throw now ends the decode as a defect, not an issue',
          `Write \`z.check<T>((ctx) => { ... ctx.issues.push({ code: 'custom', input: ctx.value, message, continue: true }) })\`, with the function kept as it is; an exception it throws still propagates as a defect; ${SEE_RULE}`,
        ],
        fallbackFilterThrows: [
          'This filter builds its message at run time and can throw; a throw now ends the decode as a defect, not an issue',
          `Write a \`z.check\` that pushes an issue for each value the function rejects; an exception it throws still propagates as a defect; ${SEE_RULE}`,
        ],
        fallbackFilterAsyncOrGenerator: [
          'This filter is an async or generator function: it returns a promise or an iterator, never `true` or a message',
          `Write a synchronous test, as in \`z.refine<T>(test, { error: 'message' })\`, and move async work out of the schema into the op that calls \`decode(schema)(input)\`; an exception the test throws still propagates as a defect; ${SEE_RULE}`,
        ],
        autoSchemaType: [
          'The decoded and encoded types come from the zod types',
          `Write \`z.infer<typeof S>\` and \`z.input<typeof S>\`; ${SEE_RULE}`,
        ],
        autoDecode: [
          'Decoding unknown input is an op that fails with `ParseError`',
          `Write \`decode(schema)(input)\` from \`@better-effect/schema\`; ${SEE_RULE}`,
        ],
        fallbackDecodeSync: [
          'A parse that throws has no counterpart',
          `Write \`decode(schema)(input)\` inside an op, then handle \`ParseError\`; ${SEE_RULE}`,
        ],
        autoSchemaError: [
          'The schema error is `ParseError`',
          `Write \`ParseError\` from \`@better-effect/schema\`; ${SEE_RULE}`,
        ],
        autoErrorIssues: [
          'The parse error carries a flat list `issues`',
          `Read \`error.issues\`; ${SEE_RULE}`,
        ],
        autoIssueFormatter: [
          'The standard-schema formatter is not needed, the issues are already flat',
          `Delete the formatter and read \`issues\` directly; ${SEE_RULE}`,
        ],
        autoIssueRead: [
          'The first issue message is read from `issues` directly',
          `Write \`error.issues[0]?.message\`; ${SEE_RULE}`,
        ],
        autoIssueFormat: [
          'Formatting the whole issue list can expose the rejected input',
          `Write \`formatIssues(error.issues, { includeInput: true })\` and check that the input is not secret; ${SEE_RULE}`,
        ],
        fallbackIssueFormatter: [
          'This formatter is used as a value',
          `Call \`formatIssues(issues)\` by hand; ${SEE_RULE}`,
        ],
        fallbackTransform: [
          'A transformation, class or brand has no automatic rewrite',
          `Write a \`z.codec\` by hand and read the report entry; ${SEE_RULE}`,
        ],
        autoTaggedStruct: [
          'A tagged struct schema is an object schema with a `kind` literal',
          `Write \`z.object({ kind: z.literal('Circle'), ... })\` from \`zod/mini\`; ${SEE_RULE}`,
        ],
        autoTaggedUnion: [
          'A tagged union schema is a discriminated union on `kind`',
          `Write \`z.discriminatedUnion('kind', [Circle, Square])\` from \`zod/mini\`; ${SEE_RULE}`,
        ],
        fallbackTagged: [
          'This tagged schema has no automatic rewrite: it needs a different literal tag for each member, and plain fields with no `kind` and no `_tag`',
          `Write \`z.object({ kind: z.literal('Circle'), ... })\` by hand, and \`z.discriminatedUnion('kind', [...])\` for a union; ${SEE_RULE}`,
        ],
        fallbackTaggedWire: [
          'This tagged schema keeps `_tag`, because `kind` is not safe here: it, or a schema of the same union, is exported, decoded, encoded, used as a value or not mapped, or a comment or another `z` is in the way',
          `Write the \`kind\` schema by hand, with a \`z.codec\` that maps \`_tag\` to \`kind\` where the other side still sends \`_tag\`; ${SEE_RULE}`,
        ],
        fallbackModelClass: [
          'A `Model.Class` has no automatic rewrite yet',
          `Write the sibling schemas by hand: \`User = z.object({ ... })\`, \`UserInsert = z.omit(User, { id: true })\`, \`UserUpdate = z.partial(UserInsert)\`, \`UserJson = z.omit(User, { passwordHash: true })\`, from \`zod/mini\`; ${SEE_RULE}`,
        ],
      },
    ),
  ),
]);
