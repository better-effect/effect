---
'@better-effect/lint': minor
---

The repository lint configuration is generated from the catalogue rows. Breaking: `repoConfigs`
leaves the root entry (it is exported from `@better-effect/lint/internal`, for this repository only),
and the `internal` preset and `borrowed.repo` are gone. `CatalogueRow` gains `host`, `internal` and
`requires`. `messagesOf` returns `{}` for an id without a row instead of throwing, and
`buildPresets` leaves out a row that names an unknown preset instead of throwing.
