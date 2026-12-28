---
'@better-effect/lint': patch
---

The `migrate-*` rules no longer move a bundler annotation such as `/* @__PURE__ */` away from the call it marks. A rewrite of code that holds such an annotation is reported without a fix.
