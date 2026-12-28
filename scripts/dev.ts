// `bun run dev`: the API, restarting when its code changes, and Vite in
// front of it for the web app. With --window also the desktop window.
// WEB_PORT and API_PORT move them if the usual ones (5173, 5174) are taken.

import { openWindow } from "../src/server/window.ts";

const WEB_PORT = process.env.WEB_PORT ?? "5173";
const API_PORT = process.env.API_PORT ?? "5174";
const windowed = process.argv.includes("--window");

const children = [
  Bun.spawn(["bun", "--watch", "--no-clear-screen", "src/server/main.ts"], {
    env: {
      ...process.env,
      PORT: API_PORT,
      ...(windowed && { LIBRENOTEBOOK_WINDOW: "1" }),
    },
    stdio: ["inherit", "inherit", "inherit"],
  }),
  Bun.spawn(["bunx", "vite"], {
    env: { ...process.env, API_PORT, WEB_PORT },
    stdio: ["inherit", "inherit", "inherit"],
  }),
];

function stop(code: number): never {
  for (const child of children) child.kill();
  process.exit(code);
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

if (windowed) {
  const web = `http://localhost:${WEB_PORT}`;
  for (const url of [web, `http://127.0.0.1:${API_PORT}`]) {
    while (!(await fetch(url).catch(() => null))) await Bun.sleep(200);
  }
  if (!(await openWindow(web))) {
    console.error("No window binary. Run `bun run neu:update` first.");
    stop(1);
  }
  stop(0);
}

// One going down leaves the other useless.
stop(await Promise.race(children.map((c) => c.exited)));
