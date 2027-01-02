---
'@better-effect/cli': patch
---

The generated `airlocks/http.ts` keeps an `application/problem+json` body as the `problem` field of `HTTPStatus` and `HTTPUnavailable`.
