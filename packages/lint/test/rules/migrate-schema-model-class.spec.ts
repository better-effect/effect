import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateSchemaRule } from '../../src/rules/migrate-schema.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const HEAD_BARREL = "import { Model } from 'effect/unstable/schema';";
const HEAD_SCHEMA = "import { Schema } from 'effect';";
const USER_CLASS = "class User extends Model.Class<User>('User')({ id: userId }) {}";
const SCHEMA_FIELDS = '{ id: Schema.String, address: Schema.Struct({ street: Schema.String }) }';

const valid: ValidCase[] = [
  {
    name: '[MCL-06] [regression] a local const named Model is not reported @DL-134',
    code: lines('const Model = { Class: () => 1 };', 'export const a = Model.Class();'),
  },
  {
    name: '[MCL-06] [regression] a Model from another package is not reported @DL-134',
    code: lines("import { Model } from 'other-package';", USER_CLASS),
  },
  {
    name: '[MCL-06] [regression] a Model shadowed by a parameter is not reported @DL-134',
    code: lines(HEAD_BARREL, "export const make = (Model: Other) => Model.Class('User');"),
  },
  {
    name: '[MCL-06] [regression] the Class of another member of the barrel is not reported @DL-134',
    code: lines(
      "import { VariantSchema } from 'effect/unstable/schema';",
      "export const User = VariantSchema.Class('User');",
    ),
  },
  {
    name: '[MCL-06] [regression] a computed read of Class is not reported @DL-134',
    code: lines(HEAD_BARREL, "export const make = Model['Class'];"),
  },
  {
    name: '[MCL-07] [regression] a file with no import of effect is not reported @DL-134',
    code: USER_CLASS,
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[MCL-01] the class form with the barrel import is reported with no fix @DL-134',
    code: lines(HEAD_BARREL, USER_CLASS),
    errors: [reportAt('fallbackModelClass', 2, 20)],
    output: null,
  },
  {
    name: '[MCL-02] the bare call with a namespace import of the Model module is reported @DL-134',
    code: lines(
      "import * as Model from 'effect/unstable/schema/Model';",
      "export const User = Model.Class<User>('User')({ id: userId });",
    ),
    errors: [reportAt('fallbackModelClass', 2, 21)],
    output: null,
  },
  {
    name: '[MCL-02] a default import of the Model module is reported @DL-134',
    code: lines(
      "import Model from 'effect/unstable/schema/Model';",
      "export const User = Model.Class<User>('User')({ id: userId });",
    ),
    errors: [reportAt('fallbackModelClass', 2, 21)],
    output: null,
  },
  {
    name: '[MCL-03] a named import of Class from the Model module is reported at the callee @DL-134',
    code: lines(
      "import { Class } from 'effect/unstable/schema/Model';",
      "export const User = Class<User>('User')({ id: userId });",
    ),
    errors: [reportAt('fallbackModelClass', 2, 21)],
    output: null,
  },
  {
    name: '[MCL-04] an alias of the barrel import is reported @DL-134',
    code: lines(
      "import { Model as M } from 'effect/unstable/schema';",
      "class User extends M.Class<User>('User')({ id: userId }) {}",
    ),
    errors: [reportAt('fallbackModelClass', 2, 20)],
    output: null,
  },
  {
    name: '[MCL-05] two classes in one file are reported once each, in source order @DL-134',
    code: lines(
      HEAD_BARREL,
      USER_CLASS,
      "class Post extends Model.Class<Post>('Post')({ id: postId }) {}",
    ),
    errors: [reportAt('fallbackModelClass', 2, 20), reportAt('fallbackModelClass', 3, 20)],
    output: null,
  },
  {
    name: '[MCL-08] Schema.Class and Schema.Struct keep their reports beside a Model.Class @DL-134',
    code: lines(
      "import { Schema } from 'effect';",
      HEAD_BARREL,
      "class User extends Model.Class<User>('User')({ id: userId }) {}",
      "class Req extends Schema.Class<Req>('Req')({ a: aField }) {}",
      'const Payload = Schema.Struct({ id: Schema.String });',
    ),
    errors: [
      report('fallbackModelClass'),
      report('fallbackTransform'),
      report('autoStruct'),
      report('autoString'),
    ],
    output: lines(
      "import { Schema } from 'effect';",
      HEAD_BARREL,
      "class User extends Model.Class<User>('User')({ id: userId }) {}",
      "class Req extends Schema.Class<Req>('Req')({ a: aField }) {}",
      'const Payload = z.object({ id: z.string() });',
    ),
    followUp: true,
  },
  {
    name: '[MCL-09] a Model.Class with Effect schema fields is reported once and keeps its text @DL-134',
    code: lines(
      HEAD_SCHEMA,
      HEAD_BARREL,
      `class User extends Model.Class<User>('User')(${SCHEMA_FIELDS}) {}`,
    ),
    errors: [reportAt('fallbackModelClass', 3, 20)],
    output: null,
  },
  {
    name: '[MCL-10] a bare Class call with Effect schema fields is reported once and keeps its text @DL-134',
    code: lines(
      HEAD_SCHEMA,
      "import { Class } from 'effect/unstable/schema/Model';",
      `export const User = Class<User>('User')(${SCHEMA_FIELDS});`,
    ),
    errors: [reportAt('fallbackModelClass', 3, 21)],
    output: null,
  },
  {
    name: '[MCL-11] a field schema declared outside the class is still rewritten @DL-134',
    code: lines(
      HEAD_SCHEMA,
      HEAD_BARREL,
      'const id = Schema.String;',
      "class User extends Model.Class<User>('User')({ id }) {}",
    ),
    errors: [reportAt('autoString', 3, 12), reportAt('fallbackModelClass', 4, 20)],
    output: lines(
      HEAD_SCHEMA,
      HEAD_BARREL,
      'const id = z.string();',
      "class User extends Model.Class<User>('User')({ id }) {}",
    ),
    followUp: true,
  },
  {
    name: '[MCL-11] a schema in the class body is still rewritten @DL-134',
    code: lines(
      HEAD_SCHEMA,
      HEAD_BARREL,
      "class User extends Model.Class<User>('User')({ id: Schema.String }) { static label = Schema.String; }",
    ),
    errors: [report('fallbackModelClass'), report('autoString')],
    output: lines(
      HEAD_SCHEMA,
      HEAD_BARREL,
      "class User extends Model.Class<User>('User')({ id: Schema.String }) { static label = z.string(); }",
    ),
    followUp: true,
  },
  {
    name: '[MCL-12] an issue formatter that a Model.Class field calls is kept @DL-134',
    code: lines(
      "import { SchemaIssue } from 'effect';",
      HEAD_BARREL,
      'const format = SchemaIssue.makeFormatterStandardSchemaV1();',
      "class User extends Model.Class<User>('User')({ id: pick((error: Failure) => format(error.issue)) }) {}",
    ),
    errors: [reportAt('fallbackIssueFormatter', 3, 1), reportAt('fallbackModelClass', 4, 20)],
    output: null,
  },
  {
    name: '[MCL-13] a Model.Class inside the fields of another one is reported too @DL-134',
    code: lines(
      HEAD_SCHEMA,
      HEAD_BARREL,
      "class User extends Model.Class<User>('User')({ address: Model.Class<Address>('Address')({ street: Schema.String }) }) {}",
    ),
    errors: [report('fallbackModelClass'), report('fallbackModelClass')],
    output: null,
  },
  {
    name: '[MCL-14] a Model shadowed by a var of a sibling block keeps the fix of its argument @DL-134',
    code: lines(
      HEAD_SCHEMA,
      HEAD_BARREL,
      'function local() {',
      '  { var Model = { Class: (value: unknown) => value }; }',
      '  return Model.Class(Schema.String);',
      '}',
    ),
    errors: [reportAt('autoString', 5, 22)],
    output: lines(
      HEAD_SCHEMA,
      HEAD_BARREL,
      'function local() {',
      '  { var Model = { Class: (value: unknown) => value }; }',
      '  return Model.Class(z.string());',
      '}',
    ),
  },
  {
    name: '[MCL-15] a Model.Class in a switch expression is reported beside a case const Model @DL-134',
    code: lines(
      HEAD_SCHEMA,
      HEAD_BARREL,
      'type User = { id: string };',
      "switch (Model.Class<User>('User')({ id: Schema.String }).name) {",
      "  case 'User':",
      '    const Model = 1;',
      '    break;',
      '}',
    ),
    errors: [reportAt('fallbackModelClass', 4, 9)],
    output: null,
  },
  {
    name: '[MCL-16] a Model shadowed by a local namespace keeps the fix of its argument @DL-134',
    code: lines(
      HEAD_SCHEMA,
      HEAD_BARREL,
      'namespace Local {',
      '  export namespace Model { export const Class = (value: unknown) => value; }',
      '  export const field = Model.Class(Schema.String);',
      '}',
    ),
    errors: [reportAt('autoString', 5, 36)],
    output: lines(
      HEAD_SCHEMA,
      HEAD_BARREL,
      'namespace Local {',
      '  export namespace Model { export const Class = (value: unknown) => value; }',
      '  export const field = Model.Class(z.string());',
      '}',
    ),
  },
  {
    name: '[MCL-17] [regression] a Model.Class outside the scope of a local namespace Model is reported @DL-134',
    code: lines(
      HEAD_SCHEMA,
      HEAD_BARREL,
      'namespace Local {',
      '  export namespace Model { export const Class = (value: unknown) => value; }',
      '}',
      "export const User = Model.Class<User>('User')({ id: Schema.String });",
    ),
    errors: [reportAt('fallbackModelClass', 6, 21)],
    output: null,
  },
  {
    name: '[MCL-18] [regression] a Model.Class beside a namespace Model that holds only types is reported @DL-134',
    code: lines(
      HEAD_SCHEMA,
      HEAD_BARREL,
      'namespace Local {',
      '  export namespace Model { export type Id = string; }',
      "  export const User = Model.Class<User>('User')({ id: Schema.String });",
      '}',
    ),
    errors: [reportAt('fallbackModelClass', 5, 23)],
    output: null,
  },
  {
    name: '[MCL-19] [regression] a Model.Class beside a namespace Model of types with a private import alias is reported @DL-134',
    code: lines(
      HEAD_SCHEMA,
      HEAD_BARREL,
      'namespace Keys { export class Id {} }',
      'namespace Local {',
      '  export namespace Model { import Key = Keys.Id; export type Id = Key; }',
      "  export const User = Model.Class<User>('User')({ id: Schema.String });",
      '}',
    ),
    errors: [reportAt('fallbackModelClass', 6, 23)],
    output: null,
  },
];

runRuleCases(
  'migrate-schema',
  migrateSchemaRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
