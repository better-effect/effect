// Type-level fixtures for @better-effect/schema (API spec, phase 2 step 2).
// Checked with: tsc --noEmit --strict --erasableSyntaxOnly --target es2024 --lib es2024,esnext.disposable,dom
// Every `@ts-expect-error` is a compile-time guarantee: if the line stops being an error, tsc fails.
// Erasable syntax only (C-09). Nothing here runs. No validator library is needed: the fixtures
// declare structural stand-ins; schema.examples.ts checks the same surface against real valibot.

import { NamedError, op, run, recover, settle, all } from "./core.js";
import type { Op, Result, ErrorOf, Deps } from "./core.js";
import { decode, encode, ParseError, formatIssues, jsonSchema } from "./schema.js";
import type { StandardSchema, StandardJsonSchema, Issue, InferOutput, InferInput, Decoder, JsonSchemaDocument, EncodableSchema } from "./schema.js";

// ── helpers ──────────────────────────────────────────────────────────────────
type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
declare function expectType<Expected>(): <Actual>(value: Actual & (Equal<Actual, Expected> extends true ? unknown : never)) => void;

// ── stand-ins ────────────────────────────────────────────────────────────────
type User = { id: string; age: number };
declare const UserSchema: StandardSchema<{ id: string; age: string }, User>; // text → number transform
declare const UserWithJson: StandardSchema<{ id: string; age: string }, User> & StandardJsonSchema<{ id: string; age: string }, User>;
declare const AsyncSchema: { readonly "~standard": { readonly version: 1; readonly vendor: "x"; readonly validate: (v: unknown) => Promise<{ value: number } | { issues: [{ message: string; path: [{ key: "a" }, 0] }] }>; readonly types?: { input: string; output: number } } };

class NotFound extends NamedError("NotFound")<{ id: string }> {}

// 1. decode is curried and returns an op with ParseError and no deps (⚑ D-10)
const decodeUser = decode(UserSchema);
expectType<Decoder<User>>()(decodeUser);
expectType<Op<User, ParseError, {}>>()(decodeUser({ anything: true }));
expectType<User>()(null as unknown as InferOutput<typeof UserSchema>);
expectType<{ id: string; age: string }>()(null as unknown as InferInput<typeof UserSchema>);
expectType<Op<number, ParseError, {}>>()(decode(AsyncSchema)("1")); // sync and async validators look the same
// @ts-expect-error — the two-argument form is not the API (Q-P03-03)
decode(UserSchema, { id: "1" });
// @ts-expect-error — not a Standard Schema validator (also a TypeError at run time, Q-B-schema03-03)
decode({ parse: (x: unknown) => x });
// @ts-expect-error — no per-call options (abort-early and unknown keys live in the schema, D-32)
decode(UserSchema)({ id: "1" }, { abortEarly: true });

// 2. ParseError is an Error and a NamedError failure with issues and message (⚑ D-32)
declare const pe: ParseError;
expectType<"ParseError">()(pe.name);
expectType<readonly Issue[]>()(pe.issues);
expectType<string>()(pe.message);
expectType<readonly PropertyKey[]>()(pe.issues[0]!.path);
const asError: Error = pe;
void asError;
new ParseError({ issues: [{ message: "Expected string", path: ["a", 0] }], message: "a.0: Expected string" });
// @ts-expect-error — issues are required
new ParseError({ message: "x" });
// @ts-expect-error — issues carry no input (Q-B-schema01-03)
const withInput: Issue = { message: "m", path: [], input: "secret" };
void withInput;

// 3. Inside an op: the parent must declare ParseError (DL-02)
const createUser = (body: unknown) =>
  op<{ errors: ParseError | NotFound }>("createUser")(async ({ use }) => {
    const user = await use(decode(UserSchema)(body));
    expectType<User>()(user);
    return user.id;
  });
const forgotParseError = (body: unknown) =>
  op<{ errors: NotFound }>("forgotParseError")(async ({ use }) => {
    // @ts-expect-error — ParseError is not declared by the parent
    return use(decode(UserSchema)(body));
  });
void forgotParseError;
expectType<NotFound | ParseError>()(null as unknown as ErrorOf<ReturnType<typeof createUser>>);
expectType<{}>()(null as unknown as Deps<ReturnType<typeof decodeUser>>);

// 4. Core helpers compose with decode (run and settle → { kind }, recover, all)
const settled = settle(decode(UserSchema)({}));
expectType<Op<Result<User, ParseError>, never, {}>>()(settled);
expectType<Op<Result<User, ParseError>, never, {}>>()(settle(decode(UserSchema)({})));
const withFallback = recover(decode(UserSchema)({}), { ParseError: () => ({ id: "anon", age: 0 }) });
expectType<never>()(null as unknown as ErrorOf<typeof withFallback>);
// @ts-expect-error — decode cannot fail with NotFound, so handling it is a type error
recover(decode(UserSchema)({}), { NotFound: () => null });
const many = all([{ id: "1", age: "2" }, { id: "3", age: "4" }].map(decode(UserSchema)));
expectType<Op<User[], ParseError, {}>>()(many);
async function edge(): Promise<void> {
  const r = await run(decode(UserSchema)({}));
  if (r.kind === "failure") expectType<ParseError>()(r.error);
  const o = await run(decode(UserSchema)({}));
  if (o.kind === "failure") expectType<ParseError>()(o.error);
}
void edge;

// 5. formatIssues: showing input requires the input (Q-B-schema05-02)
expectType<string>()(formatIssues(pe.issues));
formatIssues(pe.issues, { includeInput: true, input: { a: 1 } });
formatIssues(pe.issues, { includeInput: false });
// @ts-expect-error — includeInput without input has nothing to print
formatIssues(pe.issues, { includeInput: true });

// 6. jsonSchema: needs the Standard JSON Schema interface; two targets; io; strict (⚑ D-33)
expectType<JsonSchemaDocument>()(jsonSchema(UserWithJson));
jsonSchema(UserWithJson, { target: "draft-07", io: "output", strict: true, onDegrade: (cause) => void cause });
jsonSchema(UserWithJson, { libraryOptions: { errorMode: "ignore" } });
// @ts-expect-error — a validator without the JSON Schema interface (also a TypeError at run time)
jsonSchema(UserSchema);
// @ts-expect-error — only draft-2020-12 and draft-07 are promised (Q-B-coreother03-03)
jsonSchema(UserWithJson, { target: "draft-04" });
// @ts-expect-error — OpenAPI 3.0 shapes are a converter recipe, not a target here
jsonSchema(UserWithJson, { target: "openapi-3.0" });
// @ts-expect-error — io is 'input' or 'output'
jsonSchema(UserWithJson, { io: "encoded" });
const doc = jsonSchema(UserWithJson);
expectType<string>()(doc.$schema);
// the same object works with decode (B-Schema-schema06-03)
expectType<Decoder<User>>()(decode(UserWithJson));

// ── H11. encode, the other direction (DL-104) ───────────────────────────────
{
  const wire = encode(null as unknown as EncodableSchema<string, Date>);
  expectType<Op<string, ParseError, {}>>()(wire(new Date()));
}
