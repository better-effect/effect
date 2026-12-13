# Coming from the Effect editor tooling

Effect ships a TypeScript language-service plugin and the same service inside TypeScript-Go. This page says, for each upstream feature that decides how checks are delivered, what better-effect does instead. The checks themselves are mapped in the rule catalogue.

## Editor setup

Open the repository in VS Code and accept the recommended extensions from `.vscode/extensions.json`: ESLint (`dbaeumer.vscode-eslint`) and oxlint (`oxc.oxc-vscode`). Both speak the language-server protocol, so the editor shows the findings that CI reports.

- The typed ESLint rules run on TypeScript 5.9.3, the compiler API that typescript-eslint uses.
- The compiler of record for type checking is TypeScript 7.0.2.
- No TypeScript language-service plugin is needed, and none is provided: TypeScript 7 does not load TypeScript 5 language-service plugins.

## Mapping

| Upstream item                        | Disposition | Our mechanism or reason                                                                                                 | Follow-up |
| ------------------------------------ | ----------- | ----------------------------------------------------------------------------------------------------------------------- | --------- |
| TS language-service plugin (editor)  | not needed  | the editor shows findings through the ESLint and oxlint extensions (owner decision DL-365); a plugin is tracked in #776 | #776      |
| `patch` (puts diagnostics into tsc)  | not needed  | we never patch `node_modules`; `tsc` stays stock                                                                        |           |
| CLI `diagnostics`                    | covered by  | `better-effect check --format=text\|json\|agent`                                                                        |           |
| CLI `quickfixes`                     | covered by  | `better-effect check --fix`                                                                                             |           |
| CLI `codegen`                        | open        | `check --fix` generators and `init` templates are not built yet                                                         | #493      |
| CLI `overview` / `layerinfo`         | open        | the `wire` graph is not a command yet                                                                                   | #2342     |
| CLI `setup` / `config`               | open        | `better-effect init` is not built yet                                                                                   | #564      |
| patched TS 7 compiler (`tsc` mode)   | not needed  | TypeScript 7 is the compiler of record and stays stock                                                                  |           |
| patched `tsrs`                       | not needed  | not in our toolchain                                                                                                    |           |
| Oxlint type-aware rules              | open        | typed rules run in ESLint; moving them to oxlint needs a findings-parity measurement                                    | #2343     |
| vite-plus integration                | not needed  | not in our toolchain                                                                                                    |           |
| LSP-based linter                     | covered by  | the ESLint and oxlint editor extensions                                                                                 |           |
| exit-code options per severity       | covered by  | the `strict` preset and `--max-warnings 0`                                                                              |           |
| comment directives to silence a rule | covered by  | lint disable comments; #337 makes them name the rule and give a reason                                                  | #337      |
