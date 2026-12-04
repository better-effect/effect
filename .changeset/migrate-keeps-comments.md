---
'@better-effect/lint': patch
---

The `migrate-*` rules keep the comments of the code they rewrite. A comment that has no place in the new code is written above the statement. A rewrite whose range holds a lint or TypeScript directive, or one that replaces a comment and cannot be shown to keep it in place as a comment, is reported without a fix.
