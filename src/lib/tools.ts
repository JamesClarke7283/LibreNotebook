// Finding the programs we run but don't ship: yt-dlp and ffmpeg.

import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const found = new Map<string, string>();

/** Where a program is. In order: what the environment says, whatever is on
 *  PATH, then where pip and Homebrew put things, because apps started from a
 *  desktop don't get those on their PATH. Null if it isn't there; that's not
 *  remembered, so installing it doesn't need a restart. */
export async function findTool(
  name: string,
  override: string | undefined,
): Promise<string | null> {
  const known = found.get(name);
  if (known) return known;
  const isFile = (path: string) =>
    stat(path).then(
      (s) => s.isFile(),
      () => false,
    );
  const places = [
    join(homedir(), ".local/bin", name),
    join(homedir(), "bin", name),
    join("/usr/local/bin", name),
    join("/opt/homebrew/bin", name),
  ];
  let path = override && (await isFile(override)) ? override : null;
  path ??= Bun.which(name);
  for (const place of places) {
    if (path) break;
    if (await isFile(place)) path = place;
  }
  if (path) found.set(name, path);
  return path;
}

/** It isn't where it was. */
export const forgetTool = (name: string) => found.delete(name);
