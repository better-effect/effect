const POLICY =
  "default-src 'self'; connect-src 'self'; script-src 'self'; style-src 'self'; img-src data:; form-action 'none'; base-uri 'none'";

export function pageHTML(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ze-factory board</title><link rel="icon" href="data:,"><link rel="stylesheet" href="board.css"></head><body><main id="board"></main><script type="module" src="board.js"></script></body></html>`;
}
