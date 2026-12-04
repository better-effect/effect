// Type tests for @better-effect/adapter-hono, adapter-fastify and adapter-orpc (API spec).
// Checked with real hono 4.13.23, fastify 5.12.8, @orpc/* 1.16.7, valibot 1.5.0.
// Lines marked @ts-expect-error must fail; everything else must compile.
import { Hono } from "hono";
import type { Context } from "hono";
import fastify from "fastify";
import { oc } from "@orpc/contract";
import { implement } from "@orpc/server";
import type { ContractRouterClient } from "@orpc/contract";
import * as z from 'zod/mini';
import type { Op } from "./core.js";
import { err, op, NamedError } from "./core.js";
import { decode } from "./schema.js";
import type { ParseError } from "./schema.js";
import { opRoute as honoRoute } from "./adapter-hono.js";
import { opRoute as fastifyRoute } from "./adapter-fastify.js";
import { clientOps, opHandler, RpcUnavailable } from "./adapter-orpc.js";

class UserNotFound extends NamedError("UserNotFound")<{ id: string }> {}
class RateLimited extends NamedError("RateLimited")<{ retryAfterMs: number }> {}
type Db = { find(id: string, signal: AbortSignal): Promise<{ id: string; name: string } | undefined> };

const getUser = (id: string) =>
  op<{ errors: UserNotFound | RateLimited; deps: { db: Db } }>("getUser")(async ({ deps, fail, signal }) => {
    const u = await deps.db.find(id, signal);
    if (!u) return fail(new UserNotFound({ id }));
    return Response.json(u);
  });

declare const db: Db;

// ── Hono ─────────────────────────────────────────────────────────────────────
const app = new Hono();

app.get(
  "/users/:id",
  honoRoute((c) => getUser(c.req.param("id")!), {
    deps: { db },
    failures: {
      UserNotFound: 404,
      RateLimited: (e) => ({ status: 429, headers: { "retry-after": String(e.retryAfterMs / 1000) }, body: "slow down" }),
    },
  }),
);

// deps as a per-request function
app.get("/u2/:id", honoRoute((c) => getUser(c.req.param("id")!), { deps: async () => ({ db }), failures: { UserNotFound: 404, RateLimited: 429 } }));

// deps from the framework context (consistency pass, 29 Nov; ⚑ Q-API-adapter-workers-07): on Workers,
// workerHandler calls app.fetch(request, { deps }, ctx) and the route reads the per-invocation view.
// Hono does not pass the app's Env into a generic handler's context, so the route names it once.
type WorkersEnv = { Bindings: { deps: { db: Db } } };
const workersApp = new Hono<WorkersEnv>();
workersApp.get("/w/:id", honoRoute((c) => getUser(c.req.param("id")!), { deps: (_signal, c: Context<WorkersEnv>) => c.env.deps, failures: { UserNotFound: 404, RateLimited: 429 } }));
type OtherEnv = { Bindings: { deps: { other: string } } };
// @ts-expect-error the context's deps lack `db`
new Hono<OtherEnv>().get("/w2/:id", honoRoute((c) => getUser(c.req.param("id")!), { deps: (_signal, c: Context<OtherEnv>) => c.env.deps, failures: { UserNotFound: 404, RateLimited: 429 } }));

// missing tag → compile error
app.get(
  "/bad/:id",
  // @ts-expect-error RateLimited is not mapped
  honoRoute((c) => getUser(c.req.param("id")!), { deps: { db }, failures: { UserNotFound: 404 } }),
);

// extra tag → compile error
honoRoute((c) => getUser(c.req.param("id")!), {
  deps: { db },
  // @ts-expect-error Nope is not a failure of the op
  failures: { UserNotFound: 404, RateLimited: 429, Nope: 500 },
});

// missing deps → compile error
// @ts-expect-error db is required
honoRoute((c) => getUser(c.req.param("id")!), { deps: {}, failures: { UserNotFound: 404, RateLimited: 429 } });

// input decoding adds ParseError to the required failures
const Params = z.object({ id: z.pipe(z.string(), z.transform(Number)) });
const Body = z.object({ name: z.string() });
const rename = (id: number, name: string) =>
  op<{ errors: UserNotFound }>("rename")(async ({ fail }) => (id > 0 ? new Response(name) : fail(new UserNotFound({ id: String(id) }))));

app.put(
  "/users/:id",
  honoRoute((_c, input) => rename(input.params.id, input.body.name), {
    input: { params: Params, body: Body },
    deps: {},
    failures: { UserNotFound: 404, ParseError: (e: ParseError) => Response.json({ issues: e.issues }, { status: 400 }) },
  }),
);

