# The order of names

- First: the name from the platform or from JavaScript.
- Second: the name from Effect, when a JavaScript developer reads it correctly and it means the same.
- Third: the name from Rust.
- A new name needs a written reason.
- No alias before version 1. One name for each export.
- Doc pages are in kebab-case. Case pairs share a page.
- Our packages never shadow a platform global and never reuse a platform error name.
- One word has one meaning across packages.
- Time is the ambient `now` and `sleep` of the op context.
