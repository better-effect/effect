# Deployment targets

This page states the limits of each deployment target. Only Akamai EdgeWorkers has a limit that a reader must know before a deployment.

## Limited tier: Akamai EdgeWorkers

### Status

Akamai EdgeWorkers is a **limited tier** for now (DL-44). Core runs there, timeouts do not work, and the clock stands still inside an event handler. The tier is reviewed together with Akamai support.

This statement is dated 6 December 2026. The evidence is desk research of the vendor documentation. No sandbox run has been made yet (CK-04).

### What does not work

On this tier, timeouts are not supported (DL-44, runtime matrix G-04). This covers `timeout`, `sleep`, retry delays and `abandonAfter`. The support policy is a decision. The evidence stays apart from it:

- Whether timers exist at all is unverified. The vendor docs do not list them, and some community libraries probe for them at runtime (F-06).
- According to the vendor docs, `Date.now()` does not advance during an event handler (F-08).

If an op needs a time bound or a delay, run it on another target. For this target, write ops without them.

The table repeats the Akamai column of the [runtime compatibility matrix](architecture/arc42/runtime-compat-matrix.md) for the features that matter here. The whole column is desk research, with no sandbox run (CK-04), so "marked absent" means absent according to that research. Every other feature is as the matrix states it, and cells that the research does not settle are marked `?` there.

| Id   | Feature                                  | Mark | What this page says                                                   |
| ---- | ---------------------------------------- | ---- | --------------------------------------------------------------------- |
| F-02 | `AbortController` / `AbortSignal`        | ❌   | the vendor docs do not list them as globals                           |
| F-03 | `AbortSignal.any`                        | ❌   | marked absent                                                         |
| F-04 | `AbortSignal.timeout`                    | ❌   | marked absent                                                         |
| F-05 | `EventTarget` / `Event` / `DOMException` | ❌   | not documented                                                        |
| F-06 | `setTimeout`                             | ?    | unverified: timers are not documented                                 |
| F-08 | time                                     | 🟡   | according to the vendor docs, the clock stands still during a handler |
| F-13 | Web Streams                              | 🟡   | streams come from the built-in `streams` module, not from globals     |
| F-18 | `fetch`                                  | ❌   | marked absent; outbound HTTP uses `httpRequest`                       |

### Not shipped yet

Do not depend on a deployment on Akamai today. The vendor docs do not list `AbortController` or `AbortSignal` as globals, and core needs both. Make `import '@better-effect/core/shim'` the first import of the entry file: it is our own code that installs the two classes when they are missing. One piece is not shipped:

- The import that the `init` command adds for that shim (#310).

Neither statement says that a deployment was tried, or that it fails. It says what is missing today.

### When this changes

The tier is reviewed in two cases:

- after the manual sandbox run that CK-04 schedules before each minor release, tracked in the release checklist (#394);
- with Akamai support (DL-44).

The Akamai recipes are not shipped yet (#439).

## Other targets

Node, Bun, Deno, browsers, Cloudflare Workers, AWS Lambda, Lambda@Edge and Fastly Compute are covered by the [runtime compatibility matrix](architecture/arc42/runtime-compat-matrix.md), which this page does not replace.