honoRoute((_c, input) => rename(input.params.id, input.body.name), {
  input: { params: Params, body: Body },
  deps: {},
  // @ts-expect-error ParseError must be mapped when input is decoded
  failures: { UserNotFound: 404 },
});

// an op that decodes by itself also has ParseError in E
const decodeInOp = (raw: unknown) =>
  op<{ errors: ParseError }>("decodeInOp")(async ({ use }) => {
    const b = await use(decode(Body)(raw));
    return new Response(b.name);
  });
honoRoute((c) => decodeInOp(c.req.query()), { deps: {}, failures: { ParseError: 400 } });

// value must be a Response
// @ts-expect-error a plain value is not rendered
honoRoute(() => op("b")(async () => ({ a: 1 })), { deps: {}, failures: {} });

// ── Fastify ──────────────────────────────────────────────────────────────────
const f = fastify();
f.get<{ Params: { id: string } }>(
  "/users/:id",
  fastifyRoute<UserNotFound | RateLimited, { db: Db }, {}, { Params: { id: string } }>((req) => getUser(req.params.id), {
    deps: { db },
    failures: { UserNotFound: 404, RateLimited: 429 },
  }),
);
f.get("/x/:id", fastifyRoute((req) => getUser(String(req.params)), { deps: { db }, failures: { UserNotFound: 404, RateLimited: 429 } }));
// deps from the request (same shape as Hono and oRPC): a per-tenant view
declare const dbFor: (tenant: string) => Db;
f.get("/t/:id", fastifyRoute((req) => getUser(String(req.params)), { deps: (_signal, req) => ({ db: dbFor(String(req.headers["x-tenant"])) }), failures: { UserNotFound: 404, RateLimited: 429 } }));
f.put(
  "/users/:id",
  fastifyRoute((_req, _reply, input) => rename(input.params.id, input.body.name), {
    input: { params: Params, body: Body },
    deps: {},
    failures: { UserNotFound: 404, ParseError: 400 },
  }),
);

// ── oRPC server ─────────────────────────────────────────────────────────────
const User = z.object({ id: z.string(), name: z.string() });
const contract = {
  users: {
    get: oc
      .route({ method: "GET", path: "/users/{id}" })
      .input(z.object({ id: z.string() }))
      .output(User)
      .errors({ NOT_FOUND: { status: 404, data: z.object({ id: z.string() }) }, TOO_MANY_REQUESTS: {} }),
  },
};

const loadUser = (id: string) =>
  op<{ errors: UserNotFound | RateLimited; deps: { db: Db } }>("loadUser")(async ({ deps, fail, signal }) => {
    const u = await deps.db.find(id, signal);
    return u ?? fail(new UserNotFound({ id }));
  });

const os = implement(contract);
export const router = os.router({
  users: {
    get: os.users.get.handler(
      opHandler(({ input }) => loadUser(input.id), {
        deps: { db },
        failures: { UserNotFound: "NOT_FOUND", RateLimited: "TOO_MANY_REQUESTS" },
      }),
    ),
  },
});

os.users.get.handler(
  opHandler(({ input }) => loadUser(input.id), {
    deps: { db },
    failures: {
      UserNotFound: (e, errors) => errors.NOT_FOUND({ data: { id: e.id } }),
      RateLimited: "TOO_MANY_REQUESTS",
    },
  }),
);

os.users.get.handler(
  opHandler(({ input }) => loadUser(input.id), {
    deps: { db },
    // @ts-expect-error RateLimited's fields do not fit NOT_FOUND's data schema; the code is not in the map
    failures: { UserNotFound: "NOT_FOUND", RateLimited: "CONFLICT" },
  }),
);

// ── oRPC client ─────────────────────────────────────────────────────────────
declare const client: ContractRouterClient<typeof contract>;
const api = clientOps(client, {
  failures: {
    NOT_FOUND: (d) => new UserNotFound(d),
    TOO_MANY_REQUESTS: () => new RateLimited({ retryAfterMs: 1000 }),
  },
});
const call: Op<{ id: string; name: string }, UserNotFound | RateLimited | RpcUnavailable, {}> = api.users.get({ id: "1" });
void call;

// @ts-expect-error TOO_MANY_REQUESTS is not mapped
clientOps(client, { failures: { NOT_FOUND: (d) => new UserNotFound(d) } });

// stream end with a typed failure
export const streamEnd = err(new UserNotFound({ id: "x" }));
