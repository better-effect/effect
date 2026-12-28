import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateSchemaRule } from '../../src/rules/migrate-schema.ts';

const lines = (...rows: readonly string[]): string => rows.join('\n');
const HEAD_BARREL = "import { Model } from 'effect/unstable/schema';";
const HEAD_SCHEMA = "import { Schema } from 'effect';";
const PLAIN_USER = "class User extends Model.Class<User>('User')({ id: Schema.String }) {}";
const userWith = (fields: string): string =>
  `class User extends Model.Class<User>('User')(${fields}) {}`;
const siblings = (shape: string): string =>
  lines(
    `const User = z.object(${shape});`,
    'type User = z.infer<typeof User>;',
    'const UserInsert = User;',
    'const UserUpdate = User;',
    'const UserJson = User;',
  );
const TYPE_USES: readonly (readonly [string, string])[] = [
  ['an interface that extends it', 'export interface Row extends User { label: string }'],
  ['a class that implements it', "export class Row implements User { id = 'a'; }"],
  ['a type export', 'export type { User };'],
  ['a renamed type export', 'export { type User as UserRow };'],
];
const IMPORT_FORMS: readonly (readonly [string, string, string])[] = [
  [
    'a renamed import of Model',
    "import { Model as M } from 'effect/unstable/schema';",
    "class User extends M.Class<User>('User')({ id: Schema.String }) {}",
  ],
  [
    'a named import of Class',
    "import { Class } from 'effect/unstable/schema/Model';",
    "class User extends Class<User>('User')({ id: Schema.String }) {}",
  ],
  [
    'a namespace import of Model',
    "import * as Model from 'effect/unstable/schema/Model';",
    PLAIN_USER,
  ],
];
const KEPT_FORMS: readonly (readonly [string, ...string[]])[] = [
  [
    'a type argument on a field',
    userWith('{ nick: Schema.optionalKey<typeof Schema.String>(Schema.String) }'),
  ],
  ['a field built with new', userWith('{ address: new Schema.Struct({ street: Schema.String }) }')],
  [
    'a type argument on the self type',
    "class User extends Model.Class<User<string>>('User')({ id: Schema.String }) {}",
  ],
  [
    'a type argument on the fields call',
    "class User extends Model.Class<User>('User')<string>({ id: Schema.String }) {}",
  ],
  [
    'a type argument on the base class',
    "class User extends Model.Class<User>('User')({ id: Schema.String })<string> {}",
  ],
  ['a cast of the fields', userWith('{ id: Schema.String } as const')],
  ['a second name for the class', PLAIN_USER, 'export const Row = User;'],
];

const invalid: InvalidCase[] = [
  {
    name: '[MCL-28] a class that a kept tagged schema decodes is kept too @DL-134',
    code: lines(
      HEAD_SCHEMA,
      HEAD_BARREL,
      "import { fromDecoder } from './fields.ts';",
      PLAIN_USER,
      "export const Circle = Schema.TaggedStruct('Circle', { author: fromDecoder(Schema.decodeUnknownEffect(User)) });",
    ),
    errors: [reportAt('fallbackModelClass', 4, 20), reportAt('fallbackTaggedWire', 5, 23)],
    output: null,
  },
  ...TYPE_USES.map(([reason, row]): InvalidCase => ({
    name: `[MCL-29] [regression] a Model.Class beside ${reason} is four sibling schemas @DL-134`,
    code: lines(HEAD_SCHEMA, HEAD_BARREL, PLAIN_USER, row),
    errors: [report('autoModelClass')],
    output: lines(HEAD_SCHEMA, HEAD_BARREL, siblings('{ id: z.string() }'), row),
  })),
  ...IMPORT_FORMS.map(([reason, head, row]): InvalidCase => ({
    name: `[MCL-30] [regression] a Model.Class with ${reason} is four sibling schemas @DL-134`,
    code: lines(HEAD_SCHEMA, head, row),
    errors: [report('autoModelClass')],
    output: lines(HEAD_SCHEMA, head, siblings('{ id: z.string() }')),
  })),
  {
    name: '[MCL-31] [regression] a Model.Class with no field is four sibling schemas @DL-134',
    code: lines(HEAD_SCHEMA, HEAD_BARREL, userWith('{}')),
    errors: [report('autoModelClass')],
    output: lines(HEAD_SCHEMA, HEAD_BARREL, siblings('{}')),
  },
  ...KEPT_FORMS.map(([reason, ...rows]): InvalidCase => ({
    name: `[MCL-32] [regression] a Model.Class with ${reason} is reported and keeps its text @DL-134`,
    code: lines(HEAD_SCHEMA, HEAD_BARREL, ...rows),
    errors: [report('fallbackModelClass')],
    output: null,
  })),
];

runRuleCases(
  'migrate-schema',
  migrateSchemaRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
