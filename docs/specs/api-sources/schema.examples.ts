// Examples of the @better-effect/schema API spec (§6). Type-checked against real valibot 1.5.0 and
// @valibot/to-json-schema 1.8.0 (scripts/api-schema/tc/tsconfig.json; --strict --erasableSyntaxOnly).
// In the spec the imports read "@better-effect/core", "@better-effect/schema", "@better-effect/opentelemetry",
// "valibot" and "@valibot/to-json-schema". Any Standard Schema validator works; valibot is the example.

import { NamedError, op, run, unwrap, settle, recover, all } from "./core.js";
import { decode, formatIssues, jsonSchema, ParseError } from "./schema.js";
import { withSpan } from "./otel.js";
import { z } from 'zod/mini';

// #region ex1
// 1. Decode at the edge; the parent declares ParseError; the edge reads one outcome by `kind`
const CreateUser = z.object({
  email: z.email(),
  age: z.pipe(z.pipe(z.pipe(z.string(), z.transform(Number)), z.number()), z.int()).check(z.gte(0)), // form text → number
});
type CreateUser = z.output<typeof CreateUser>;

class EmailTaken extends NamedError("EmailTaken")<{ email: string }> {}
type Db = { insertUser(u: CreateUser, o: { signal: AbortSignal }): Promise<{ id: string } | undefined> };

const createUser = (body: unknown) =>
  op<{ errors: ParseError | EmailTaken; deps: { db: Db } }>("createUser")(async ({ use, deps, signal, fail }) => {
    const input = await use(decode(CreateUser)(body)); // ParseError short-circuits here
    const row = await deps.db.insertUser(input, { signal });
    if (!row) return fail(new EmailTaken({ email: input.email }));
    return row;
  });

const toResponse = (error: ParseError | EmailTaken): Response =>
  error.name === "ParseError"
    ? Response.json({ issues: error.issues }, { status: 400 }) // paths + validator text; decode adds no input (BP-02)
    : Response.json({ name: error.name }, { status: 409 });

export async function handleCreateUser(req: Request, db: Db): Promise<Response> {
  const o = await run(withSpan("users.create", createUser(await req.json())), { db }, { signal: req.signal });
  if (o.kind === "failure") return toResponse(o.error);
  return Response.json(unwrap(o), { status: 201 }); // a defect or an abort is thrown again; the platform answers
}
// #endregion ex1

// #region ex2
// 2. `decode(schema)` is a reusable function from input to op: map it over rows, run them with `all`
const Row = z.object({ id: z.uuid(), name: z.string() });

const parseRows = (rows: readonly unknown[]) => all(rows.map(decode(Row))); // Op<Row[], ParseError, {}>

// A bad optional block falls back to defaults instead of failing the request (recover removes ParseError)
const Prefs = z.object({ theme: z.enum(["light", "dark"]) });
const prefsOrDefault = (raw: unknown) => recover(decode(Prefs)(raw), { ParseError: () => ({ theme: "light" as const }) });

async function report(raw: unknown[]): Promise<string> {
  const r = await run(parseRows(raw)); // { kind: 'failure', error: ParseError } for a bad row
  if (r.kind === "failure") return formatIssues(r.error.issues); // "0.id: <validator message>"; formatIssues adds no input
  const prefs = await run(prefsOrDefault({ theme: "blue" })); // recover removed ParseError, so only 'ok', 'defect', 'aborted' can happen
  return prefs.kind === "ok" ? prefs.value.theme : "light"; // "light"
}
void report;
// #endregion ex2

// #region ex3
// 3. Showing the rejected input is an explicit, local choice (debug logs, never responses)
async function debugLine(body: unknown): Promise<string | undefined> {
  const o = await run(decode(CreateUser)(body));
  if (o.kind !== "failure") return undefined;
  return formatIssues(o.error.issues, { includeInput: true, input: body }); // "age: Invalid type: …, got 1.5"
}
void debugLine;
// #endregion ex3

// #region ex4
// 4. JSON Schema for an OpenAPI body, an AI tool or an MCP tool: one object for decode and jsonSchema
const SearchInput = z.toJSONSchema(
  z.object({
    query: z.string().check(z.minLength(1), z.describe("Free text")),
    limit: z.optional(z.int().check(z.lte(50))),
  }),
);
const searchArgs = (raw: unknown) => decode(SearchInput)(raw); // same object, validate side

export const searchToolSchema = jsonSchema(SearchInput); // draft-2020-12, wire (input) side, permissive
export const searchToolSchemaClosed = jsonSchema(SearchInput, { target: "draft-07", strict: true }); // closed objects; converter errors thrown
export const withDates = jsonSchema(z.toJSONSchema(z.object({ at: z.date() })), {
  onDegrade: (cause) => console.warn("JSON Schema degraded to permissive", cause), // v.date() has no JSON form
});
void searchArgs;
// #endregion ex4

// #region ex5
// 5. No encode direction (⚑ D-07): the way out is a plain function next to the schema, pinned by a round-trip test
const Timestamp = {
  schema: z.pipe(z.iso.datetime(), z.transform((s) => new Date(s))),
  encode: (d: Date): string => d.toISOString(),
};

async function roundTripHolds(d: Date): Promise<boolean> {
  const back = await run(decode(Timestamp.schema)(Timestamp.encode(d))); // in a test: assertOk(await run(…))
  return back.kind === "ok" && back.value.getTime() === d.getTime();
}
void roundTripHolds;
// #endregion ex5

// #region ex6
// 6. Model variants are sibling schemas (⚑ D-34); a failure crossing a process is rebuilt from its wire shape (⚑ D-24)
const User = z.object({ id: z.uuid(), email: z.email(), passwordHash: z.string() });
const UserInsert = z.omit(User, { "id": true });
const UserJson = z.omit(User, { "passwordHash": true });

class UserNotFound extends NamedError("UserNotFound")<{ id: string }> {}
const UserNotFoundWire = z.object({ name: z.literal("UserNotFound"), id: z.string() });

const readRemoteFailure = (json: unknown) =>
  op<{ errors: ParseError }>("readRemoteFailure")(async ({ use }) => {
    const { id } = await use(decode(UserNotFoundWire)(json)); // validate first, then rebuild the class
    return new UserNotFound({ id }); // JSON.stringify(failure) is { name, id } again (core toJSON)
  });
void UserInsert;
void UserJson;
void readRemoteFailure;
// #endregion ex6
