# Shared conventions in conversions

- Schemas: `decode(schema)(input)` and `encode(schema)(value)`.
- Validator snippets use `import { z } from 'zod/mini'`.
- Errors: `class NotFound extends NamedError('NotFound')<{ id: string }> {}`.
- Match errors with `switch` and `satisfies never`.
- Expected errors go through `fail(...)`.
- There is one result with four kinds: `ok`, `failure`, `defect`, `aborted`.
- `unwrap(r)` is used only in `airlocks/` under `strict`.
- Wiring: `await using app = wire(map); await run(app)`. Inside an op: `await use(app)`. The property is `app.built`. There is no `.deps`.
- Streams: `map(fn, { concurrency })`.
