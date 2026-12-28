import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { baseDataDir, dataDir } from "../../src/lib/paths.ts";
import { withUser } from "../../src/lib/request-context.ts";
import { saveStoredConfig } from "../../src/lib/server-config.ts";
import { cleanEnvironment } from "../env.ts";

const { dir } = cleanEnvironment();

test("LIBRENOTEBOOK_DATA_DIR says where", () => {
  expect(baseDataDir()).toBe(dir());
});

test.if(process.platform === "linux")("XDG_DATA_HOME on Linux", () => {
  delete process.env.LIBRENOTEBOOK_DATA_DIR;
  process.env.XDG_DATA_HOME = "/somewhere";
  expect(baseDataDir()).toBe("/somewhere/librenotebook");
});

test("without accounts everything is in one place", () => {
  expect(dataDir()).toBe(dir());
});

test("with accounts everyone has their own place", () => {
  saveStoredConfig({ serverMode: true, ownerId: "first" });
  expect(dataDir()).toBe(join(dir(), "users", "anon"));
  const as = (id: string) => withUser(id, dataDir);
  expect(as("someone")).toBe(join(dir(), "users", "someone"));
  // The first account keeps the notebooks that were already there.
  expect(as("first")).toBe(dir());
});

/** It runs once per process and looks in the current directory. */
async function migrate(target: string, project: string): Promise<void> {
  const script = `import { migrateLegacyDataDir } from ${JSON.stringify(join(import.meta.dir, "../../src/lib/paths.ts"))}; await migrateLegacyDataDir();`;
  const child = Bun.spawn([process.execPath, "-e", script], {
    cwd: project,
    env: { ...process.env, LIBRENOTEBOOK_DATA_DIR: target, LOG_FILE: "0" },
    stdout: "ignore",
  });
  expect(await child.exited).toBe(0);
}

test("a ./.data from an old version is taken over once", async () => {
  const project = await mkdtemp(join(tmpdir(), "ln-project-"));
  try {
    const legacy = join(project, ".data");
    await mkdir(join(legacy, "notebooks"), { recursive: true });
    await writeFile(join(legacy, "marker.txt"), "hello");
    await migrate(dir(), project);
    expect((await readdir(dir())).sort()).toEqual(["marker.txt", "notebooks"]);
    expect(await readdir(legacy)).toEqual([]);

    // Now that there are notebooks, another one stays where it is.
    await writeFile(join(legacy, "other.txt"), "hello");
    await migrate(dir(), project);
    expect(await readdir(dir())).not.toContain("other.txt");
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});
