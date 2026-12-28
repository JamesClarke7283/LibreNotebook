// Everything but the desktop window in one file: server, web app and Bun.
//
//   bun scripts/compile.ts <outfile> [linux|macos|windows] [x86_64|aarch64]
//
// Run `bun run build` first. No dependency has native code, so any machine
// can build for any other.

import { existsSync } from "node:fs";
import config from "../neutralino.config.json";

const [outfile, os = "", arch = ""] = process.argv.slice(2);
if (!outfile) {
  console.error("usage: bun scripts/compile.ts <outfile> [os] [arch]");
  process.exit(64);
}
if (!existsSync("build/client/index.html")) {
  console.error("build/client is missing. Run `bun run build` first.");
  process.exit(1);
}

const platform =
  { linux: "linux", macos: "darwin", windows: "windows" }[os] ??
  { linux: "linux", darwin: "darwin", win32: "windows" }[
    process.platform as string
  ];
const cpu = { x86_64: "x64", aarch64: "arm64" }[arch] ?? process.arch;
const target = `bun-${platform}-${cpu}` as Bun.Build.CompileTarget;

const result = await Bun.build({
  entrypoints: ["src/server/main.ts"],
  minify: { syntax: true, whitespace: true },
  define: {
    "process.env.LIBRENOTEBOOK_COMPILED": '"1"',
    "process.env.NODE_ENV": '"production"',
  },
  compile: {
    target,
    outfile,
    assets: ["build/client"],
    // A project's Bun settings in the current folder are not ours.
    autoloadBunfig: false,
    // Windows opens a console window next to the real one otherwise. The
    // price: `librenotebook server` prints nothing there.
    ...(platform === "windows" && {
      windows: {
        hideConsole: true,
        icon: "resources/icons/icon.ico",
        title: "LibreNotebook",
        publisher: "LibreNotebook",
        description: "LibreNotebook",
        version: `${config.version}.0`,
      },
    }),
  },
});
for (const message of result.logs) console.error(message);
if (!result.success) process.exit(1);
console.log(`${result.outputs[0].path} (${target})`);
