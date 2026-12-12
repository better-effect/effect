# The decision log

- The decision log is in parts. New entries go into the newest part. The index names it.
- A part is a table. Insert a row, then fill its cells from the last cell back.
- Start a new part when the newest part passes 30 kB of text.
- After a new entry: update both range markers in the part, and the range in the Drive index.
- A decision id is `DL-<n>`. Use the next free id. Read it from the log. Do not recall it.
- A question id is `Q<n>`. The numbers continue across sessions. Read the last one from the question queue.
