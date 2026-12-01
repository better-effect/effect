# Conversion bundle C18-effect-encoding-01 (C18-effect-encoding-01 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/encoding/Base64.md -->

# packages/effect/encoding/Base64 → better-effect

Upstream purpose: Standard-alphabet Base64 (RFC 4648 §4): encode bytes or a string to padded or unpadded text, decode text to bytes or to a UTF-8 string (strict, or a lenient form that also takes the URL-safe alphabet and missing padding), returning a result with a typed error instead of throwing.

Module disposition: platform → `Uint8Array.prototype.toBase64` / `Uint8Array.fromBase64` (ES2026) with `TextEncoder` / `TextDecoder`; `Buffer` or `btoa` / `atob` on older runtimes

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `encode` | const | `platform` | `bytes.toBase64()`; for a string `new TextEncoder().encode(text).toBase64()`. Older Node: `Buffer.from(input).toString("base64")` | `Uint8Array.fromBase64` / `toBase64` / `fromHex` / `toHex` are ES2026. Probed 30 Nov 2026: present in Bun 1.4.5, Deno 2.9.6 and workerd 2026-11-29; absent by default in Node 24.22.3 (V8 13.6), where they appear only behind the V8 flag `--js-base-64` (and then without `setFromBase64`). Current Firefox, Safari and Chromium browsers have them; Node 25 was not probed. On Node 24 use `Buffer` (Node only), `uint8array-extras`, or the `core-js` polyfill |
| `decode` | const | `platform` | `Uint8Array.fromBase64(text, { lastChunkHandling: "strict" })`. Older Node: `new Uint8Array(Buffer.from(text, "base64"))` | The native call throws `SyntaxError` on bad input instead of returning a result. Inside an op: `try { … } catch { return fail(new BadEncoding({ format: "base64" })) }`; at a trust boundary prefer a schema (`z.base64()`) so it fails as `ParseError`. `Buffer.from(…, "base64")` never throws; it silently skips characters it does not like, so it is not a validator |
| `decodeString` | const | `platform` | `new TextDecoder().decode(Uint8Array.fromBase64(text))` | Upstream keeps a leading BOM; a default `TextDecoder` drops it. Pass `{ ignoreBOM: true }` to keep it, `{ fatal: true }` to reject invalid UTF-8 instead of writing U+FFFD Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`. |
| `encodeUnpadded` | const | `platform` | `bytes.toBase64({ omitPadding: true })`. Older runtimes: `btoa(binary).replace(/=+$/, "")` | `btoa` takes a Latin-1 "binary string", not UTF-8 text; go through bytes first |
| `decodeLenient` | const | `platform` | `Uint8Array.fromBase64(text, { alphabet: /[-_]/.test(text) ? "base64url" : "base64" })` | The native default (`lastChunkHandling: "loose"`) already accepts missing padding and skips ASCII whitespace; only the alphabet has to be chosen Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`. |

## You already have this

329 lines to reach the two methods TC39 put on `Uint8Array`. To be fair, they were written while the committee was still deciding.

**Already in the language or runtime** (`platform`, 5)

- `Base64.encode` → `bytes.toBase64()`; for a string `new TextEncoder().encode(text).toBase64()`. Older Node: `Buffer.from(input).toString("base64")`
- `Base64.decode` → `Uint8Array.fromBase64(text, { lastChunkHandling: "strict" })`. Older Node: `new Uint8Array(Buffer.from(text, "base64"))`
- `Base64.decodeString` → `new TextDecoder().decode(Uint8Array.fromBase64(text))` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`)
- `Base64.encodeUnpadded` → `bytes.toBase64({ omitPadding: true })`. Older runtimes: `btoa(binary).replace(/=+$/, "")`
- `Base64.decodeLenient` → `Uint8Array.fromBase64(text, { alphabet: /[-_]/.test(text) ? "base64url" : "base64" })` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`)

## Use these instead

A Base64 module in a standard library for a language whose standard library now has Base64. The picks below are only for runtimes that have not caught up.

