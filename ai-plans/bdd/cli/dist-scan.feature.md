@cli @DL-37 @CK-05 @G-06 @PC-113 @EA-14
Feature: dist scan of the built files (packages/cli)
  As a maintainer who publishes the packages
  I want the built output checked for module-level await, a leftover using declaration,
  a side-effect entry that names no real file of the package, and a missing build
  So that nothing that breaks the publish rules reaches a user

  Every finding is { id, file, line, message }. The ids are be/no-top-level-await, be/side-effects and be/no-dist.

  scanBuiltText(file, text):
    1. The text is parsed with the TypeScript parser: as JavaScript for .js and .mjs files, as TypeScript for .ts files.
       A file without any import or export is read as a module too, so a leading await is never a call or an element access.
    2. The walk follows what runs when the module loads. It enters statements, blocks, if, try, loops, labelled
       statements and expressions. Of a function, arrow, method, accessor or constructor it enters only the computed
       name and the decorators. Of a class it enters the extends expression, the class decorators, and the computed
       names and decorators of its members. Of an object literal it enters computed names and values, and its methods
       and accessors follow the function rule. An await expression, a for await loop or an await using declaration
       met on this walk is one be/no-top-level-await finding at its first line.
    3. A second walk covers the whole file. Every using or await using declaration that step 2 did not report is one
       finding with the same id and a message about the using declaration left in the output.
    4. Findings come back sorted by line.

  checkSideEffects(file, manifest), a pure shape check:
    1. No finding when sideEffects is false.
    2. No finding when sideEffects is a list of exactly one string that starts with "./", holds none of the pattern
       characters * ? [ ] { } ! and no backslash, and whose segments after "./" are never empty, "." or "..".
    3. Anything else is one be/side-effects finding at line 1 of the file.

  scanDist(packageDir, fs):
    1. The kind of <packageDir>/dist is asked first. A missing dist, or a dist that is not a folder, is one be/no-dist
       finding, and the scan stops there.
    2. The real path of dist is resolved once; that folder is the build tree. Every listed entry is classified as
       folder, file, other or missing before its name is looked at. Folders are walked; files ending in .js or .mjs
       are read and scanned; every other file and every "other" entry is skipped.
    3. Before a folder is listed or a .js or .mjs file is read, its real path must equal the resolved path of its
       folder joined with its name. Otherwise it is a symbolic link, and the scan rejects.
    4. Nothing is skipped in silence: every read, list, inspect or resolve failure rejects with the path and keeps the
       original error as the cause, and an entry that vanishes during the scan rejects too.
    5. package.json is read and checked for shape. A valid one-entry list is then checked against the real file: it
       must exist, be a regular file, and its real path must stay inside the real path of the package. A resolved path
       lies outside when the relative path is absolute, is "..", or starts with ".." followed by the path separator.
    6. All findings name paths relative to the package folder.

  Scenario: [DS-01] a module-level await is reported at its line
    Given the file dist/a.js with the text "const x = await load();"
    When scanBuiltText runs on it
    Then it returns exactly one finding: id be/no-top-level-await, file dist/a.js, line 1
    And the message names "top-level await"

  Scenario: [DS-02] for await and await using at module level are each one finding
    Given the module-level text "for await (const item of source) {}"
    And separately a text with "await using handle = open();" on line 3
    When scanBuiltText runs on each
    Then each gives exactly one be/no-top-level-await finding at its line

  Scenario: [DS-03] await inside a module-level block, if or try is reported
    Given a module-level await inside a top-level block, an if statement and a try statement, none inside a function
    When scanBuiltText runs on them
    Then each await is reported as be/no-top-level-await at its line

  Scenario: [DS-04] a using declaration inside a function is left in the output
    Given the text "function f() { using handle = open(); }"
    When scanBuiltText runs on it
    Then it returns exactly one be/no-top-level-await finding at line 1
    And the message names the "`using` declaration left in the output"

  Scenario: [DS-05] await only inside async function bodies is not reported
    Given a text where await appears only inside an async function, an async arrow assigned at module level,
    an async method of a class and an async object method
    When scanBuiltText runs on it
    Then there are no findings

  Scenario: [DS-06] await in a part that runs when a class or object is defined is reported
    Given each of "class C { [await key()]() {} }", "class D extends (await base()) {}",
    "const o = { async [await key()]() {} }" and a class with the decorator "@(await deco())"
    When scanBuiltText runs on each
    Then each gives one be/no-top-level-await finding
    And the same shapes with await only inside the method or accessor body give none

  Scenario: [DS-07] await and using inside strings, templates and comments are not code
    Given a text where "await" and "using x =" appear only in a string, a template literal and comments
    When scanBuiltText runs on it
    Then there are no findings

  Scenario: [DS-19] [regression] a file without import or export is still read as a module
    Given each of the texts "await (value);", "await [first, second];" and "await (async () => {})();" as a whole file
    Then each gives exactly one be/no-top-level-await finding, at line 1

  Scenario: [DS-08] the manifest side-effect entry has one allowed shape
    Given the manifests with sideEffects false, ["./dist/setup.js"] and ["./..setup.js"]
    When checkSideEffects runs on package.json
    Then none of them gives a finding
    And each of these gives exactly one be/side-effects finding, file package.json, line 1: sideEffects true,
    no sideEffects at all, [], ["./a.js", "./b.js"], one pattern with each of * ? [ ] { } !, ["setup.js"],
    ["./../outside.js"], ["./dist/../../outside.js"], ["./dist/./setup.js"], ["./dist//setup.js"] and
    ["./dist\\setup.js"]
    And the message is "sideEffects must be false or list exactly one file as a ./ path inside the package, without patterns"

  Scenario: [DS-09] the named side-effect file must be one real file of the package
    Given sideEffects ["./dist/setup.js"]
    When the entry is a file whose real path lies inside the real path of the package
    Then there is no be/side-effects finding, and the same holds for ["./..setup.js"]
    When the entry is missing
    Then the one finding says "sideEffects lists ./dist/setup.js, but the package has no such file"
    When the entry is a folder
    Then the one finding says "sideEffects lists ./dist/setup.js, which is a folder, not a file"
    When the entry is neither a file nor a folder
    Then the one finding says "sideEffects lists ./dist/setup.js, which is not a regular file"
    Given sideEffects ["./setup.js"], a file at the package root
    When its real path lies outside the real path of the package
    Then the one finding says "sideEffects lists ./setup.js, which resolves outside the package"
    When inspecting the entry fails, or resolving the real path of the package or of the file fails
    Then the scan rejects with "dist scan: cannot inspect ./setup.js" and the original error as the cause

  Scenario: [DS-10] a missing or unusable dist is never a pass
    Given a package whose dist is missing
    When scanDist runs
    Then it returns exactly one be/no-dist finding, file dist, line 1, "no dist folder; build the package first"
    Given a dist that is a file, or neither a file nor a folder
    Then the one be/no-dist finding says "dist is not a folder; build the package first"
    Given that inspecting dist fails
    Then the scan rejects with "dist scan: cannot inspect dist" and the cause

  Scenario: [DS-11] the walk goes into sub-folders and scans only JavaScript files
    Given sideEffects false, a clean dist/index.js, dist/sub/deep.mjs with a module-level await,
    and dist/index.d.ts and dist/index.js.map that both hold the text "await x"
    When scanDist runs
    Then it returns exactly one be/no-top-level-await finding, in dist/sub/deep.mjs

  Scenario: [DS-12] a folder whose name ends in .js is walked
    Given a folder dist/chunks.js that holds inner.js with a module-level await
    When scanDist runs
    Then it returns exactly one be/no-top-level-await finding, in dist/chunks.js/inner.js
    And dist/chunks.js itself is never read as a file

  Scenario: [DS-13] a file that cannot be read rejects the scan
    Given a built file whose read fails
    When scanDist runs
    Then it rejects with "dist scan: cannot read <path>" and the original error as the cause

  Scenario: [DS-14] a part of the build that cannot be listed or inspected rejects the scan
    Given the folder dist/sub cannot be listed
    Then the scan rejects with "dist scan: cannot list dist/sub" and the cause
    Given an entry cannot be inspected
    Then the scan rejects with "dist scan: cannot inspect <path>" and the cause
    Given the real path of a folder, of a .js entry or of dist itself cannot be resolved
    Then the scan rejects with "dist scan: cannot inspect <path>" and the cause, "dist" for dist itself
    Given a listed entry is missing when it is inspected
    Then the scan rejects with "dist scan: <path> disappeared during the scan"
    Given a dist/README.md file and an entry that is neither a file nor a folder
    Then both are skipped

  Scenario: [DS-15] the Node port tells the kinds of a path apart and passes other failures on
    Given a real temporary folder
    When nodeDistFs.entryKind runs
    Then a file is "file", a folder is "directory", an absent path and a path below a file are "missing",
    and /dev/null is "other"
    And a name of 5000 characters rejects with the code ENAMETOOLONG

  Scenario: [DS-16] a side-effect file that links out of the package is refused
    Given a real package with a clean dist, sideEffects ["./setup.js"], and setup.js a symbolic link to a file
    outside the package folder
    When scanDist runs with the Node port
    Then it returns exactly the finding "sideEffects lists ./setup.js, which resolves outside the package"
    And the same package with a regular setup.js returns no findings
    And so does one with sideEffects ["./..setup.js"] and a regular file ..setup.js

  Scenario: [DS-17] the walk refuses a symbolic link before it lists or reads it
    Given sideEffects false and a clean dist/index.js
    When dist holds a folder dist/vendor that resolves outside the package
    Then the scan rejects with "dist scan: dist/vendor is a symbolic link; replace it with the real file or folder"
    And dist/vendor is never listed
    When dist holds a folder dist/loop that resolves to dist itself
    Then the scan rejects with the same message for dist/loop, and dist/loop is never listed
    When dist holds a file dist/linked.js that resolves outside dist
    Then the scan rejects with the same message for dist/linked.js, and it is never read
    And a linked entry that would be neither listed nor read, such as dist/README.md, is skipped:
    neither the entry nor its target is read or listed

  Scenario: [DS-18] real build folders with and without links
    Given real packages with sideEffects false, scanned with the Node port
    When dist holds a clean index.js and a clean sub/deep.js
    Then there are no findings
    When the same tree also holds dist/sub/up, a link to ".."
    Then the scan rejects with "dist scan: dist/sub/up is a symbolic link; replace it with the real file or folder"
    When a clean tree holds dist/vendor, a link to a folder outside the package
    Then the scan rejects with the same message for dist/vendor
    When dist itself is a link to a real folder "out" whose a.js has a module-level await
    Then there is exactly one be/no-top-level-await finding, in dist/a.js
