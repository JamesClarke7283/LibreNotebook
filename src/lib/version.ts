// The version lives in neutralino.config.json so the desktop shell, the
// packaging scripts and the app can't disagree. Importing the JSON means
// `bun build --compile` bakes it into the binary.

import config from "../../neutralino.config.json" with { type: "json" };

export function getVersion(): string {
  return config.version;
}
