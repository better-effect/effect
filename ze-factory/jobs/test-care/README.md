# Test and run maintenance

Register a slot for `test-care` and supply three positive integers in `jobOptions.test-care`. The tracking issue must already exist. For example, with `{"tracking":5313,"slowPercent":25,"openLimit":2}`, the job looks for checks whose median increased by at least 25 percent and allows at most two open issues bearing its marker. No slot or rights are enabled by this package.

- Without rights, run the analysis locally and inspect `test-care.json` in the pass folder.
- Grant `report-test-care` to post the weekly report and request review of new signals. A trusted review comment records each decision on the tracking issue.
- Also grant `file-test-care` to file ordinary issues on the next pass. Code rechecks the signal, trusted issues with the test scope and earlier receipts before filing. The job never edits tests or gates.

The default interval is one day. The runner compares successful `gate-ran` times from the last seven days with the seven before them. Weekly reports compare completed Monday-to-Monday UTC weeks. The job keeps deduplicated timing rows in local job memory from the beginning of the older completed week. Rotated logs may leave a fresh machine without a baseline. Missing medians are shown as `not read`. Read errors withhold timing findings. Counts are per gate on this machine, with no claims about remote CI duration.

The job checks the last fourteen days of first-parent history on the fetched main commit. It matches removed exported TypeScript declarations under source directories to same-line literal test or suite titles in spec and test files. It excludes names still declared and leading bracketed case IDs. This is a review signal. The reviewer checks aliases, renames and coverage before recommending any work.

An active slowdown keeps its first review key across UTC weeks. Recovery ends the episode. A later slowdown needs a new review. The job checks the first line of trusted test issues to recover a missing filing receipt. A quoted example does not reserve a place.
