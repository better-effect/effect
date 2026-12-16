# The trace report

- The trace report compares the files that sessions read with the flows. Make it with <action>build:process-trace</action>.
- Its input is one folder with one log file for each session. Get the logs with <action>sessions:export-logs</action>.
- For each session it gives the number of reads, the reads off the path, the loops and the lines loaded.
- A read is off the path when no file that the session read before names the file.
- A loop is a file that one session read three times or more.
- It lists each live file that no session read.
- The report gives facts. The trace notes give the reasons. Use both for one finding.
- A read off the path with a "search" in the note of the same session: a link is missing.
- A file that no session read for a week: propose to remove it or to move it to the inbox.
- A session that loads many lines for one item: propose to split the largest file on its path.

<setup>

- `ai-sdlc/repository/setup/build.md`
- `ai-sdlc/setup/sessions.md`

</setup>
