// Examples of the @better-effect/schema API spec (§6). Type-checked against real valibot 1.5.0 and
// @valibot/to-json-schema 1.8.0 (scripts/api-schema/tc/tsconfig.json; --strict --erasableSyntaxOnly).
// In the spec the imports read "@better-effect/core", "@better-effect/schema", "@better-effect/otel",
// "valibot" and "@valibot/to-json-schema". Any Standard Schema validator works; valibot is the example.

import { Tagged, op, run, asResult, recover, all } from "./core.js";
import { decode, formatIssues, toJsonSchema, ParseError } from "./schema.js";
import { traced } from "./otel.js";
import * as v from "valibot";
import { toStandardJsonSchema } from "@valibot/to-json-schema";

// #region ex1
// 1. Decode at the edge; the parent declares ParseError; the edge reads one outcome by `kind`
const CreateUser = v.object({
  email: v.pipe(v.string(), v.email()),
  age: v.pipe(v.string(), v.transform(Number), v.number(), v.integer(), v.minValue(0)), // form text → number
});
type CreateUser = v.InferOutput<typeof CreateUser>;

class EmailTaken extends Tagged("EmailTaken")<{ email: string }> {}
type Db = { insertUser(u: CreateUser, o: { signal: AbortSignal }): Promise<{ id: string } | undefined> };

const createUser = (body: unknown) =>
  op<{ errors: ParseError | EmailTaken; deps: { db: Db } }>("createUser")(async ({ use, deps, signal, fail }) => {
    const input = await use(decode(CreateUser)(body)); // ParseError short-circuits here
    const row = await deps.db.insertUser(input, { signal });
    if (!row) return fail(new EmailTaken({ email: input.email }));
    return row;
  });

export async function handleCreateUser(req: Request, db: Db): Promise<Response> {
  const o = await run(traced("users.create", createUser(await req.json())), { db }, { signal: req.signal });
  switch (o.kind) {
    case "ok":
      return Response.json(o.value, { status: 201 });
    case "failure":
      if (o.error.name === "ParseError") return Response.json({ issues: o.error.issues }, { status: 400 }); // paths + validator text; decode adds no input (BP-02)
      return Response.json({ name: o.error.name }, { status: 409 });
    case "defect":
    case "aborted":
      return new Response(null, { status: 500 });
  }
}
// #endregion ex1

// #region ex2
// 2. `decode(schema)` is a reusable function from input to op: map it over rows, run them with `all`
const Row = v.object({ id: v.pipe(v.string(), v.uuid()), name: v.string() });

const parseRows = (rows: readonly unknown[]) => all(rows.map(decode(Row))); // Op<Row[], ParseError, {}>

// A bad optional block falls back to defaults instead of failing the request (recover removes ParseError)
const Prefs = v.object({ theme: v.picklist(["light", "dark"]) });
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
// 4. JSON Schema for an OpenAPI body, an AI tool or an MCP tool: one object for decode and toJsonSchema
const SearchInput = toStandardJsonSchema(
  v.object({
    query: v.pipe(v.string(), v.minLength(1), v.description("Free text")),
    limit: v.optional(v.pipe(v.number(), v.integer(), v.maxValue(50))),
  }),
);
const searchArgs = (raw: unknown) => decode(SearchInput)(raw); // same object, validate side

export const searchToolSchema = toJsonSchema(SearchInput); // draft-2020-12, wire (input) side, permissive
export const searchToolSchemaClosed = toJsonSchema(SearchInput, { target: "draft-07", strict: true }); // closed objects; converter errors thrown
export const withDates = toJsonSchema(toStandardJsonSchema(v.object({ at: v.date() })), {
  onDegrade: (cause) => console.warn("JSON Schema degraded to permissive", cause), // v.date() has no JSON form
});
void searchArgs;
// #endregion ex4

// #region ex5
// 5. No encode direction (⚑ D-07): the way out is a plain function next to the schema, pinned by a round-trip test
const Timestamp = {
  schema: v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => new Date(s))),
  encode: (d: Date): string => d.toISOString(),
};

async function roundTripHolds(d: Date): Promise<boolean> {
  const back = await run(decode(Timestamp.schema)(Timestamp.encode(d))); // in a test: expectOk(await run(…))
  return back.kind === "ok" && back.value.getTime() === d.getTime();
}
void roundTripHolds;
// #endregion ex5

// #region ex6
// 6. Model variants are sibling schemas (⚑ D-34); a failure crossing a process is rebuilt from its wire shape (⚑ D-24)
const User = v.object({ id: v.pipe(v.string(), v.uuid()), email: v.pipe(v.string(), v.email()), passwordHash: v.string() });
const UserInsert = v.omit(User, ["id"]);
const UserJson = v.omit(User, ["passwordHash"]);

class UserNotFound extends Tagged("UserNotFound")<{ id: string }> {}
const UserNotFoundWire = v.object({ name: v.literal("UserNotFound"), id: v.string() });

const readRemoteFailure = (json: unknown) =>
  op<{ errors: ParseError }>("readRemoteFailure")(async ({ use }) => {
    const { id } = await use(decode(UserNotFoundWire)(json)); // validate first, then rebuild the class
    return new UserNotFound({ id }); // JSON.stringify(failure) is { name, id } again (core toJSON)
  });
void UserInsert;
void UserJson;
void readRemoteFailure;
// #endregion ex6
