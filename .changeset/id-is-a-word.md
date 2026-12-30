---
'@better-effect/lint': patch
---

The `naming-convention` rule treats `Id` as a word, not as an initialism (DL-513). It no longer reports names such as `userId`, `IdSource` and `cryptoIds`. The other initialisms, for example `Json` and `Url`, are still reported.
