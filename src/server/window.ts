// The desktop window: Neutralino's native binary, pointed at our server.

import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

const exe = process.platform === "win32" ? ".exe" : "";
const NAME = `librenotebook-window${exe}`;

function firstExisting(paths: string[]): string | null {
  return paths.find((p) => existsSync(p)) ?? null;
}

function findBinary(): string | null {
  const here = dirname(process.execPath);
  const os = { linux: "linux", darwin: "mac", win32: "win" }[
    process.platform as string
  ];
  return firstExisting([
    join(here, NAME),
    join(here, "../lib/librenotebook", NAME),
    // From source, where `bun run neu:update` puts them.
    join(import.meta.dir, `../../bin/neutralino-${os}_${process.arch}${exe}`),
  ]);
}

/** The folder with neutralino.config.json and resources/. */
function findConfig(): string | null {
  const here = dirname(process.execPath);
  const folders = [
    join(here, "../share/librenotebook"),
    join(here, "../Resources"),
    here,
    join(import.meta.dir, "../.."),
  ];
  return (
    folders.find((f) => existsSync(join(f, "neutralino.config.json"))) ?? null
  );
}

/** Opens the window and resolves once it's closed. False: this build
 *  doesn't include one. */
export async function openWindow(url: string): Promise<boolean> {
  const binary = findBinary();
  if (!binary) return false;
  const config = findConfig();
  const child = Bun.spawn(
    [
      binary,
      `--url=${url}`,
      ...(config
        ? [`--path=${config}`, "--res-mode=directory"]
        : ["--window-title=LibreNotebook"]),
    ],
    { stdio: ["ignore", "inherit", "inherit"] },
  );
  const stop = () => child.kill();
  process.once("exit", stop);
  await child.exited;
  process.off("exit", stop);
  return true;
}
