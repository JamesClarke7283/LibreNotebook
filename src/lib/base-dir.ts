// Where LibreNotebook keeps its data on this machine.
//
//   Linux  : $XDG_DATA_HOME/librenotebook  (default ~/.local/share/librenotebook)
//   macOS  : ~/Library/Application Support/librenotebook
//   Windows: %APPDATA%\librenotebook
//
// Override with $LIBRENOTEBOOK_DATA_DIR (Docker volumes, tests).
//
// This module has no imports from the rest of the app, so the logger and
// the server config can both use it without a cycle.

import { homedir, platform } from "node:os";
import { join } from "node:path";

/** App-global data directory: accounts, server settings, and (outside
 *  accounts mode) the notebooks themselves. */
export function baseDataDir(): string {
  const override = process.env.LIBRENOTEBOOK_DATA_DIR?.trim();
  if (override) return override;
  const home = homedir();
  switch (platform()) {
    case "win32":
      return join(
        process.env.APPDATA ?? join(home, "AppData", "Roaming"),
        "librenotebook",
      );
    case "darwin":
      return join(home, "Library", "Application Support", "librenotebook");
    default:
      return join(
        process.env.XDG_DATA_HOME ?? join(home, ".local", "share"),
        "librenotebook",
      );
  }
}
