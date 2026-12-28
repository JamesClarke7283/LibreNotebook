// `bun src/server/main.ts [window|server] [--port N]`, and the entry of the
// compiled `librenotebook`, which opens its window unless told otherwise.

import { run } from "./cli.ts";

await run(
  process.argv.slice(2),
  process.env.LIBRENOTEBOOK_COMPILED ? "window" : "configured",
);
