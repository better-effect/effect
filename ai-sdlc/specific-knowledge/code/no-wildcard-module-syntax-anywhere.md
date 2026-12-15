# No wildcard module syntax anywhere

No wildcard module syntax anywhere: no `import * as`, `export * from`, `export type * from` or `export * as`, in `src`, tests, tools, docs, recipes and code samples (conversion pages show Effect's side as `import { Effect } from 'effect'`). Named imports and exports only. Validators: `import { z } from 'zod/mini'`. A lint rule and a docs check enforce it. Effect code held as test input strings is data. A string that a `migrate-*` rule reads as test input may contain `import * as`, and a reviewer does not flag it.
