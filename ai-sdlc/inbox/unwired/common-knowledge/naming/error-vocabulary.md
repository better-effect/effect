# The error vocabulary

- `name`: which error class it is. Errors are told apart by `name`.
- `code`: a raw identifier from an outside system, kept as received, such as `'ENOENT'`. It is optional. It is never a placeholder.
- `kind`: a portable category that we define. Code branches on it. It is also the tag of data unions.
- `reason`: only as in `AbortSignal.reason`.
- `cause`: the underlying error.
- `XxxFailure`: a union of expected error classes. The classifiers are `toXxxFailure` and `toXxxError`.
- A situation that needs a different reaction gets its own class. Example: `CommitOutcomeUnknown` next to `ConnectionFailed`.
- An AI failure has one class for each kind, with the prefix `AI` and the suffix `Error`: `AIRateLimitError`, `AIAuthenticationError`.