- Nothing to install: `Uint8Array.fromBase64` / `toBase64`; `Buffer` on Node; `btoa` / `atob` everywhere for Latin-1 binary strings
- [uint8array-extras](https://www.npmjs.com/package/uint8array-extras): `uint8ArrayToBase64` / `base64ToUint8Array` (and hex, string) helpers for every runtime. Fits because: plain functions over `Uint8Array`, no `Buffer`, MIT, tree-shakeable.
- [core-js](https://www.npmjs.com/package/core-js) (3.51.0, MIT, checked 30 Nov 2026): polyfill for the ES2026 `Uint8Array` Base64 and hex methods (`core-js/proposals/array-buffer-base64`). Fits because: Node 24 lacks the methods by default (probed 30 Nov); you write the standard API today and delete the import later.

## Notes and gaps

- `Uint8Array.fromBase64` / `toBase64` / `fromHex` / `toHex` are ES2026. Probed 30 Nov 2026: present in Bun 1.4.5, Deno 2.9.6 and workerd 2026-11-29; absent by default in Node 24.22.3 (V8 13.6), where they appear only behind the V8 flag `--js-base-64` (and then without `setFromBase64`). Current Firefox, Safari and Chromium browsers have them; Node 25 was not probed. On Node 24 use `Buffer` (Node only), `uint8array-extras`, or the `core-js` polyfill.
- Result versus throw: upstream returns `Result<Uint8Array, EncodingError>`; the platform throws. better-effect does not add a wrapper for this. Untrusted text goes through `decode(schema)(input)` from `@better-effect/schema` (for example `z.pipe(z.base64(), z.transform((s) => Uint8Array.fromBase64(s)))`, the spelling already recorded for `Schema.Uint8ArrayFromBase64` in batch C11), which yields a typed `ParseError`. Trusted text may throw: that is a defect, which is what it would be.
- Strictness differs slightly: native strict mode also rejects non-zero padding bits, and the native decoder skips all ASCII whitespace where upstream strips only CR and LF. Neither matters unless you depend on rejecting such input.
- Docs: a section "Base64 and hex (upstream `Base64`, `Base64Url`, `Hex`)" in the page "Plain data: use the platform", with this table and the runtime support note.

---
<!-- file: api/packages/effect/encoding/Base64Url.md -->

# packages/effect/encoding/Base64Url → better-effect

Upstream purpose: URL-safe Base64 (RFC 4648 §5, `-` and `_` instead of `+` and `/`): encode bytes or a string without padding (the default) or with it, decode padded or unpadded text to bytes or to a UTF-8 string, with a typed error result.

Module disposition: platform → `bytes.toBase64({ alphabet: "base64url", omitPadding: true })` / `Uint8Array.fromBase64(text, { alphabet: "base64url" })` (ES2026); `Buffer`'s `"base64url"` encoding on older Node

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `encode` | const | `platform` | `bytes.toBase64({ alphabet: "base64url", omitPadding: true })`. Older Node: `Buffer.from(input).toString("base64url")` | Native output is padded unless `omitPadding` is set; JWTs and most URL uses want it set. `Uint8Array.fromBase64` / `toBase64` / `fromHex` / `toHex` are ES2026. Probed 30 Nov 2026: present in Bun 1.4.5, Deno 2.9.6 and workerd 2026-11-29; absent by default in Node 24.22.3 (V8 13.6), where they appear only behind the V8 flag `--js-base-64` (and then without `setFromBase64`). Current Firefox, Safari and Chromium browsers have them; Node 25 was not probed. On Node 24 use `Buffer` (Node only), `uint8array-extras`, or the `core-js` polyfill |
| `encodePadded` | const | `platform` | `bytes.toBase64({ alphabet: "base64url" })` | Padding is the native default Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('base64url')`. |
| `decode` | const | `platform` | `Uint8Array.fromBase64(text, { alphabet: "base64url" })`. Older Node: `new Uint8Array(Buffer.from(text, "base64url"))` | Accepts padded and unpadded input, like upstream. The native call throws `SyntaxError` on bad input instead of returning a result. Inside an op: `try { … } catch { return fail(new BadEncoding({ format: "base64" })) }`; at a trust boundary prefer a schema (`z.base64()`) so it fails as `ParseError` |
| `decodeString` | const | `platform` | `new TextDecoder().decode(Uint8Array.fromBase64(text, { alphabet: "base64url" }))` | Upstream keeps a leading BOM; a default `TextDecoder` drops it. Pass `{ ignoreBOM: true }` to keep it, `{ fatal: true }` to reject invalid UTF-8 instead of writing U+FFFD Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64url'))`. |

## You already have this

The same module again with two characters swapped. The platform spells that difference as one option.

**Already in the language or runtime** (`platform`, 4)

- `Base64Url.encode` → `bytes.toBase64({ alphabet: "base64url", omitPadding: true })`. Older Node: `Buffer.from(input).toString("base64url")`
- `Base64Url.encodePadded` → `bytes.toBase64({ alphabet: "base64url" })` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('base64url')`)
- `Base64Url.decode` → `Uint8Array.fromBase64(text, { alphabet: "base64url" })`. Older Node: `new Uint8Array(Buffer.from(text, "base64url"))`
- `Base64Url.decodeString` → `new TextDecoder().decode(Uint8Array.fromBase64(text, { alphabet: "base64url" }))` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64url'))`)

## Use these instead

Nothing to install on a current runtime; the picks cover the laggards.

- Nothing to install: `Uint8Array.fromBase64(text, { alphabet: "base64url" })` and `toBase64({ alphabet: "base64url", omitPadding: true })`; `Buffer` with `"base64url"` on Node
- [uint8array-extras](https://www.npmjs.com/package/uint8array-extras): `uint8ArrayToBase64(bytes, { urlSafe: true })` and `base64ToUint8Array` (accepts both alphabets). Fits because: plain functions, no `Buffer`, MIT.
- [core-js](https://www.npmjs.com/package/core-js) (3.51.0, MIT, checked 30 Nov 2026): polyfill for the ES2026 methods through `core-js/proposals/array-buffer-base64`. Fits because: Node 24 lacks them by default (probed 30 Nov: Node 24.22.3 absent, Bun, Deno and workerd present); standard API now, no migration later.

## Notes and gaps

- Same Result-versus-throw and strictness notes as `encoding/Base64`. The schema spelling for untrusted input is `z.pipe(z.string().check(z.regex(/^[A-Za-z0-9_-]*={0,2}$/)), z.transform((s) => Uint8Array.fromBase64(s, { alphabet: "base64url" })))` (C11).
- For JWT work specifically, do not hand-roll: use a JOSE library. That is outside this module and outside better-effect.

---
<!-- file: api/packages/effect/encoding/Csv.md -->

# packages/effect/encoding/Csv → better-effect

Upstream purpose: A streaming CSV codec built on channels: parse text or UTF-8 byte chunks into records (arrays of cells, or objects keyed by a header row) with delimiter, size-limit and empty-line options; write records back as CSV; and schema-aware variants that decode each record into a typed value or encode typed values into rows.

Module disposition: out-of-scope → a CSV library (`csv-parse` / `csv-stringify`, or `papaparse` in browsers) whose output is an `AsyncIterable`; typed rows through `@better-effect/stream` `mapOp` + `@better-effect/schema` `decode(schema)`

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `CsvError` | class | `out-of-scope` | The library throws its own error (`csv-parse`: `CsvError` with a `code` such as `CSV_RECORD_INCONSISTENT_COLUMNS`, plus `lines` and `column`). At the op boundary: `catch (e) { return fail(new BadCsv({ line: e.lines, message: e.message })) }` with `class BadCsv extends NamedError("BadCsv")<{ line: number; message: string }> {}` | Upstream kinds `Syntax` / `RecordSize` / `Header` correspond to the library's error codes |
| `isCsvError` | const | `platform` | `e instanceof BadCsv`, or `r.error.name === "BadCsv"` on a settled result | No guard function per error class |
| `Row` | type | `platform` | `type Row = readonly string[]` | A record is an array of strings. It was always an array of strings |
| `DecodeOptions` | interface | `out-of-scope` | `parse({ delimiter: ";", columns: true, skip_empty_lines: true, max_record_size: 1_048_576 })` from `csv-parse` | `headers: true` → `columns: true`; `maxRecordSize` → `max_record_size`; `ignoreEmptyLines` → `skip_empty_lines` |
| `EncodeOptions` | interface | `out-of-scope` | `stringify({ delimiter: ";", record_delimiter: "\r\n", columns: ["id", "name"], header: true })` from `csv-stringify` | `newline` → `record_delimiter`; `headers` → `header` |
| `DecodeSchemaOptions` | interface | `not-needed` | Nothing extra: parser options as above, and string-to-number or string-to-date conversion lives in the row schema: `z.object({ id: z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), name: z.string() })` | `disableCodecs` has no meaning without upstream's built-in cell codecs. `v` is the project's Standard Schema validator, zod 4 style |
| `EncodeSchemaOptions` | type | `not-needed` | `const columns = ["id", "name"] as const satisfies readonly (keyof User)[]` passed to `stringify({ header: true, columns })` | `satisfies` gives the same "columns must be keys of the row" check |
| `decodeString` | const | `out-of-scope` | Whole string: `import { parse } from "csv-parse/sync"; const rows = parse(text, { columns: true })`. Streaming: `for await (const row of source.pipe(parse({ columns: true }))) { … }` | The streaming parser is a Node `Transform`, hence an `AsyncIterable`, hence a valid input to every `@better-effect/stream` operator |
| `decode` | const | `out-of-scope` | `const rows = createReadStream(path).pipe(parse({ columns: true }))`; from `fetch`: `Readable.fromWeb(res.body).pipe(parse({ columns: true }))` | `csv-parse` decodes UTF-8 bytes itself (`encoding`, `bom: true` options). In browsers `papaparse` takes a `File` directly |
| `decodeSchemaString` | const | `package` | `const users = mapOp(source.pipe(parse({ columns: true })), decode(User))` then `await use(collect(users))` | `mapOp` is the proposed `@better-effect/stream` operator (N-C08-05); `decode` is curried. How a failing element surfaces from a `@better-effect/stream` pipeline is Q-C08-10 |
| `decodeSchema` | const | `package` | `mapOp(createReadStream(path).pipe(parse({ columns: true })), decode(User))` | Same as the string form; the parser takes bytes |
| `encodeString` | const | `out-of-scope` | Whole array: `import { stringify } from "csv-stringify/sync"; const text = stringify(rows, { header: true })`. Streaming: `Readable.from(rows).pipe(stringify({ header: true }))` | Yields text chunks; quoting and escaping are the library's job |
| `encode` | const | `out-of-scope` | `await pipeline(Readable.from(rows), stringify({ header: true }), createWriteStream(path))` | Node streams write UTF-8 by default; on Web Streams add `.pipeThrough(new TextEncoderStream())` |
| `encodeSchemaString` | const | `package` | `Readable.from(map(users, toRow)).pipe(stringify({ header: true, columns }))` with `const toRow = (u: User) => ({ id: String(u.id), name: u.name })` | Standard Schema validates in one direction only, so the "encode with the schema" half is a plain function you write (`toRow`, `toWire`); recorded as Q-C08-11 |
| `encodeSchema` | const | `package` | `await pipeline(Readable.from(map(users, toRow)), stringify({ header: true, columns }), createWriteStream(path))` | Standard Schema validates in one direction only, so the "encode with the schema" half is a plain function you write (`toRow`, `toWire`); recorded as Q-C08-11 |

## You already have this

CSV: the format with no standard, five dialects and one RFC nobody's export button has read. 1,115 lines confirm it.

**Already in the language or runtime** (`platform`, 2)

- `Csv.isCsvError` → `e instanceof BadCsv`, or `r.error.name === "BadCsv"` on a settled result
- `Csv.Row` (type) → `type Row = readonly string[]`

**The concept is gone; write this instead** (`not-needed`, 2)

- `Csv.DecodeSchemaOptions` (interface) → Nothing extra: parser options as above, and string-to-number or string-to-date conversion lives in the row schema: `z.object({ id: z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), name: z.string() })`
- `Csv.EncodeSchemaOptions` (type) → `const columns = ["id", "name"] as const satisfies readonly (keyof User)[]` passed to `stringify({ header: true, columns })`

**Not ours to ship; write or use this instead** (`out-of-scope`, 7)

- `Csv.CsvError` → The library throws its own error (`csv-parse`: `CsvError` with a `code` such as `CSV_RECORD_INCONSISTENT_COLUMNS`, plus `lines` and `column`). At the op boundary: `catch (e) { return fail(new BadCsv({ line: e.lines, message: e.message })) }` with `class BadCsv extends NamedError("BadCsv")<{ line: number; message: string }> {}`
- `Csv.DecodeOptions` (interface) → `parse({ delimiter: ";", columns: true, skip_empty_lines: true, max_record_size: 1_048_576 })` from `csv-parse`
- `Csv.EncodeOptions` (interface) → `stringify({ delimiter: ";", record_delimiter: "\r\n", columns: ["id", "name"], header: true })` from `csv-stringify`
- `Csv.decodeString` → Whole string: `import { parse } from "csv-parse/sync"; const rows = parse(text, { columns: true })`. Streaming: `for await (const row of source.pipe(parse({ columns: true }))) { … }`
- `Csv.decode` → `const rows = createReadStream(path).pipe(parse({ columns: true }))`; from `fetch`: `Readable.fromWeb(res.body).pipe(parse({ columns: true }))`
- `Csv.encodeString` → Whole array: `import { stringify } from "csv-stringify/sync"; const text = stringify(rows, { header: true })`. Streaming: `Readable.from(rows).pipe(stringify({ header: true }))`
- `Csv.encode` → `await pipeline(Readable.from(rows), stringify({ header: true }), createWriteStream(path))`

**Provided by better-effect** (4)

- `Csv.decodeSchemaString` → `const users = mapOp(source.pipe(parse({ columns: true })), decode(User))` then `await use(collect(users))` (`package`)
- `Csv.decodeSchema` → `mapOp(createReadStream(path).pipe(parse({ columns: true })), decode(User))` (`package`)
- `Csv.encodeSchemaString` → `Readable.from(map(users, toRow)).pipe(stringify({ header: true, columns }))` with `const toRow = (u: User) => ({ id: String(u.id), name: u.name })` (`package`)
- `Csv.encodeSchema` → `await pipeline(Readable.from(map(users, toRow)), stringify({ header: true, columns }), createWriteStream(path))` (`package`)

## Use these instead

Fifteen exports so a spreadsheet can enter the type system through the front door. The libraries below were already holding it open.

- [csv-parse](https://www.npmjs.com/package/csv-parse): streaming and sync CSV parser with header, delimiter, BOM and size-limit options. Fits because: its stream is an `AsyncIterable`, so `mapOp(rows, decode(Row))` works unchanged; MIT.
- [csv-stringify](https://www.npmjs.com/package/csv-stringify): the matching writer: arrays or objects to CSV text, streaming or sync. Fits because: same project, same options vocabulary; MIT.
- [papaparse](https://www.npmjs.com/package/papaparse): CSV parser for browsers and workers (`File`, string or URL input, step callbacks). Fits because: no Node stream dependency, MIT; wrap `step` in an async generator to feed `@better-effect/stream`.

## Notes and gaps

- CSV is a data format, not a concurrency concern: out of scope, with the recipe above. Goes into the proposed docs page "Data formats: bring a parser" (section "CSV (upstream `Csv`)").
- The `map` used on the encode side is the `@better-effect/stream` operator (N-C08-05), not `Array.prototype.map`; for an in-memory array use the array method and the sync `stringify`.
- Cancellation: pass the op's `signal` to `pipeline(…, { signal })` so an aborted op stops the file read.

---
<!-- file: api/packages/effect/encoding/EncodingError.md -->

# packages/effect/encoding/EncodingError → better-effect

Upstream purpose: The shared tagged error of the simple codecs (Base64, Base64Url, Hex, JSON5, JSONC, TOML, YAML): direction (decode or encode), the module that raised it, the offending input and a message, with a type-id marker and a guard.

Module disposition: core → an app-declared `NamedError` failure (CC-01) where a typed failure is wanted; otherwise the `SyntaxError` the platform or parser throws

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `EncodingErrorTypeId` | const | `not-needed` | Nothing to write. Check the class or the tag: `e instanceof BadEncoding` or `e.name === "BadEncoding"` | No type-id symbols or strings; `name` is the discriminant (CC-01) |
| `EncodingErrorTypeId` | type | `not-needed` | Nothing to write: `BadEncoding["name"]` is the literal type if you need one | Same |
| `EncodingError` | class | `core` | `class BadEncoding extends NamedError("BadEncoding")<{ format: "base64" \| "hex" \| "toml" \| "yaml"; message: string }> {}` then `return fail(new BadEncoding({ format: "toml", message: String(e) }))` | Declared by the app, in the op's `errors`. Leave the raw input off the failure: upstream stores it, and decoded-secret-shaped strings then travel into logs |
| `isEncodingError` | const | `platform` | `e instanceof BadEncoding`; in a handler `switch (r.error.name) { case "BadEncoding": … }` | A guard function per error class is not needed when classes and tags exist |

## You already have this

One error class for seven formats, told apart by a string field called `module`. The union type was right there.

**Already in the language or runtime** (`platform`, 1)

- `EncodingError.isEncodingError` → `e instanceof BadEncoding`; in a handler `switch (r.error.name) { case "BadEncoding": … }`

**The concept is gone; write this instead** (`not-needed`, 2)

- `EncodingError.EncodingErrorTypeId` → Nothing to write. Check the class or the tag: `e instanceof BadEncoding` or `e.name === "BadEncoding"`
- `EncodingError.EncodingErrorTypeId` (type) → Nothing to write: `BadEncoding["name"]` is the literal type if you need one

**Provided by better-effect** (1)

- `EncodingError.EncodingError` → `class BadEncoding extends NamedError("BadEncoding")<{ format: "base64" | "hex" | "toml" | "yaml"; message: string }> {}` then `return fail(new BadEncoding({ format: "toml", message: String(e) }))` (`core`)

## Use these instead

Nothing to install; this is four lines of your own code.

- Nothing to install: `SyntaxError` (thrown by `JSON.parse`, `Uint8Array.fromBase64`, `Uint8Array.fromHex`) and `NamedError` from `@better-effect/core`

## Notes and gaps

- better-effect ships no shared encoding failure. Where input is untrusted, the failure a caller sees is `ParseError` from `decode(schema)(input)`; where a parser library throws, the op catches and calls `fail` with a failure the app named.
- Direction `"Encode"` exists upstream because YAML printing can reject a value. With a library that is a thrown `TypeError`-like error from `stringify`; treat it as a defect unless the value comes from outside.

---
<!-- file: api/packages/effect/encoding/Hex.md -->

# packages/effect/encoding/Hex → better-effect

Upstream purpose: Hexadecimal text: encode bytes or a string to lowercase hex, decode hex to bytes or to a UTF-8 string with a typed error result, and generate a random hex string of a given length (tuned for the 16 and 32 character ids used by tracing).

Module disposition: platform → `Uint8Array.prototype.toHex` / `Uint8Array.fromHex` (ES2026); `Buffer`'s `"hex"` encoding on older Node; `crypto.getRandomValues` for random ids

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `encode` | const | `platform` | `bytes.toHex()`; for a string `new TextEncoder().encode(text).toHex()`. Older Node: `Buffer.from(input).toString("hex")`. Anywhere: `Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")` | `Uint8Array.fromBase64` / `toBase64` / `fromHex` / `toHex` are ES2026. Probed 30 Nov 2026: present in Bun 1.4.5, Deno 2.9.6 and workerd 2026-11-29; absent by default in Node 24.22.3 (V8 13.6), where they appear only behind the V8 flag `--js-base-64` (and then without `setFromBase64`). Current Firefox, Safari and Chromium browsers have them; Node 25 was not probed. On Node 24 use `Buffer` (Node only), `uint8array-extras`, or the `core-js` polyfill |
| `random` | const | `platform` | `crypto.getRandomValues(new Uint8Array(length / 2)).toHex()`; for a UUID `crypto.randomUUID()` | Upstream uses `Math.random`, which is fine for trace ids and wrong for tokens; the platform call is cryptographically strong either way. Span and trace ids come from the OpenTelemetry SDK's id generator, not from app code Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('hex')`. |
| `decode` | const | `platform` | `Uint8Array.fromHex(text)`. Older Node: check `/^(?:[0-9a-f]{2})*$/i.test(text)` then `new Uint8Array(Buffer.from(text, "hex"))` | Native throws `SyntaxError` on odd length or a non-hex character. `Buffer.from(…, "hex")` stops silently at the first bad pair, hence the regex. Schema spelling for untrusted input: `z.pipe(z.hex(), z.transform((s) => Uint8Array.fromHex(s)))` |
| `decodeString` | const | `platform` | `new TextDecoder().decode(Uint8Array.fromHex(text))` | Upstream keeps a leading BOM; a default `TextDecoder` drops it. Pass `{ ignoreBOM: true }` to keep it, `{ fatal: true }` to reject invalid UTF-8 instead of writing U+FFFD Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'hex'))`. |

## You already have this

Includes a hand-unrolled random hex generator for trace ids. The OpenTelemetry SDK has been making its own trace ids all along.

**Already in the language or runtime** (`platform`, 4)

- `Hex.encode` → `bytes.toHex()`; for a string `new TextEncoder().encode(text).toHex()`. Older Node: `Buffer.from(input).toString("hex")`. Anywhere: `Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")`
- `Hex.random` → `crypto.getRandomValues(new Uint8Array(length / 2)).toHex()`; for a UUID `crypto.randomUUID()` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('hex')`)
- `Hex.decode` → `Uint8Array.fromHex(text)`. Older Node: check `/^(?:[0-9a-f]{2})*$/i.test(text)` then `new Uint8Array(Buffer.from(text, "hex"))`
- `Hex.decodeString` → `new TextDecoder().decode(Uint8Array.fromHex(text))` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'hex'))`)

## Use these instead

Hex, from the people who brought you Base64. Same answer.

- Nothing to install: `Uint8Array.fromHex` / `toHex`; `Buffer` on Node; `crypto.getRandomValues` and `crypto.randomUUID` for randomness
- [uint8array-extras](https://www.npmjs.com/package/uint8array-extras): `uint8ArrayToHex` / `hexToUint8Array` for runtimes without the ES2026 methods. Fits because: plain functions, no `Buffer`, MIT.
- [core-js](https://www.npmjs.com/package/core-js) (3.51.0, MIT, checked 30 Nov 2026): polyfill for `Uint8Array.fromHex` / `toHex` through the entry `core-js/proposals/array-buffer-base64`. Fits because: Node 24 lacks the methods by default (probed 30 Nov); standard API now, delete the import later.

## Notes and gaps

- `Uint8Array.fromBase64` / `toBase64` / `fromHex` / `toHex` are ES2026. Probed 30 Nov 2026: present in Bun 1.4.5, Deno 2.9.6 and workerd 2026-11-29; absent by default in Node 24.22.3 (V8 13.6), where they appear only behind the V8 flag `--js-base-64` (and then without `setFromBase64`). Current Firefox, Safari and Chromium browsers have them; Node 25 was not probed. On Node 24 use `Buffer` (Node only), `uint8array-extras`, or the `core-js` polyfill.
- `random`: ambient randomness in ops is already an open question (Q-C10-05). For tests that need stable ids, pass an id function in `deps` and fake it with `fakeDeps`; do not seed a global.

---
<!-- file: api/packages/effect/encoding/Ini.md -->

# packages/effect/encoding/Ini → better-effect

Upstream purpose: A small INI reader: turns sections, dotted section names and `key = value` lines into a nested prototype-less record of strings, booleans and arrays, skipping comments.

Module disposition: out-of-scope → an INI parser library (`ini`); the parsed object then goes through `@better-effect/config` or `decode(schema)`

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `parse` | const | `out-of-scope` | `import { parse } from "ini"; const raw = parse(text)`; typed: `const cfg = await use(decode(Settings)(parse(text)))` | Upstream's `parse` does not fail (anything unparseable is skipped), so there is no error to map. Values are strings: coerce in the schema (`z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`) |

## You already have this

INI has no specification, so every parser is the reference implementation. Pick the one npm itself uses.

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `Ini.parse` → `import { parse } from "ini"; const raw = parse(text)`; typed: `const cfg = await use(decode(Settings)(parse(text)))`

## Use these instead

A config dialect from 1985 does not need a runtime. It needs forty lines someone else maintains.

- [ini](https://www.npmjs.com/package/ini): parse and stringify INI, the parser npm uses for `.npmrc`. Fits because: one synchronous function returning a plain object; ISC.
- [confbox](https://www.npmjs.com/package/confbox): one small package that parses INI, JSON5, JSONC, YAML and TOML. Fits because: plain functions, zero dependencies, MIT; one import for every config dialect.

## Notes and gaps

- Format parsers are out of scope for better-effect (G1 parity table has no encoding row; DL-03 style: the standard or the ecosystem does the parsing, `@better-effect/schema` does the typing). Proposed docs page per the C13/C14 convention: "Data formats: bring a parser", one section per upstream module (`Ini`, `Json5`, `Jsonc`, `Toml`, `Yaml`, `Csv`, `JsonArray`, `Xml`, `Tar`, `Zip`, `Sse`, `SchemaBinary`).
- `.env` files are not INI: Node has `process.loadEnvFile()` and `util.parseEnv(text)`; `@better-effect/config` reads `process.env`.

---
<!-- file: api/packages/effect/encoding/Json5.md -->

# packages/effect/encoding/Json5 → better-effect

Upstream purpose: Parses a JSON5 document (comments, trailing commas, unquoted keys, single-quoted strings, hex numbers, `Infinity`, `NaN`) into a JavaScript value, returning a typed error result on bad syntax.

Module disposition: out-of-scope → the `json5` package (the reference implementation); `JSON.parse` when the file can be plain JSON

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `parse` | const | `out-of-scope` | `import JSON5 from "json5"; const raw = JSON5.parse(text)`; in an op: `try { raw = JSON5.parse(text) } catch (e) { return fail(new BadConfigFile({ path, message: String(e) })) }` | The parser throws on bad input. For a config file: `config(Schema, parse(await readFile(path, "utf8")))` with `@better-effect/config`; a file that does not match then fails as `ConfigError` |

## You already have this

JSON for humans, re-implemented for a library that prefers its humans typed.

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `Json5.parse` → `import JSON5 from "json5"; const raw = JSON5.parse(text)`; in an op: `try { raw = JSON5.parse(text) } catch (e) { return fail(new BadConfigFile({ path, message: String(e) })) }`

## Use these instead

The reference implementation has 2.2.3 on the label and has not needed a 2.2.4. Some formats are simply finished.

- Nothing to install: `JSON.parse` if you can drop the comments; no runtime parses JSON5 natively except through bundler loaders
- [json5](https://www.npmjs.com/package/json5): reference JSON5 `parse` / `stringify`. Fits because: same shape as the built-in `JSON` object; MIT; stable rather than busy.
- [confbox](https://www.npmjs.com/package/confbox): `parseJSON5` next to JSONC, YAML, TOML and INI parsers. Fits because: plain functions, zero dependencies, actively maintained.

## Notes and gaps

- Upstream wraps the thrown error into `Result<unknown, EncodingError>`. In better-effect a `try`/`catch` and `fail` inside the op does that with a failure the app names; see `encoding/EncodingError`.
- The parsed value is `unknown` in both worlds. Type it with `decode(schema)(raw)`.

---
<!-- file: api/packages/effect/encoding/JsonArray.md -->

# packages/effect/encoding/JsonArray → better-effect

Upstream purpose: Incremental handling of one large JSON document whose payload is an array: a decoder that emits the elements one by one as chunks arrive (optionally selecting the array with a JSON Pointer, with depth and element-size limits), an encoder that writes a stream of values as one JSON array, and schema-aware variants of both.

Module disposition: out-of-scope → `JSON.parse` when the document fits in memory; a streaming JSON parser (`@streamparser/json-whatwg`) when it does not; writing is a six-line async generator

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (11)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `JsonArrayError` | class | `out-of-scope` | `SyntaxError` from `JSON.parse`, or the streaming parser's error from the stream. As a typed failure: `catch (e) { return fail(new BadJson({ message: String(e) })) }` with `class BadJson extends NamedError("BadJson")<{ message: string }> {}` | Upstream kinds: `Syntax` → the parser error; `Limit` → your own size check; `Pointer` → a missing path simply yields nothing; `Encode` → `JSON.stringify` throwing on a cycle or a `bigint` |
| `isJsonArrayError` | const | `platform` | `e instanceof BadJson`, or `r.error.name === "BadJson"` on a settled result | No guard function per error class |
| `DecodeOptions` | interface | `out-of-scope` | `new JSONParser({ paths: ["$.items.*"], keepStack: false })` | `pointer: "/items"` becomes the path `$.items.*`. The library has no depth or element-size limit: cap the request body size before parsing untrusted input |
| `decodeString` | const | `platform` | Fits in memory: `for (const item of JSON.parse(text).items) { … }`. Does not: see `decode` | Most "streaming JSON" needs end here |
| `decode` | const | `out-of-scope` | `import { JSONParser } from "@streamparser/json-whatwg"; const items = map(res.body.pipeThrough(new JSONParser({ paths: ["$.items.*"], keepStack: false })), (x) => x.value)` | The parser is a `TransformStream` that takes bytes or strings and emits `{ value, key, parent, stack }`; `map` is `@better-effect/stream`'s |
| `decodeSchemaString` | const | `package` | `const items = await use(decode(z.array(Item))(JSON.parse(text).items))` | One validation of the whole array; `JSON.parse` throwing is a `SyntaxError` to catch if the text is untrusted |
| `decodeSchema` | const | `package` | `mapOp(map(res.body.pipeThrough(new JSONParser({ paths: ["$.items.*"] })), (x) => x.value), decode(Item))` | Element by element, constant memory. How a failing element surfaces from a `@better-effect/stream` pipeline is Q-C08-10 |
| `encodeString` | const | `platform` | `async function* jsonArray(src: AsyncIterable<unknown>) { let sep = "["; for await (const x of src) { yield sep + JSON.stringify(x); sep = ","; } yield sep === "[" ? "[]" : "]"; }` | The whole encoder. Small arrays: `JSON.stringify(values)` |
| `encode` | const | `platform` | `const enc = new TextEncoder(); const bytes = map(jsonArray(values), (s) => enc.encode(s))`; as a response body: `new Response(ReadableStream.from(bytes))` | `ReadableStream.from` is in Node 20+, Deno, Bun and Firefox; elsewhere build the stream with `new ReadableStream({ pull })` |
| `encodeSchemaString` | const | `package` | `jsonArray(map(orders, toWire))` with a plain `const toWire = (o: Order) => ({ id: o.id, at: o.at.toISOString() })` | Standard Schema validates in one direction only, so the "encode with the schema" half is a plain function you write (`toRow`, `toWire`); recorded as Q-C08-11 |
| `encodeSchema` | const | `package` | `map(jsonArray(map(orders, toWire)), (s) => enc.encode(s))` | Standard Schema validates in one direction only, so the "encode with the schema" half is a plain function you write (`toRow`, `toWire`); recorded as Q-C08-11 |

## You already have this

For the API that returns four gigabytes inside one pair of square brackets. The real fix is NDJSON, but nobody asked us.

**Already in the language or runtime** (`platform`, 4)

- `JsonArray.isJsonArrayError` → `e instanceof BadJson`, or `r.error.name === "BadJson"` on a settled result
- `JsonArray.decodeString` → Fits in memory: `for (const item of JSON.parse(text).items) { … }`. Does not: see `decode`
- `JsonArray.encodeString` → `async function* jsonArray(src: AsyncIterable<unknown>) { let sep = "["; for await (const x of src) { yield sep + JSON.stringify(x); sep = ","; } yield sep === "[" ? "[]" : "]"; }`
- `JsonArray.encode` → `const enc = new TextEncoder(); const bytes = map(jsonArray(values), (s) => enc.encode(s))`; as a response body: `new Response(ReadableStream.from(bytes))`

**Not ours to ship; write or use this instead** (`out-of-scope`, 3)

- `JsonArray.JsonArrayError` → `SyntaxError` from `JSON.parse`, or the streaming parser's error from the stream. As a typed failure: `catch (e) { return fail(new BadJson({ message: String(e) })) }` with `class BadJson extends NamedError("BadJson")<{ message: string }> {}`
- `JsonArray.DecodeOptions` (interface) → `new JSONParser({ paths: ["$.items.*"], keepStack: false })`
- `JsonArray.decode` → `import { JSONParser } from "@streamparser/json-whatwg"; const items = map(res.body.pipeThrough(new JSONParser({ paths: ["$.items.*"], keepStack: false })), (x) => x.value)`

**Provided by better-effect** (4)

- `JsonArray.decodeSchemaString` → `const items = await use(decode(z.array(Item))(JSON.parse(text).items))` (`package`)
- `JsonArray.decodeSchema` → `mapOp(map(res.body.pipeThrough(new JSONParser({ paths: ["$.items.*"] })), (x) => x.value), decode(Item))` (`package`)
- `JsonArray.encodeSchemaString` → `jsonArray(map(orders, toWire))` with a plain `const toWire = (o: Order) => ({ id: o.id, at: o.at.toISOString() })` (`package`)
- `JsonArray.encodeSchema` → `map(jsonArray(map(orders, toWire)), (s) => enc.encode(s))` (`package`)

## Use these instead

A streaming JSON tokenizer, built in, for the rare document that needs one. The rest of the time it is `JSON.parse` with extra steps.

- Nothing to install: `JSON.parse` / `JSON.stringify`, `Response.prototype.json()`, `TextEncoder`
- [@streamparser/json-whatwg](https://www.npmjs.com/package/@streamparser/json-whatwg): streaming JSON parser as a Web `TransformStream`, with path selection. Fits because: Web Streams in and out, so it pipes from `fetch` and into `@better-effect/stream`; MIT, zero dependencies.
- [@streamparser/json](https://www.npmjs.com/package/@streamparser/json): the same parser with a callback API (`write` / `onValue`) for any runtime. Fits because: no stream dependency at all; MIT.
- [stream-json](https://www.npmjs.com/package/stream-json): Node-stream toolkit (`StreamArray`, `Pick`, filters) for very large JSON files. Fits because: Node `Readable` output is an `AsyncIterable`; BSD-3-Clause.

## Notes and gaps

- Out of scope as a shipped API; the pieces are platform (`JSON`), one library for the genuinely streaming case, and `@better-effect/stream` + `@better-effect/schema` for typing. Docs: section "One big JSON array (upstream `JsonArray`)" in "Data formats: bring a parser".
- If you control the producer, emit NDJSON instead and use the recipe in `encoding/Ndjson`.

---
<!-- file: api/packages/effect/encoding/Jsonc.md -->

# packages/effect/encoding/Jsonc → better-effect

Upstream purpose: Parses JSON with comments and trailing commas (the dialect of `tsconfig.json` and editor settings) into a JavaScript value, returning a typed error result on bad syntax.

Module disposition: out-of-scope → `jsonc-parser` (the parser from VS Code); or strip comments and call `JSON.parse`

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `parse` | const | `out-of-scope` | `import { parse, type ParseError } from "jsonc-parser"; const errors: ParseError[] = []; const raw = parse(text, errors, { allowTrailingComma: true }); if (errors.length) return fail(new BadConfigFile({ path, offset: errors[0].offset }))` | `jsonc-parser` collects errors in an array instead of throwing, which maps onto `fail` without a `try`. Alternative: `JSON.parse(stripJsonComments(text, { trailingCommas: true }))` |

## You already have this

JSON, plus the one feature everyone wanted, minus the committee.

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `Jsonc.parse` → `import { parse, type ParseError } from "jsonc-parser"; const errors: ParseError[] = []; const raw = parse(text, errors, { allowTrailingComma: true }); if (errors.length) return fail(new BadConfigFile({ path, offset: errors[0].offset }))`

## Use these instead

Your editor already ships this parser. You may as well use the same one.

- Nothing to install: `JSON.parse` for plain JSON; TypeScript's own `ts.parseConfigFileTextToJson` if `typescript` is already a dependency and the file is a tsconfig
- [jsonc-parser](https://www.npmjs.com/package/jsonc-parser): fault-tolerant JSONC parser and editor from the VS Code team. Fits because: synchronous, returns errors as data, MIT, zero dependencies.
- [strip-json-comments](https://www.npmjs.com/package/strip-json-comments): removes comments (and optionally trailing commas) so `JSON.parse` can do the rest. Fits because: tiny, MIT; keeps the platform parser in charge.
- [confbox](https://www.npmjs.com/package/confbox): `parseJSONC` next to JSON5, YAML, TOML and INI. Fits because: one dependency for every config dialect.

## Notes and gaps

- Do not confuse the `ParseError` type exported by `jsonc-parser` with `ParseError` from `@better-effect/schema`; alias one on import.

---
<!-- file: api/packages/effect/encoding/Ndjson.md -->

# packages/effect/encoding/Ndjson → better-effect

Upstream purpose: Newline-delimited JSON over channels: encoders that turn values into one JSON line each (as text or UTF-8 bytes), decoders that split incoming text or bytes into lines and parse each (with options to skip empty lines and cap line length), schema-aware variants, and helpers that wrap a bidirectional byte or string channel so both directions speak NDJSON.

Module disposition: package → `@better-effect/stream` `splitLines` + `map` with `JSON.parse` / `JSON.stringify`; `TextDecoderStream` for bytes; `mapOp(…, decode(schema))` for typed lines

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `NdjsonError` | class | `core` | `class BadLine extends NamedError("BadLine")<{ line: number; message: string }> {}`, raised from the parse step: `try { return JSON.parse(l) } catch (e) { return fail(new BadLine({ line, message: String(e) })) }` | App-declared (CC-01). Upstream `kind: "Pack"` is `JSON.stringify` throwing, which is a defect for your own values. How a failing element surfaces from a `@better-effect/stream` pipeline is Q-C08-10 |
| `NdjsonErrorReason` | type | `not-needed` | Nothing to declare. The three reasons are three native errors: `SyntaxError` from `JSON.parse`, `TypeError` from `new TextDecoderStream("utf-8", { fatal: true })`, and the line cap proposed under `decode` | A string enum describing which built-in threw |
| `isNdjsonError` | const | `platform` | `e instanceof BadLine`, or `r.error.name === "BadLine"` on a settled result | No guard function per error class |
| `encodeString` | const | `package` | `map(values, (v) => JSON.stringify(v) + "\n")` | `map` from `@better-effect/stream` (N-C08-05); for an array, `values.map((v) => JSON.stringify(v)).join("\n") + "\n"` |
| `encode` | const | `package` | `const enc = new TextEncoder(); map(values, (v) => enc.encode(JSON.stringify(v) + "\n"))` | Or pipe the text form through `new TextEncoderStream()` |
| `encodeSchema` | const | `package` | `map(events, (e) => enc.encode(JSON.stringify(toWire(e)) + "\n"))` | Standard Schema validates in one direction only, so the "encode with the schema" half is a plain function you write (`toRow`, `toWire`); recorded as Q-C08-11 |
| `encodeSchemaString` | const | `package` | `map(events, (e) => JSON.stringify(toWire(e)) + "\n")` | Standard Schema validates in one direction only, so the "encode with the schema" half is a plain function you write (`toRow`, `toWire`); recorded as Q-C08-11 |
| `decodeString` | const | `package` | `map(filter(splitLines(text), (l) => l.trim() !== ""), (l) => JSON.parse(l))` | `splitLines` is the `@better-effect/stream` operator (N-C08-05). The `filter` is upstream's `ignoreEmptyLines: true`; leave it out to treat an empty line as bad input |
| `decode` | const | `new-in-be` | `map(splitLines(res.body.pipeThrough(new TextDecoderStream()), { maxLength: 1_000_000 }), (l) => JSON.parse(l))` | N-C18-01: `splitLines(src, { maxLength })` with a typed `LineTooLong` failure. Without it one peer that never sends a newline grows the buffer without bound; upstream has `maxLineBytes` for the same reason. `TextDecoderStream` already handles multi-byte characters split across chunks |
| `decodeSchema` | const | `package` | `mapOp(map(splitLines(res.body.pipeThrough(new TextDecoderStream())), (l) => JSON.parse(l)), decode(Msg))` | `decode` is curried and returns an op, so it drops straight into `mapOp` |
| `decodeSchemaString` | const | `package` | `mapOp(map(splitLines(text), (l) => JSON.parse(l)), decode(Msg))` | Same without the byte step |
| `duplex` | const | `not-needed` | A duplex is a `{ readable, writable }` pair; wrap each side: `const incoming = map(splitLines(sock.readable.pipeThrough(new TextDecoderStream())), (l) => JSON.parse(l)); const out = sock.writable.getWriter(); await out.write(enc.encode(JSON.stringify(msg) + "\n"))` | No bidirectional channel type (DL-03 direction; see `Channel` in C08). Two one-way streams were always what a socket was |
| `duplexString` | const | `not-needed` | Same with a text transport: `map(splitLines(port.readable), (l) => JSON.parse(l))` and `await out.write(JSON.stringify(msg) + "\n")` | Same |
| `duplexSchema` | const | `not-needed` | Inbound `mapOp(incoming, decode(Request))`; outbound `await out.write(enc.encode(JSON.stringify(toWire(reply)) + "\n"))` | Same; Standard Schema validates in one direction only, so the "encode with the schema" half is a plain function you write (`toRow`, `toWire`); recorded as Q-C08-11 |
| `duplexSchemaString` | const | `not-needed` | Inbound `mapOp(map(splitLines(port.readable), (l) => JSON.parse(l)), decode(Request))`; outbound `await out.write(JSON.stringify(toWire(reply)) + "\n")` | Same |

## You already have this

NDJSON is JSON with a newline after it. Fifteen exports is a generous reading of that sentence.

**Already in the language or runtime** (`platform`, 1)

- `Ndjson.isNdjsonError` → `e instanceof BadLine`, or `r.error.name === "BadLine"` on a settled result

**The concept is gone; write this instead** (`not-needed`, 5)

- `Ndjson.NdjsonErrorReason` (type) → Nothing to declare. The three reasons are three native errors: `SyntaxError` from `JSON.parse`, `TypeError` from `new TextDecoderStream("utf-8", { fatal: true })`, and the line cap proposed under `decode`
- `Ndjson.duplex` → A duplex is a `{ readable, writable }` pair; wrap each side: `const incoming = map(splitLines(sock.readable.pipeThrough(new TextDecoderStream())), (l) => JSON.parse(l)); const out = sock.writable.getWriter(); await out.write(enc.encode(JSON.stringify(msg) + "\n"))`
- `Ndjson.duplexString` → Same with a text transport: `map(splitLines(port.readable), (l) => JSON.parse(l))` and `await out.write(JSON.stringify(msg) + "\n")`
- `Ndjson.duplexSchema` → Inbound `mapOp(incoming, decode(Request))`; outbound `await out.write(enc.encode(JSON.stringify(toWire(reply)) + "\n"))`
- `Ndjson.duplexSchemaString` → Inbound `mapOp(map(splitLines(port.readable), (l) => JSON.parse(l)), decode(Request))`; outbound `await out.write(JSON.stringify(toWire(reply)) + "\n")`

**Provided by better-effect** (9)

- `Ndjson.NdjsonError` → `class BadLine extends NamedError("BadLine")<{ line: number; message: string }> {}`, raised from the parse step: `try { return JSON.parse(l) } catch (e) { return fail(new BadLine({ line, message: String(e) })) }` (`core`)
- `Ndjson.encodeString` → `map(values, (v) => JSON.stringify(v) + "\n")` (`package`)
- `Ndjson.encode` → `const enc = new TextEncoder(); map(values, (v) => enc.encode(JSON.stringify(v) + "\n"))` (`package`)
- `Ndjson.encodeSchema` → `map(events, (e) => enc.encode(JSON.stringify(toWire(e)) + "\n"))` (`package`)
- `Ndjson.encodeSchemaString` → `map(events, (e) => JSON.stringify(toWire(e)) + "\n")` (`package`)
- `Ndjson.decodeString` → `map(filter(splitLines(text), (l) => l.trim() !== ""), (l) => JSON.parse(l))` (`package`)
- `Ndjson.decode` → `map(splitLines(res.body.pipeThrough(new TextDecoderStream()), { maxLength: 1_000_000 }), (l) => JSON.parse(l))` (`new-in-be`)
- `Ndjson.decodeSchema` → `mapOp(map(splitLines(res.body.pipeThrough(new TextDecoderStream())), (l) => JSON.parse(l)), decode(Msg))` (`package`)
- `Ndjson.decodeSchemaString` → `mapOp(map(splitLines(text), (l) => JSON.parse(l)), decode(Msg))` (`package`)

## Use these instead

Nothing to install. If a dependency appears in your NDJSON path, ask it what it thinks it is doing.

- Nothing to install: `JSON.parse`, `JSON.stringify`, `TextDecoderStream`, `TextEncoder`; Node also has `readline.createInterface({ input })` as an async iterable of lines
- [@streamparser/json-whatwg](https://www.npmjs.com/package/@streamparser/json-whatwg): optional: a streaming JSON parser with `separator: "\n"` when single lines are too large to buffer. Fits because: Web `TransformStream`, MIT; only for the unusual case.

## Notes and gaps

- This is the one stream format better-effect covers itself, as a recipe over operators already proposed (N-C08-05). No `ndjson` helper is added: it would be two one-line functions. If reviewers want named helpers (`ndjsonParse`, `ndjsonStringify`) in `@better-effect/stream`, that is a small addition on top of this mapping, not a different design.
- N-C18-01 is the only gap: a length cap on `splitLines`. It needs the stream failure typing decision (Q-C08-10) to say how `LineTooLong` reaches the consumer.
- A thrown `SyntaxError` inside a plain `map` callback is a defect. For untrusted peers use `mapOp` with an op that catches and calls `fail(new BadLine(…))`.
- Docs: section "NDJSON (upstream `Ndjson`)" in the "Streams" page.

---
<!-- file: api/packages/effect/encoding/SchemaBinary.md -->

# packages/effect/encoding/SchemaBinary → better-effect

Upstream purpose: Derives a compact binary wire format from a schema: codecs in default, strict and unvalidated modes, single and batched frame encoders, a stateful parser for concatenated frames, a connection-scoped encoder/parser pair that shares a string dictionary, channel and duplex forms, an annotation for stable field ids, and fixed-width integer schemas.

Module disposition: out-of-scope → a binary serialisation library (`msgpackr` / `@msgpack/msgpack` for schemaless, `@bufbuild/protobuf` for schema-first), with `decode(schema)` from `@better-effect/schema` validating what comes off the wire

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (20)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Options` | interface | `out-of-scope` | No fingerprint mode. Version the format explicitly: protobuf field numbers, or one leading version byte: `const framed = Uint8Array.of(1, ...pack(msg))` | `fingerprint` hashes the schema into the frame so mismatched peers fail fast; an explicit version does that in a way other languages can read |
| `toCodec` | interface | `not-needed` | Nothing to declare. If you want the pair as a value: `type Codec<A> = { pack(a: A): Uint8Array; unpack(b: Uint8Array): Op<A, ParseError, {}> }` | No codec type derived from a schema: Standard Schema exposes validation, not structure (DL-03) |
| `toCodec` | function | `out-of-scope` | `import { pack, unpack } from "msgpackr"; const bytes = pack(order); const back = await use(decode(Order)(unpack(bytes)))` | The library does bytes, the schema does trust. Two steps, both visible |
| `toCodecStrict` | function | `standard` | Strictness is the validator's: `const Order = z.strictObject({ id: z.string(), qty: z.int().check(z.gte(-(2 ** 31)), z.lte(2 ** 31 - 1)) })` then `decode(Order)(unpack(bytes))` | Unknown keys rejected by the schema, not by a codec mode. `v` is zod 4 style |
| `toCodecDirect` | function | `not-needed` | Skip validation by not calling it: `const order = unpack(bytes) as Order` | Only for bytes your own process wrote. Upstream needs a separate function because validation is fused into the codec |
| `encodeUnknownSync` | function | `out-of-scope` | `pack(value)` (`msgpackr`) or `encode(value)` (`@msgpack/msgpack`) | Already synchronous and already takes `unknown` |
| `encodeManyUnknownSync` | function | `out-of-scope` | `const packr = new Packr(); const frames = values.map((v) => packr.pack(v))`; one buffer: `Buffer.concat(frames)` or `new Uint8Array(await new Blob(frames).arrayBuffer())` | MessagePack values are self-delimiting, so concatenation is the framing |
| `Parser` | interface | `out-of-scope` | No interface to implement: `decodeMultiStream(readable)` from `@msgpack/msgpack` is an `AsyncGenerator<unknown>` | The stateful `feed(chunk)` parser is the library's internal business |
| `parser` | function | `out-of-scope` | `import { decodeMultiStream } from "@msgpack/msgpack"; for await (const msg of decodeMultiStream(socket.readable)) { … }` | Splits concatenated frames across arbitrary chunk boundaries. Cap frame size with the decoder's `maxBinLength` / `maxStrLength` / `maxArrayLength` options for untrusted peers |
| `StreamOptions` | interface | `out-of-scope` | `const packr = new Packr({ structures: [] })` on both ends (shared record structures), or compress the connection: `readable.pipeThrough(new DecompressionStream("deflate"))` | Upstream's shared string dictionary makes frames depend on earlier frames. `msgpackr` record structures and transport compression are the off-the-shelf versions of that trade |
| `encoder` | function | `out-of-scope` | `const packr = new Packr({ structures: [] }); const bytes = packr.pack(msg)` | One `Packr` per connection keeps its structure table for that connection |
| `Encoder` | interface | `not-needed` | Nothing to declare; the `Packr` instance is the writer | An interface with two methods wrapping a class with two methods |
| `encode` | const | `package` | `map(values, (v) => pack(v))` | `map` from `@better-effect/stream` (N-C08-05) |
| `decode` | const | `package` | `mapOp(decodeMultiStream(res.body), decode(Msg))` | Frames in, validated values out. How a failing element surfaces from a `@better-effect/stream` pipeline is Q-C08-10 |
| `duplex` | const | `not-needed` | Two one-way streams: inbound `mapOp(decodeMultiStream(sock.readable), decode(Request))`, outbound `await writer.write(pack(reply))` | No bidirectional channel type; see `encoding/Ndjson` `duplex` |
| `fieldId` | function | `out-of-scope` | Field numbers belong in an IDL: `message Order { string id = 1; int32 qty = 2; }` compiled with `@bufbuild/protobuf`. With MessagePack maps, the key name is the id: do not rename keys | Schema evolution by stable numeric ids is exactly what protobuf is for |
| `int32` | const | `standard` | `z.int().check(z.gte(-(2 ** 31)), z.lte(2 ** 31 - 1))`; to write the four bytes yourself: `new DataView(buf).setInt32(offset, n, true)` | valibot has no sized-integer schemas; spelled out: `z.int().check(z.gte(-(2 ** 31)), z.lte(2 ** 31 - 1))` |
| `uint32` | const | `standard` | `z.int().check(z.gte(0), z.lte(2 ** 32 - 1))`; bytes: `new DataView(buf).setUint32(offset, n, true)` | Same |
| `int64` | const | `standard` | `z.bigint().check(z.gte(-(2n ** 63n)), z.lte(2n ** 63n - 1n))` (a `bigint`); bytes: `new DataView(buf).setBigInt64(offset, n, true)` | Same |
| `uint64` | const | `standard` | `z.bigint().check(z.gte(0n), z.lte(2n ** 64n - 1n))` (a `bigint`); bytes: `new DataView(buf).setBigUint64(offset, n, true)` | Same |

## You already have this

5,533 lines: a private wire format, a layout compiler, a fingerprint scheme and a string dictionary. Protocol Buffers and MessagePack send their regards from 2008.

**Covered by an open standard** (`standard`, 5)

- `SchemaBinary.toCodecStrict` → Strictness is the validator's: `const Order = z.strictObject({ id: z.string(), qty: z.int().check(z.gte(-(2 ** 31)), z.lte(2 ** 31 - 1)) })` then `decode(Order)(unpack(bytes))`
- `SchemaBinary.int32` → `z.int().check(z.gte(-(2 ** 31)), z.lte(2 ** 31 - 1))`; to write the four bytes yourself: `new DataView(buf).setInt32(offset, n, true)`
- `SchemaBinary.uint32` → `z.int().check(z.gte(0), z.lte(2 ** 32 - 1))`; bytes: `new DataView(buf).setUint32(offset, n, true)`
- `SchemaBinary.int64` → `z.bigint().check(z.gte(-(2n ** 63n)), z.lte(2n ** 63n - 1n))` (a `bigint`); bytes: `new DataView(buf).setBigInt64(offset, n, true)`
- `SchemaBinary.uint64` → `z.bigint().check(z.gte(0n), z.lte(2n ** 64n - 1n))` (a `bigint`); bytes: `new DataView(buf).setBigUint64(offset, n, true)`

**The concept is gone; write this instead** (`not-needed`, 4)

- `SchemaBinary.toCodec` (interface) → Nothing to declare. If you want the pair as a value: `type Codec<A> = { pack(a: A): Uint8Array; unpack(b: Uint8Array): Op<A, ParseError, {}> }`
- `SchemaBinary.toCodecDirect` → Skip validation by not calling it: `const order = unpack(bytes) as Order`
- `SchemaBinary.Encoder` (interface) → Nothing to declare; the `Packr` instance is the writer
- `SchemaBinary.duplex` → Two one-way streams: inbound `mapOp(decodeMultiStream(sock.readable), decode(Request))`, outbound `await writer.write(pack(reply))`

**Not ours to ship; write or use this instead** (`out-of-scope`, 9)

- `SchemaBinary.Options` (interface) → No fingerprint mode. Version the format explicitly: protobuf field numbers, or one leading version byte: `const framed = Uint8Array.of(1, ...pack(msg))`
- `SchemaBinary.toCodec` → `import { pack, unpack } from "msgpackr"; const bytes = pack(order); const back = await use(decode(Order)(unpack(bytes)))`
- `SchemaBinary.encodeUnknownSync` → `pack(value)` (`msgpackr`) or `encode(value)` (`@msgpack/msgpack`)
- `SchemaBinary.encodeManyUnknownSync` → `const packr = new Packr(); const frames = values.map((v) => packr.pack(v))`; one buffer: `Buffer.concat(frames)` or `new Uint8Array(await new Blob(frames).arrayBuffer())`
- `SchemaBinary.Parser` (interface) → No interface to implement: `decodeMultiStream(readable)` from `@msgpack/msgpack` is an `AsyncGenerator<unknown>`
- `SchemaBinary.parser` → `import { decodeMultiStream } from "@msgpack/msgpack"; for await (const msg of decodeMultiStream(socket.readable)) { … }`
- `SchemaBinary.StreamOptions` (interface) → `const packr = new Packr({ structures: [] })` on both ends (shared record structures), or compress the connection: `readable.pipeThrough(new DecompressionStream("deflate"))`
- `SchemaBinary.encoder` → `const packr = new Packr({ structures: [] }); const bytes = packr.pack(msg)`
- `SchemaBinary.fieldId` → Field numbers belong in an IDL: `message Order { string id = 1; int32 qty = 2; }` compiled with `@bufbuild/protobuf`. With MessagePack maps, the key name is the id: do not rename keys

**Provided by better-effect** (2)

- `SchemaBinary.encode` → `map(values, (v) => pack(v))` (`package`)
- `SchemaBinary.decode` → `mapOp(decodeMultiStream(res.body), decode(Msg))` (`package`)

## Use these instead

A bespoke binary protocol that only one library on one runtime can read. Interoperability is a feature too.

- Nothing to install: `DataView` and typed arrays for hand-rolled fixed layouts; `structuredClone` / `postMessage` between workers of one process; `CompressionStream` for size
- [msgpackr](https://www.npmjs.com/package/msgpackr): fast MessagePack with optional shared record structures and Node stream classes. Fits because: plain `pack` / `unpack` functions, MIT, readable from every other language.
- [@msgpack/msgpack](https://www.npmjs.com/package/@msgpack/msgpack): the reference MessagePack implementation with `decodeMultiStream` for Web Streams and async iterables. Fits because: ISC, zero dependencies, works on Workers, Deno, Bun and browsers.
- [@bufbuild/protobuf](https://www.npmjs.com/package/@bufbuild/protobuf): Protocol Buffers runtime and codegen for TypeScript. Fits because: schema-first with real field ids and evolution rules; Apache-2.0; generated types are plain objects.
- [cbor-x](https://www.npmjs.com/package/cbor-x): CBOR (RFC 8949) encoder/decoder, when a standards body should own the format. Fits because: same shape as `msgpackr`, MIT.

## Notes and gaps

- Cannot be rebuilt on Standard Schema even if we wanted to: the contract has no structural introspection, so there is nothing to compile a layout from. This is a consequence of DL-03, accepted on purpose.
- What better-effect keeps from the idea is the boundary rule: bytes from outside always pass `decode(schema)` before they are typed.
- Not raised as `open`: whether a future the `airlocks/` recipes (DL-05) should offer a typed MessagePack or protobuf transport. No G2 recipe needs one today.
- Docs: section "Binary frames (upstream `SchemaBinary`)" in "Data formats: bring a parser".

---
<!-- file: api/packages/effect/encoding/Sse.md -->

# packages/effect/encoding/Sse → better-effect

Upstream purpose: Server-Sent Events as a codec: a stateful parser and channel that turn text chunks into events (with a size cap and retry directives), schema-aware decoders for whole events or JSON `data` payloads, an encoder that renders events and retry directives as wire text, and schemas and models for the event shapes.

Module disposition: out-of-scope → reading: `eventsource-parser` (`EventSourceParserStream`) on a `fetch` body, or the platform `EventSource` in browsers; writing: a one-line `frame` function or the HTTP framework's SSE helper

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (21)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `EventTooLarge` | class | `core` | `class EventTooLarge extends NamedError("EventTooLarge")<{ max: number }> {}`; enforce it yourself by counting characters fed since the last event and calling `fail(new EventTooLarge({ max }))` | `eventsource-parser` has no size cap. For third-party endpoints the cap matters; for your own it rarely does |
| `SseErrorReason` | type | `not-needed` | Nothing to declare; a union of one member | A reason type with a single reason |
| `SseError` | class | `core` | List the concrete failure in the op: `op<{ errors: EventTooLarge \| HttpFailed }>()` | No wrapper error around one reason (CC-01: flat tagged failures) |
| `DecodeOptions` | interface | `out-of-scope` | `new EventSourceParserStream({ onRetry: (ms) => { retryMs = ms }, onError: "terminate" })` | `maxEventSize`: see `EventTooLarge`. `dispatchEmptyNamedEvents`: the library follows the WHATWG rule (no data, no event); upstream's switch is a deviation from the standard |
| `decode` | const | `out-of-scope` | `import { EventSourceParserStream } from "eventsource-parser/stream"; const events = res.body.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream())` | A `ReadableStream<{ id?, event?, data }>`; feed it to `@better-effect/stream` operators or `for await`. In a browser page with a GET endpoint: `new EventSource(url).addEventListener("tick", (e) => …)` |
| `EventCodec` | interface | `not-needed` | Nothing to declare: any schema whose input is the parsed event, e.g. `z.object({ event: z.literal("tick"), data: z.string() })` | A constraint type for upstream's codec machinery |
| `decodeSchema` | const | `package` | `mapOp(events, decode(TickEvent))` | `mapOp` from `@better-effect/stream` (N-C08-05) + curried `decode`. How a failing element surfaces from a `@better-effect/stream` pipeline is Q-C08-10 |
| `decodeDataSchema` | const | `package` | `mapOp(events, (e) => decode(Tick)(JSON.parse(e.data)))` | The common case: JSON in `data`. `JSON.parse` throws `SyntaxError`; for an untrusted server wrap it in an op that calls `fail` |
| `makeParser` | function | `out-of-scope` | `import { createParser } from "eventsource-parser"; const parser = createParser({ onEvent: (e) => queue.push(e), onRetry: (ms) => { retryMs = ms } }); parser.feed(chunk)` | The callback form, for transports that are not Web Streams |
| `Parser` | interface | `out-of-scope` | The object `createParser` returns: `parser.feed(chunk)`, `parser.reset()` | Same two methods |
| `encode` | const | `platform` | `map(events, frame)` with `const frame = (e: { id?: string; event?: string; data: string }) => (e.id ? "id: " + e.id + "\n" : "") + (e.event ? "event: " + e.event + "\n" : "") + e.data.split("\n").map((l) => "data: " + l + "\n").join("") + "\n"` | The whole wire format. Set `content-type: text/event-stream` and `cache-control: no-cache`. With Hono: `streamSSE(c, (s) => s.writeSSE({ event, data }))` behind the Hono recipe (`airlocks/hono.ts`) |
| `encodeSchema` | const | `package` | `map(ticks, (t) => frame({ event: "tick", data: JSON.stringify(toWire(t)) }))` | Standard Schema validates in one direction only, so the "encode with the schema" half is a plain function you write (`toRow`, `toWire`); recorded as Q-C08-11 |
| `Encoder` | interface | `not-needed` | Nothing to declare: `(e: SseEvent) => string` | An interface for a function |
| `Event` | interface | `platform` | `type SseEvent = { id?: string; event?: string; data: string }` (the same shape `eventsource-parser` exports as `EventSourceMessage`) | No discriminant field of its own: failures alone are told apart by `name` (DL-58); this is plain data |
| `EventEncoded` | const | `standard` | `const SseEvent = z.object({ id: z.optional(z.string()), event: z.optional(z.string()), data: z.string() })` | Only needed if events cross a trust boundary before you look inside `data`. `v` is zod 4 style |
| `Event` | const | `standard` | `const SseEvent = z.object({ id: z.optional(z.string()), event: z.optional(z.string()), data: z.string() })`; there is no second, tagged schema | NamedError and untagged twins collapse into one shape |
| `transformEvent` | const | `not-needed` | Nothing to write: with one event shape there is nothing to transform between | Existed to add and remove `_tag` |
| `EventEncoded` | interface | `platform` | `type SseEvent = z.output<typeof SseEvent>` | Same type as the row above, inferred |
| `Retry` | class | `platform` | Server: write `"retry: " + ms + "\n\n"`. Client: `onRetry: (ms) => …` on the parser; reconnect with `retry(connect, { policy: () => retryMs })` from `@better-effect/schedule`, sending `last-event-id` | Durations are milliseconds. A browser `EventSource` reconnects by itself and needs none of this |
| `AnyEvent` | type | `not-needed` | Nothing to declare; if both must travel in one stream: `type SseItem = { kind: "event"; event: SseEvent } \| { kind: "retry"; ms: number }` | Data unions use `kind` (convention) |
| `encoder` | const | `platform` | The `frame` function from `encode` | Default encoder = the function |

## You already have this

Server-Sent Events is a text protocol with four field names. It arrives here with twenty-one exports, three of which are named `Event`.

**Already in the language or runtime** (`platform`, 5)

- `Sse.encode` → `map(events, frame)` with `const frame = (e: { id?: string; event?: string; data: string }) => (e.id ? "id: " + e.id + "\n" : "") + (e.event ? "event: " + e.event + "\n" : "") + e.data.split("\n").map((l) => "data: " + l + "\n").join("") + "\n"`
- `Sse.Event` (interface) → `type SseEvent = { id?: string; event?: string; data: string }` (the same shape `eventsource-parser` exports as `EventSourceMessage`)
- `Sse.EventEncoded` (interface) → `type SseEvent = z.output<typeof SseEvent>`
- `Sse.Retry` → Server: write `"retry: " + ms + "\n\n"`. Client: `onRetry: (ms) => …` on the parser; reconnect with `retry(connect, { policy: () => retryMs })` from `@better-effect/schedule`, sending `last-event-id`
- `Sse.encoder` → The `frame` function from `encode`

**Covered by an open standard** (`standard`, 2)

- `Sse.EventEncoded` → `const SseEvent = z.object({ id: z.optional(z.string()), event: z.optional(z.string()), data: z.string() })`
- `Sse.Event` → `const SseEvent = z.object({ id: z.optional(z.string()), event: z.optional(z.string()), data: z.string() })`; there is no second, tagged schema

**The concept is gone; write this instead** (`not-needed`, 5)

- `Sse.SseErrorReason` (type) → Nothing to declare; a union of one member
- `Sse.EventCodec` (interface) → Nothing to declare: any schema whose input is the parsed event, e.g. `z.object({ event: z.literal("tick"), data: z.string() })`
- `Sse.Encoder` (interface) → Nothing to declare: `(e: SseEvent) => string`
- `Sse.transformEvent` → Nothing to write: with one event shape there is nothing to transform between
- `Sse.AnyEvent` (type) → Nothing to declare; if both must travel in one stream: `type SseItem = { kind: "event"; event: SseEvent } | { kind: "retry"; ms: number }`

**Not ours to ship; write or use this instead** (`out-of-scope`, 4)

- `Sse.DecodeOptions` (interface) → `new EventSourceParserStream({ onRetry: (ms) => { retryMs = ms }, onError: "terminate" })`
- `Sse.decode` → `import { EventSourceParserStream } from "eventsource-parser/stream"; const events = res.body.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream())`
- `Sse.makeParser` → `import { createParser } from "eventsource-parser"; const parser = createParser({ onEvent: (e) => queue.push(e), onRetry: (ms) => { retryMs = ms } }); parser.feed(chunk)`
- `Sse.Parser` (interface) → The object `createParser` returns: `parser.feed(chunk)`, `parser.reset()`

**Provided by better-effect** (5)

- `Sse.EventTooLarge` → `class EventTooLarge extends NamedError("EventTooLarge")<{ max: number }> {}`; enforce it yourself by counting characters fed since the last event and calling `fail(new EventTooLarge({ max }))` (`core`)
- `Sse.SseError` → List the concrete failure in the op: `op<{ errors: EventTooLarge | HttpFailed }>()` (`core`)
- `Sse.decodeSchema` → `mapOp(events, decode(TickEvent))` (`package`)
- `Sse.decodeDataSchema` → `mapOp(events, (e) => decode(Tick)(JSON.parse(e.data)))` (`package`)
- `Sse.encodeSchema` → `map(ticks, (t) => frame({ event: "tick", data: JSON.stringify(toWire(t)) }))` (`package`)

## Use these instead

The browser has shipped an SSE client since 2011. For everything else there is one small parser, and it is not this one.

- Nothing to install: `EventSource` (browsers, Deno, Bun; Node 24+ behind `--experimental-eventsource`) for GET endpoints; `TextDecoderStream`; a template string for writing
- [eventsource-parser](https://www.npmjs.com/package/eventsource-parser): spec-compliant SSE parser with a `TransformStream` form. Fits because: Web Streams in and out, so it sits between `fetch` and `@better-effect/stream`; MIT, zero dependencies; widely used under AI SDK streaming clients.
- [eventsource](https://www.npmjs.com/package/eventsource): WHATWG `EventSource` client for Node and other runtimes, with a custom `fetch` hook for headers. Fits because: the standard API with auto-reconnect; MIT.
- [better-sse](https://www.npmjs.com/package/better-sse): server-side SSE sessions, channels and keep-alives for Node HTTP frameworks. Fits because: plain promise API, MIT; use when the one-line `frame` stops being enough.

## Notes and gaps

- Judgment call to confirm at reconciliation: SSE is how model providers stream, so there is a case for an SSE reader in a better-effect recipe. This batch keeps it out of scope because `eventsource-parser` is already a `TransformStream` and adds nothing an `Op` needs; the recipe is `airlock({ classify })(fetch)` → `pipeThrough` → `mapOp(decode)`.
- Cancellation: pass the op's `signal` to `fetch`; aborting closes the body stream and ends the pipeline.
- Idle timeout between events is Q-P03-02; reconnection policy shape is the plain retry policy function (conventions).
- Docs: section "Server-Sent Events (upstream `Sse`)" in "Data formats: bring a parser", cross-linked from "Streams".

---
<!-- file: api/packages/effect/encoding/Tar.md -->

# packages/effect/encoding/Tar → better-effect

Upstream purpose: A streaming tar codec: decode archive bytes into entries (a header with path, type, size, mode, owner, mtime and pax records, plus a body stream of exactly `size` bytes) and encode entries back to archive bytes, with constructors for file, streamed file, directory, symlink and hard link entries.

Module disposition: out-of-scope → a tar library (`tar-stream` on Node streams, `modern-tar` on Web Streams); gzip through the platform `CompressionStream` / `DecompressionStream`

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (13)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TarError` | class | `out-of-scope` | The library rejects the stream with an `Error`. Typed: `catch (e) { return fail(new BadArchive({ message: String(e) })) }` with `class BadArchive extends NamedError("BadArchive")<{ message: string }> {}` | Upstream kinds (`InvalidHeader`, `Truncated`, `SizeMismatch`, `Unsupported`, `BodyConsumed`) are messages of the library's error |
| `isTarError` | const | `platform` | `e instanceof BadArchive`, or `r.error.name === "BadArchive"` on a settled result | No guard function per error class |
| `EntryType` | type | `out-of-scope` | `entry.header.type`: `"file" \| "directory" \| "symlink" \| "link" \| "character-device" \| "block-device" \| "fifo" \| …` | Lower-case names; `"link"` is the hard link |
| `Header` | interface | `out-of-scope` | `entry.header`: `{ name, type, size, mode, uid, gid, uname, gname, mtime, linkname, pax }` | `path` is called `name`; link target is `linkname` |
| `Entry` | interface | `out-of-scope` | The entry is itself the body stream: `for await (const entry of extract) { const h = entry.header; for await (const chunk of entry) { … } }` | A Node `Readable` with a `header` property instead of a `{ header, body }` pair |
| `EntryOptions` | interface | `out-of-scope` | Extra header fields on `pack.entry({ name, mode: 0o644, uid, gid, uname, gname, mtime: new Date(), pax: { comment: "x" } }, content)` | `tar-stream` header fields |
| `file` | const | `out-of-scope` | `pack.entry({ name: "hello.txt" }, "hello")` | String or bytes; size is computed |
| `fileStream` | const | `out-of-scope` | `const sink = pack.entry({ name: "big.bin", size }); await pipeline(body, sink)` | Tar needs the size up front, upstream and here alike |
| `directory` | const | `out-of-scope` | `pack.entry({ name: "logs/", type: "directory" })` | `tar-stream` header fields |
| `symlink` | const | `out-of-scope` | `pack.entry({ name: "current", type: "symlink", linkname: "releases/42" })` | `tar-stream` header fields |
| `hardlink` | const | `out-of-scope` | `pack.entry({ name: "copy.txt", type: "link", linkname: "hello.txt" })` | `tar-stream` header fields |
| `decode` | const | `out-of-scope` | `import tar from "tar-stream"; const extract = tar.extract(); source.pipe(extract); for await (const entry of extract) { …; entry.resume() }`. For `.tar.gz`: `Readable.fromWeb(res.body.pipeThrough(new DecompressionStream("gzip"))).pipe(extract)` | Each entry must be consumed or `resume()`d before the next arrives; same rule as upstream's body streams |
| `encode` | const | `out-of-scope` | `const pack = tar.pack(); pack.entry({ name: "a.txt" }, "A"); pack.finalize(); await pipeline(pack, createGzip(), createWriteStream("out.tgz"))` | `pack` is a `Readable` of archive bytes |

## You already have this

Tape archives, 1979, now with typed errors. The tape was not consulted.

**Already in the language or runtime** (`platform`, 1)

- `Tar.isTarError` → `e instanceof BadArchive`, or `r.error.name === "BadArchive"` on a settled result

**Not ours to ship; write or use this instead** (`out-of-scope`, 12)

- `Tar.TarError` → The library rejects the stream with an `Error`. Typed: `catch (e) { return fail(new BadArchive({ message: String(e) })) }` with `class BadArchive extends NamedError("BadArchive")<{ message: string }> {}`
- `Tar.EntryType` (type) → `entry.header.type`: `"file" | "directory" | "symlink" | "link" | "character-device" | "block-device" | "fifo" | …`
- `Tar.Header` (interface) → `entry.header`: `{ name, type, size, mode, uid, gid, uname, gname, mtime, linkname, pax }`
- `Tar.Entry` (interface) → The entry is itself the body stream: `for await (const entry of extract) { const h = entry.header; for await (const chunk of entry) { … } }`
- `Tar.EntryOptions` (interface) → Extra header fields on `pack.entry({ name, mode: 0o644, uid, gid, uname, gname, mtime: new Date(), pax: { comment: "x" } }, content)`
- `Tar.file` → `pack.entry({ name: "hello.txt" }, "hello")`
- `Tar.fileStream` → `const sink = pack.entry({ name: "big.bin", size }); await pipeline(body, sink)`
- `Tar.directory` → `pack.entry({ name: "logs/", type: "directory" })`
- `Tar.symlink` → `pack.entry({ name: "current", type: "symlink", linkname: "releases/42" })`
- `Tar.hardlink` → `pack.entry({ name: "copy.txt", type: "link", linkname: "hello.txt" })`
- `Tar.decode` → `import tar from "tar-stream"; const extract = tar.extract(); source.pipe(extract); for await (const entry of extract) { …; entry.resume() }`. For `.tar.gz`: `Readable.fromWeb(res.body.pipeThrough(new DecompressionStream("gzip"))).pipe(extract)`
- `Tar.encode` → `const pack = tar.pack(); pack.entry({ name: "a.txt" }, "A"); pack.finalize(); await pipeline(pack, createGzip(), createWriteStream("out.tgz"))`

## Use these instead

A tar implementation inside an effect system, for the build tool inside the effect system. Archives predate both and will outlive both.

- Nothing to install: `CompressionStream("gzip")` / `DecompressionStream("gzip")` (and `node:zlib`) for the compression layer; no cross-runtime tar container API exists
- [tar-stream](https://www.npmjs.com/package/tar-stream): streaming tar `pack` / `extract` on Node streams, no filesystem assumptions. Fits because: async-iterable entries, MIT, the base of most Node tar tooling.
- [modern-tar](https://www.npmjs.com/package/modern-tar): tar packing and unpacking on Web Streams, zero dependencies. Fits because: runs on Workers, Deno, Bun and browsers; MIT.
- [nanotar](https://www.npmjs.com/package/nanotar): tiny in-memory tar create/parse. Fits because: a few kilobytes, MIT, enough when the archive fits in memory.

## Notes and gaps

- Extracting to disk is where archives bite: reject entry names that are absolute or contain `..`, and decide what to do with links, before writing anything. Neither upstream nor these stream libraries does that for you.
- Pass the op's `signal` to `pipeline(…, { signal })` so cancellation stops a half-read archive.
- Docs: section "Archives: tar and zip (upstream `Tar`, `Zip`)" in "Data formats: bring a parser".

---
<!-- file: api/packages/effect/encoding/Toml.md -->

# packages/effect/encoding/Toml → better-effect

Upstream purpose: Parses a TOML document (tables, arrays of tables, inline tables, dates, multi-line strings) into a prototype-less record, returning a typed error result on bad syntax.

Module disposition: out-of-scope → `smol-toml`; `Bun.TOML.parse` or a `.toml` import where the runtime or bundler has one

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (1)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `parse` | const | `out-of-scope` | `import { parse } from "smol-toml"; const raw = parse(text)`; as config: `const cfg = await use(config(Settings, parse(await readFile("app.toml", "utf8"))))` | The parser throws on bad input. For a config file: `config(Schema, parse(await readFile(path, "utf8")))` with `@better-effect/config`; a file that does not match then fails as `ConfigError`. `smol-toml` throws `TomlError` with `line` and `column`. TOML dates arrive as `TomlDate` (a `Date` subclass): no Temporal at runtime, consistent with C-03 |

## You already have this

581 lines of TOML parser inside a concurrency library. The config file was never the concurrent part.

**Not ours to ship; write or use this instead** (`out-of-scope`, 1)

- `Toml.parse` → `import { parse } from "smol-toml"; const raw = parse(text)`; as config: `const cfg = await use(config(Settings, parse(await readFile("app.toml", "utf8"))))`

## Use these instead

TOML has a spec and a compliance suite. Use a parser that passes it and move on.

- Nothing to install: Bun only: `Bun.TOML.parse(text)` and `import cfg from "./app.toml"`. Node, Deno (outside `@std/toml`), browsers and Workers have nothing built in
- [smol-toml](https://www.npmjs.com/package/smol-toml): TOML 1.0 `parse` / `stringify`, spec-compliant and fast. Fits because: synchronous plain functions, zero dependencies, BSD-3-Clause, runs on every runtime.
- [confbox](https://www.npmjs.com/package/confbox): `parseTOML` next to YAML, JSON5, JSONC and INI. Fits because: one small dependency for every config dialect.

## Notes and gaps

- Upstream offers only `parse`. `smol-toml` also has `stringify`, which is more than was asked for and costs nothing.

---
<!-- file: api/packages/effect/encoding/Xml.md -->

# packages/effect/encoding/Xml → better-effect

Upstream purpose: A streaming XML codec: decode text or UTF-8 bytes into a flat sequence of events (declaration, doctype, start and end tags, text, comments, processing instructions) with token-size and depth limits, collect the elements at a given path into small trees, and encode events (or a tree converted to events) back into XML text or bytes.

Module disposition: out-of-scope → `fast-xml-parser` for documents and feeds (object in, object out); `htmlparser2` in `xmlMode` when a true event stream is needed; `DOMParser` / `XMLSerializer` in browsers

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (19)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `XmlError` | class | `out-of-scope` | `XMLValidator.validate(xml)` returns `true` or `{ err: { code, msg, line, col } }`; typed: `if (res !== true) return fail(new BadXml({ line: res.err.line, message: res.err.msg }))` with `class BadXml extends NamedError("BadXml")<{ line: number; message: string }> {}` | Errors as data from the validator; the parser itself is lenient |
| `isXmlError` | const | `platform` | `e instanceof BadXml`, or `r.error.name === "BadXml"` on a settled result | No guard function per error class |
| `Declaration` | interface | `out-of-scope` | `onprocessinginstruction(name, data)` with `name === "?xml"` (`htmlparser2`); with `fast-xml-parser` the `?xml` key of the result | No separate event type |
| `Doctype` | interface | `out-of-scope` | `onprocessinginstruction(name, data)` with `name === "!doctype"` | Same callback as declarations |
| `StartElement` | interface | `out-of-scope` | `onopentag(name, attribs) { … }` | `attribs` is a plain record of strings |
| `EndElement` | interface | `out-of-scope` | `onclosetag(name) { … }` | Also fired for self-closing tags |
| `Text` | interface | `out-of-scope` | `ontext(text) { … }`; CDATA is bracketed by `oncdatastart()` / `oncdataend()` | May arrive in several pieces; concatenate until the next tag |
| `Comment` | interface | `out-of-scope` | `oncomment(text) { … }` | — |
| `ProcessingInstruction` | interface | `out-of-scope` | `onprocessinginstruction(name, data) { … }` | — |
| `Event` | type | `out-of-scope` | The handler object passed to `new Parser({ onopentag, ontext, onclosetag }, { xmlMode: true })`. If you want values instead of callbacks: `type XmlEvent = { kind: "open"; name: string; attrs: Record<string, string> } \| { kind: "text"; text: string } \| { kind: "close"; name: string }` pushed from those callbacks | Data unions use `kind` |
| `Element` | interface | `out-of-scope` | With `fast-xml-parser` an element is a plain object: `{ title: "…", "@_id": "7", item: [ … ] }`. With a DOM (`@xmldom/xmldom`, browsers): the standard `Element` | Validate the object with `decode(schema)` like any other parsed input |
| `DecodeOptions` | interface | `out-of-scope` | Parser options of the chosen library (for example `new XMLParser({ ignoreAttributes: false, processEntities: false })`) | Limits differ per library. For untrusted XML: cap the body size first and keep entity expansion off |
| `ElementsOptions` | interface | `out-of-scope` | No per-element limit option; cap the input size before parsing | Same |
| `decodeString` | const | `out-of-scope` | Tree: `const doc = new XMLParser({ ignoreAttributes: false }).parse(text)`. Events: `const p = new Parser(handler, { xmlMode: true }); for await (const chunk of textStream) p.write(chunk); p.end()` | `XMLParser` from `fast-xml-parser`, `Parser` from `htmlparser2` |
| `decode` | const | `out-of-scope` | `new XMLParser().parse(bytes)` (accepts a `Uint8Array` / `Buffer`), or decode first: `res.body.pipeThrough(new TextDecoderStream())` | — |
| `elements` | const | `out-of-scope` | `const items = new XMLParser({ isArray: (_name, jpath) => jpath === "rss.channel.item" }).parse(xml).rss.channel.item`; typed: `await use(decode(z.array(Item))(items))` | Upstream collects subtrees at a path while streaming. For feeds and API payloads that fit in memory this is the same result in one line |
| `encodeString` | const | `out-of-scope` | `new XMLBuilder({ ignoreAttributes: false, format: true }).build({ note: { "@_id": "7", body: "hi" } })` | Escaping is the builder's job; do not concatenate XML by hand |
| `encode` | const | `out-of-scope` | `new TextEncoder().encode(builder.build(doc))` | — |
| `toEvents` | const | `not-needed` | Nothing to write: the builder takes the tree directly | Existed to feed trees to an event encoder |

## You already have this

2,503 lines of XML tokenizer in a library about concurrency. XML had already suffered enough.

**Already in the language or runtime** (`platform`, 1)

- `Xml.isXmlError` → `e instanceof BadXml`, or `r.error.name === "BadXml"` on a settled result

**The concept is gone; write this instead** (`not-needed`, 1)

- `Xml.toEvents` → Nothing to write: the builder takes the tree directly

**Not ours to ship; write or use this instead** (`out-of-scope`, 17)

- `Xml.XmlError` → `XMLValidator.validate(xml)` returns `true` or `{ err: { code, msg, line, col } }`; typed: `if (res !== true) return fail(new BadXml({ line: res.err.line, message: res.err.msg }))` with `class BadXml extends NamedError("BadXml")<{ line: number; message: string }> {}`
- `Xml.Declaration` (interface) → `onprocessinginstruction(name, data)` with `name === "?xml"` (`htmlparser2`); with `fast-xml-parser` the `?xml` key of the result
- `Xml.Doctype` (interface) → `onprocessinginstruction(name, data)` with `name === "!doctype"`
- `Xml.StartElement` (interface) → `onopentag(name, attribs) { … }`
- `Xml.EndElement` (interface) → `onclosetag(name) { … }`
- `Xml.Text` (interface) → `ontext(text) { … }`; CDATA is bracketed by `oncdatastart()` / `oncdataend()`
- `Xml.Comment` (interface) → `oncomment(text) { … }`
- `Xml.ProcessingInstruction` (interface) → `onprocessinginstruction(name, data) { … }`
- `Xml.Event` (type) → The handler object passed to `new Parser({ onopentag, ontext, onclosetag }, { xmlMode: true })`. If you want values instead of callbacks: `type XmlEvent = { kind: "open"; name: string; attrs: Record<string, string> } | { kind: "text"; text: string } | { kind: "close"; name: string }` pushed from those callbacks
- `Xml.Element` (interface) → With `fast-xml-parser` an element is a plain object: `{ title: "…", "@_id": "7", item: [ … ] }`. With a DOM (`@xmldom/xmldom`, browsers): the standard `Element`
- `Xml.DecodeOptions` (interface) → Parser options of the chosen library (for example `new XMLParser({ ignoreAttributes: false, processEntities: false })`)
- `Xml.ElementsOptions` (interface) → No per-element limit option; cap the input size before parsing
- `Xml.decodeString` → Tree: `const doc = new XMLParser({ ignoreAttributes: false }).parse(text)`. Events: `const p = new Parser(handler, { xmlMode: true }); for await (const chunk of textStream) p.write(chunk); p.end()`
- `Xml.decode` → `new XMLParser().parse(bytes)` (accepts a `Uint8Array` / `Buffer`), or decode first: `res.body.pipeThrough(new TextDecoderStream())`
- `Xml.elements` → `const items = new XMLParser({ isArray: (_name, jpath) => jpath === "rss.channel.item" }).parse(xml).rss.channel.item`; typed: `await use(decode(z.array(Item))(items))`
- `Xml.encodeString` → `new XMLBuilder({ ignoreAttributes: false, format: true }).build({ note: { "@_id": "7", body: "hi" } })`
- `Xml.encode` → `new TextEncoder().encode(builder.build(doc))`

## Use these instead

Nobody chooses XML; XML happens to people. When it does, they deserve a parser with a bug tracker.

- Nothing to install: Browsers only: `new DOMParser().parseFromString(xml, "application/xml")` and `XMLSerializer`. Node, Deno, Bun and Workers have no XML parser
- [fast-xml-parser](https://www.npmjs.com/package/fast-xml-parser): XML to plain objects and back (`XMLParser`, `XMLBuilder`, `XMLValidator`). Fits because: synchronous, MIT, no native code; the object goes straight into `decode(schema)`.
- [htmlparser2](https://www.npmjs.com/package/htmlparser2): fast callback (SAX-style) parser with an `xmlMode`. Fits because: push chunks with `write`, MIT; forgiving rather than validating, so pair it with a schema.
- [@xmldom/xmldom](https://www.npmjs.com/package/@xmldom/xmldom): W3C `DOMParser` / `XMLSerializer` for non-browser runtimes. Fits because: the standard DOM API, MIT; code runs unchanged in a browser.

## Notes and gaps

- Gap, stated plainly: none of the maintained picks is a strict streaming XML 1.0 parser with built-in size limits, which is what upstream wrote. If you parse multi-gigabyte or hostile XML, that requirement is real and you should evaluate a strict SAX parser separately. better-effect does not plan to fill it.
- XML security basics still apply: no DTD processing, no external entities, bounded input.
- Docs: section "XML (upstream `Xml`)" in "Data formats: bring a parser".

---
<!-- file: api/packages/effect/encoding/Yaml.md -->

# packages/effect/encoding/Yaml → better-effect

Upstream purpose: A YAML 1.2 reader and printer written in-tree: parse one document or a multi-document stream into JavaScript values, and print a value or a list of values back as YAML, each returning a typed error result.

Module disposition: out-of-scope → the `yaml` package (`parse`, `parseAllDocuments`, `stringify`); `Bun.YAML.parse` on Bun

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `parse` | const | `out-of-scope` | `import { parse } from "yaml"; const raw = parse(text)`; typed: `const doc = await use(decode(Manifest)(parse(text)))` | The parser throws on bad input. For a config file: `config(Schema, parse(await readFile(path, "utf8")))` with `@better-effect/config`; a file that does not match then fails as `ConfigError`. `yaml` throws `YAMLParseError` with `linePos`. It parses YAML 1.2 core schema by default, so `no` stays a string |
| `parseAll` | const | `out-of-scope` | `import { parseAllDocuments } from "yaml"; const docs = parseAllDocuments(text).map((d) => d.toJS())` | Each document carries its own `errors` array; check `d.errors.length` before `toJS()` when the input is untrusted |
| `stringify` | const | `out-of-scope` | `import { stringify } from "yaml"; const text = stringify(value, { indent: 2 })` | Upstream's only option is `indent`; the library has the same one |
| `stringifyAll` | const | `out-of-scope` | `values.map((v) => stringify(v)).join("---\n")` | A document stream is documents joined by the separator line |

## You already have this

1,973 lines of YAML, a format whose specification is longer than the language it configures. Outsourcing this is a kindness to everyone.

**Not ours to ship; write or use this instead** (`out-of-scope`, 4)

- `Yaml.parse` → `import { parse } from "yaml"; const raw = parse(text)`; typed: `const doc = await use(decode(Manifest)(parse(text)))`
- `Yaml.parseAll` → `import { parseAllDocuments } from "yaml"; const docs = parseAllDocuments(text).map((d) => d.toJS())`
- `Yaml.stringify` → `import { stringify } from "yaml"; const text = stringify(value, { indent: 2 })`
- `Yaml.stringifyAll` → `values.map((v) => stringify(v)).join("---\n")`

## Use these instead

Two mature YAML libraries exist. A third, embedded in an effect system, was not on anyone's list.

- Nothing to install: Bun only: `Bun.YAML.parse(text)` and `.yaml` imports. Nothing in Node, Deno core, browsers or Workers
- [yaml](https://www.npmjs.com/package/yaml): YAML 1.2 / 1.1 parser and printer with comments, documents and a full AST. Fits because: synchronous plain functions, zero dependencies, ISC, ships its own types.
- [js-yaml](https://www.npmjs.com/package/js-yaml): the long-standing `load` / `dump` implementation. Fits because: small and fast when you need values only; MIT.
- [confbox](https://www.npmjs.com/package/confbox): `parseYAML` / `stringifyYAML` next to TOML, JSON5, JSONC and INI. Fits because: one dependency for every config dialect.

## Notes and gaps

- Never `load` untrusted YAML with custom tags enabled. Both picks default to safe schemas; keep it that way and validate the result with `decode(schema)`.
- Printing errors (upstream `kind: "Encode"`): cycles and unsupported values throw from `stringify`. That is a defect unless the value came from outside, in which case validate it first.

---
<!-- file: api/packages/effect/encoding/Zip.md -->

# packages/effect/encoding/Zip → better-effect

Upstream purpose: A streaming zip codec: decode archive bytes into entries (header with path, type, compression method, mtime, size and mode, plus a body stream or in-memory content) and encode entries into archive bytes with store or deflate compression, with constructors for file, streamed file and directory entries.

Module disposition: out-of-scope → a zip library (`fflate` everywhere, `@zip.js/zip.js` for Web Streams and random access, `client-zip` for streamed downloads)

Package fate: see package summary (`encoding/index`, this batch): no `@better-effect/encoding`

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ZipError` | class | `out-of-scope` | `fflate` throws (or passes to the callback) a `FlateError` with a numeric `code`. Typed: `catch (e) { return fail(new BadArchive({ message: String(e) })) }` | Upstream kinds (`InvalidHeader`, `Checksum`, `Truncated`, …) are the library's codes |
| `isZipError` | const | `platform` | `e instanceof BadArchive`, or `r.error.name === "BadArchive"` on a settled result | No guard function per error class |
| `EntryType` | type | `platform` | `name.endsWith("/") ? "directory" : "file"` | That is how the format itself says it |
| `Method` | type | `out-of-scope` | `fflate`: `{ level: 0 }` stores, `{ level: 1..9 }` deflates; streaming classes `ZipPassThrough` and `ZipDeflate` | Two methods, same two |
| `Header` | interface | `out-of-scope` | `fflate` streaming: `file.name`, `file.size`, `file.originalSize`, `file.compression`. `@zip.js/zip.js`: `entry.filename`, `entry.directory`, `entry.lastModDate`, `entry.uncompressedSize` | Field names differ per library |
| `Entry` | interface | `out-of-scope` | `new Unzip((file) => { file.ondata = (err, chunk, final) => { … }; file.start() })`; with `@zip.js/zip.js`: `await entry.getData(writable)` | Body as callbacks (`fflate`) or as a `WritableStream` target (`zip.js`) |
| `ContentEntry` | interface | `out-of-scope` | `const files = unzipSync(bytes)` gives `Record<string, Uint8Array>` | Name to content; no wrapper object |
| `EntryOptions` | interface | `out-of-scope` | Per-file tuple: `{ "run.sh": [bytes, { mtime: new Date(), os: 3, attrs: 0o755 << 16 }] }` | Unix mode goes in the external attributes, as the format dictates |
| `FileOptions` | interface | `out-of-scope` | `{ "photo.jpg": [bytes, { level: 0 }] }` | Store already-compressed data |
| `FileStreamOptions` | type | `out-of-scope` | `new ZipDeflate("big.log", { level: 6 })` or `new ZipPassThrough("raw.bin")` | The size-up-front rule for stored streams is handled by the library |
| `file` | const | `out-of-scope` | `import { zipSync, strToU8 } from "fflate"; const archive = zipSync({ "hello.txt": strToU8("hello") })` | — |
| `fileStream` | const | `out-of-scope` | `const f = new ZipDeflate("big.log"); zip.add(f); for await (const chunk of body) f.push(chunk); f.push(new Uint8Array(0), true)` | `zip` is the streaming writer from `encode` |
| `directory` | const | `out-of-scope` | Nested object: `zipSync({ logs: { "a.txt": bytes } })`; an empty directory is `{ "logs/": new Uint8Array(0) }` | — |
| `decode` | const | `out-of-scope` | In memory: `const files = unzipSync(new Uint8Array(await res.arrayBuffer()))`. Streaming: `const unzip = new Unzip(onFile); unzip.register(UnzipInflate); for await (const chunk of res.body) unzip.push(chunk); unzip.push(new Uint8Array(0), true)` | For large remote archives prefer `@zip.js/zip.js` with `HttpRangeReader`: it reads the central directory and fetches only the entries you ask for |
| `encode` | const | `out-of-scope` | `const zip = new Zip((err, chunk, final) => { controller.enqueue(chunk); if (final) controller.close() }); …; zip.end()`; for a browser download: `downloadZip(files).body` from `client-zip` | Output is produced incrementally either way |

## You already have this

Zip keeps its table of contents at the end of the file, which makes "streaming zip decoder" a phrase that needs footnotes. Upstream wrote the footnotes too.

**Already in the language or runtime** (`platform`, 2)

- `Zip.isZipError` → `e instanceof BadArchive`, or `r.error.name === "BadArchive"` on a settled result
- `Zip.EntryType` (type) → `name.endsWith("/") ? "directory" : "file"`

**Not ours to ship; write or use this instead** (`out-of-scope`, 13)

- `Zip.ZipError` → `fflate` throws (or passes to the callback) a `FlateError` with a numeric `code`. Typed: `catch (e) { return fail(new BadArchive({ message: String(e) })) }`
- `Zip.Method` (type) → `fflate`: `{ level: 0 }` stores, `{ level: 1..9 }` deflates; streaming classes `ZipPassThrough` and `ZipDeflate`
- `Zip.Header` (interface) → `fflate` streaming: `file.name`, `file.size`, `file.originalSize`, `file.compression`. `@zip.js/zip.js`: `entry.filename`, `entry.directory`, `entry.lastModDate`, `entry.uncompressedSize`
- `Zip.Entry` (interface) → `new Unzip((file) => { file.ondata = (err, chunk, final) => { … }; file.start() })`; with `@zip.js/zip.js`: `await entry.getData(writable)`
- `Zip.ContentEntry` (interface) → `const files = unzipSync(bytes)` gives `Record<string, Uint8Array>`
- `Zip.EntryOptions` (interface) → Per-file tuple: `{ "run.sh": [bytes, { mtime: new Date(), os: 3, attrs: 0o755 << 16 }] }`
- `Zip.FileOptions` (interface) → `{ "photo.jpg": [bytes, { level: 0 }] }`
- `Zip.FileStreamOptions` (type) → `new ZipDeflate("big.log", { level: 6 })` or `new ZipPassThrough("raw.bin")`
- `Zip.file` → `import { zipSync, strToU8 } from "fflate"; const archive = zipSync({ "hello.txt": strToU8("hello") })`
- `Zip.fileStream` → `const f = new ZipDeflate("big.log"); zip.add(f); for await (const chunk of body) f.push(chunk); f.push(new Uint8Array(0), true)`
- `Zip.directory` → Nested object: `zipSync({ logs: { "a.txt": bytes } })`; an empty directory is `{ "logs/": new Uint8Array(0) }`
- `Zip.decode` → In memory: `const files = unzipSync(new Uint8Array(await res.arrayBuffer()))`. Streaming: `const unzip = new Unzip(onFile); unzip.register(UnzipInflate); for await (const chunk of res.body) unzip.push(chunk); unzip.push(new Uint8Array(0), true)`
- `Zip.encode` → `const zip = new Zip((err, chunk, final) => { controller.enqueue(chunk); if (final) controller.close() }); …; zip.end()`; for a browser download: `downloadZip(files).body` from `client-zip`

## Use these instead

Deflate is in every runtime; the container around it is in none. One dependency closes that gap, and it is eight kilobytes.

- Nothing to install: `CompressionStream("deflate-raw")` / `DecompressionStream("deflate-raw")` do the compression but not the zip container; nothing built in reads or writes `.zip`
- [fflate](https://www.npmjs.com/package/fflate): zip, gzip, zlib and deflate in pure JavaScript, sync, async and streaming. Fits because: works on every runtime, MIT, tiny; plain functions over `Uint8Array`.
- [@zip.js/zip.js](https://www.npmjs.com/package/@zip.js/zip.js): zip reader/writer on Web Streams with Zip64, encryption and HTTP range reads. Fits because: `ReadableStream` / `WritableStream` in and out, uses native `CompressionStream`; BSD-3-Clause.
- [client-zip](https://www.npmjs.com/package/client-zip): streams a zip of `Response`s, `File`s or async iterables as one `Response`. Fits because: a single function returning a Web `Response`; MIT; ideal for "download all".

## Notes and gaps

- Zip bombs and path traversal: check `originalSize` against a budget before inflating and reject names with `..` or a leading `/` before writing to disk.
- Wrap the callback APIs once in an async generator if you want to feed entries to `@better-effect/stream`; do not build a general recipe for it.
- Docs: shared section "Archives: tar and zip (upstream `Tar`, `Zip`)" in "Data formats: bring a parser".

---
<!-- file: api/packages/effect/encoding/index.md -->

# packages/effect/encoding/index → better-effect

Upstream purpose: The entry point of the `effect/encoding` subpath: re-exports seventeen modules as namespaces. Together they cover text encodings of bytes (Base64, Base64Url, Hex), config dialects (INI, JSON5, JSONC, TOML, YAML), streaming data formats (CSV, JSON arrays, NDJSON, SSE, XML), archives (tar, zip), a schema-derived binary format and the shared error.

Module disposition: out-of-scope → no `@better-effect/encoding`: byte-to-text encodings are platform built-ins, NDJSON is a `@better-effect/stream` recipe, every other format is a parser library whose output goes through `@better-effect/schema` `decode(schema)`

Package fate: not needed (the `effect/encoding` subpath of the `effect` package; better-effect ships no encoding package). Base64, Base64Url and Hex → platform (`Uint8Array` ES2026 methods, `TextEncoder` / `TextDecoder`). Ndjson → recipe on `@better-effect/stream` (`splitLines`, `map`, `mapOp`) with one proposal, N-C18-01. EncodingError → app-declared `NamedError` failures from `@better-effect/core`. Ini, Json5, Jsonc, Toml, Yaml, Csv, JsonArray, Sse, Xml, Tar, Zip, SchemaBinary → out of scope with npm picks; typed results through `@better-effect/schema`, config files through `@better-effect/config`

## Exports (17)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Base64` | namespace-re-export | `platform` | No namespace to import; see `encoding/Base64`: `bytes.toBase64()` / `Uint8Array.fromBase64(text)` | ES2026; `Buffer` or `uint8array-extras` on Node 24/24 |
| `Base64Url` | namespace-re-export | `platform` | No namespace to import; see `encoding/Base64Url`: `bytes.toBase64({ alphabet: "base64url", omitPadding: true })` / `Uint8Array.fromBase64(text, { alphabet: "base64url" })` | Same Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('base64url')`; `new Uint8Array(Buffer.from(s, 'base64url'))`. |
| `Csv` | namespace-re-export | `out-of-scope` | No namespace to import; see `encoding/Csv`: `mapOp(source.pipe(parse({ columns: true })), decode(Row))` with `csv-parse` | Bring a CSV library |
| `EncodingError` | namespace-re-export | `core` | No namespace to import; see `encoding/EncodingError`: `class BadEncoding extends NamedError("BadEncoding")<{ format: string; message: string }> {}` | App-declared failure (CC-01) |
| `Hex` | namespace-re-export | `platform` | No namespace to import; see `encoding/Hex`: `bytes.toHex()` / `Uint8Array.fromHex(text)`; random ids `crypto.getRandomValues(new Uint8Array(8)).toHex()` | ES2026; `Buffer` on older Node Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('hex')`; `new Uint8Array(Buffer.from(s, 'hex'))`. |
| `Ini` | namespace-re-export | `out-of-scope` | No namespace to import; see `encoding/Ini`: `parse(text)` from `ini` | Bring a parser |
| `Json5` | namespace-re-export | `out-of-scope` | No namespace to import; see `encoding/Json5`: `JSON5.parse(text)` from `json5` | Bring a parser |
| `JsonArray` | namespace-re-export | `out-of-scope` | No namespace to import; see `encoding/JsonArray`: `JSON.parse(text).items`, or `res.body.pipeThrough(new JSONParser({ paths: ["$.items.*"] }))` from `@streamparser/json-whatwg` | Platform for normal sizes, a streaming parser for huge ones |
| `Jsonc` | namespace-re-export | `out-of-scope` | No namespace to import; see `encoding/Jsonc`: `parse(text, errors, { allowTrailingComma: true })` from `jsonc-parser` | Bring a parser |
| `Ndjson` | namespace-re-export | `package` | No namespace to import; see `encoding/Ndjson`: `map(splitLines(text), (l) => JSON.parse(l))` and `map(values, (v) => JSON.stringify(v) + "\n")` with `@better-effect/stream` | Recipe on existing operators; N-C18-01 adds a line-length cap |
| `SchemaBinary` | namespace-re-export | `out-of-scope` | No namespace to import; see `encoding/SchemaBinary`: `pack(value)` / `decode(Msg)(unpack(bytes))` with `msgpackr` | Use an interoperable binary format |
| `Sse` | namespace-re-export | `out-of-scope` | No namespace to import; see `encoding/Sse`: `res.body.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream())` from `eventsource-parser` | Standard protocol, one small parser |
| `Tar` | namespace-re-export | `out-of-scope` | No namespace to import; see `encoding/Tar`: `for await (const entry of source.pipe(tar.extract())) { … }` with `tar-stream` | Bring an archive library |
| `Toml` | namespace-re-export | `out-of-scope` | No namespace to import; see `encoding/Toml`: `parse(text)` from `smol-toml` | Bring a parser |
| `Xml` | namespace-re-export | `out-of-scope` | No namespace to import; see `encoding/Xml`: `new XMLParser({ ignoreAttributes: false }).parse(text)` from `fast-xml-parser` | Bring a parser |
| `Yaml` | namespace-re-export | `out-of-scope` | No namespace to import; see `encoding/Yaml`: `parse(text)` / `stringify(value)` from `yaml` | Bring a parser |
| `Zip` | namespace-re-export | `out-of-scope` | No namespace to import; see `encoding/Zip`: `unzipSync(bytes)` / `zipSync(files)` from `fflate` | Bring an archive library |

## You already have this

Seventeen namespaces. Three are methods on `Uint8Array`, one is `JSON.parse` in a loop, and the rest are other people's file formats.

**Already in the language or runtime** (`platform`, 3)

- `index.Base64` → No namespace to import; see `encoding/Base64`: `bytes.toBase64()` / `Uint8Array.fromBase64(text)` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('base64')`; `new Uint8Array(Buffer.from(s, 'base64'))`)
- `index.Base64Url` → No namespace to import; see `encoding/Base64Url`: `bytes.toBase64({ alphabet: "base64url", omitPadding: true })` / `Uint8Array.fromBase64(text, { alphabet: "base64url" })` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('base64url')`; `new Uint8Array(Buffer.from(s, 'base64url'))`)
- `index.Hex` → No namespace to import; see `encoding/Hex`: `bytes.toHex()` / `Uint8Array.fromHex(text)`; random ids `crypto.getRandomValues(new Uint8Array(8)).toHex()` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('hex')`; `new Uint8Array(Buffer.from(s, 'hex'))`)

**Not ours to ship; write or use this instead** (`out-of-scope`, 12)

- `index.Csv` → No namespace to import; see `encoding/Csv`: `mapOp(source.pipe(parse({ columns: true })), decode(Row))` with `csv-parse`
- `index.Ini` → No namespace to import; see `encoding/Ini`: `parse(text)` from `ini`
- `index.Json5` → No namespace to import; see `encoding/Json5`: `JSON5.parse(text)` from `json5`
- `index.JsonArray` → No namespace to import; see `encoding/JsonArray`: `JSON.parse(text).items`, or `res.body.pipeThrough(new JSONParser({ paths: ["$.items.*"] }))` from `@streamparser/json-whatwg`
- `index.Jsonc` → No namespace to import; see `encoding/Jsonc`: `parse(text, errors, { allowTrailingComma: true })` from `jsonc-parser`
- `index.SchemaBinary` → No namespace to import; see `encoding/SchemaBinary`: `pack(value)` / `decode(Msg)(unpack(bytes))` with `msgpackr`
- `index.Sse` → No namespace to import; see `encoding/Sse`: `res.body.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream())` from `eventsource-parser`
- `index.Tar` → No namespace to import; see `encoding/Tar`: `for await (const entry of source.pipe(tar.extract())) { … }` with `tar-stream`
- `index.Toml` → No namespace to import; see `encoding/Toml`: `parse(text)` from `smol-toml`
- `index.Xml` → No namespace to import; see `encoding/Xml`: `new XMLParser({ ignoreAttributes: false }).parse(text)` from `fast-xml-parser`
- `index.Yaml` → No namespace to import; see `encoding/Yaml`: `parse(text)` / `stringify(value)` from `yaml`
- `index.Zip` → No namespace to import; see `encoding/Zip`: `unzipSync(bytes)` / `zipSync(files)` from `fflate`

**Provided by better-effect** (2)

- `index.EncodingError` → No namespace to import; see `encoding/EncodingError`: `class BadEncoding extends NamedError("BadEncoding")<{ format: string; message: string }> {}` (`core`)
- `index.Ndjson` → No namespace to import; see `encoding/Ndjson`: `map(splitLines(text), (l) => JSON.parse(l))` and `map(values, (v) => JSON.stringify(v) + "\n")` with `@better-effect/stream` (`package`)

## Use these instead

A standard library that parses YAML, zips files and speaks its own binary protocol is a distribution. Here is the short shopping list instead.

- Nothing to install: `Uint8Array.fromBase64` / `toBase64` / `fromHex` / `toHex`, `TextEncoder` / `TextDecoder` (and the `*Stream` forms), `JSON`, `CompressionStream`, `EventSource`, `crypto.getRandomValues`
- [confbox](https://www.npmjs.com/package/confbox): INI, JSON5, JSONC, TOML and YAML parsers in one small package. Fits because: plain synchronous functions; output goes into `config(schema, source)`.
- [csv-parse](https://www.npmjs.com/package/csv-parse): streaming CSV parser. Fits because: async-iterable output for `@better-effect/stream`.
- [eventsource-parser](https://www.npmjs.com/package/eventsource-parser): Server-Sent Events parser as a `TransformStream`. Fits because: Web Streams between `fetch` and your op.
- [msgpackr](https://www.npmjs.com/package/msgpackr): MessagePack binary serialisation. Fits because: interoperable replacement for a private binary format.
- [fflate](https://www.npmjs.com/package/fflate): zip and deflate on every runtime. Fits because: plain functions over `Uint8Array`.
- [tar-stream](https://www.npmjs.com/package/tar-stream): streaming tar. Fits because: async-iterable entries.
- [fast-xml-parser](https://www.npmjs.com/package/fast-xml-parser): XML to objects and back. Fits because: object output validated by `decode(schema)`.

## Notes and gaps

- Package fate: `effect/encoding` is a subpath of the `effect` package, not its own npm package. Its fate is "not needed": nothing in it requires a runtime, and the parts worth keeping are a boundary rule (bytes and text from outside pass `decode(schema)` before they are typed) and one recipe (NDJSON).
- Disposition of the module row is `out-of-scope` because twelve of the seventeen namespaces are; three are `platform`, one `package`, one `core`.
- Proposal from this batch: N-C18-01, `@better-effect/stream` `splitLines(src, { maxLength })` with a typed `LineTooLong` failure (see `encoding/Ndjson`).
- Proposed docs: a new page "Data formats: bring a parser" (one section per out-of-scope module, each naming the upstream module in its heading), a section "Base64 and hex (upstream `Base64`, `Base64Url`, `Hex`)" in "Plain data: use the platform", and a section "NDJSON (upstream `Ndjson`)" in "Streams".
- Runtime support is stated per module. The short version: the ES2026 `Uint8Array` Base64/hex methods are missing on Node 24 and 24, so examples show the `Buffer` spelling next to the standard one.
- Judgment calls to confirm at reconciliation: (1) no named NDJSON helpers in `@better-effect/stream`; (2) SSE reading stays a recipe over `eventsource-parser` rather than a recipe feature.
