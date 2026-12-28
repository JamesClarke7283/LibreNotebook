# AGENTS.md

Short guide for agents (and humans) working on LibreNotebook. Covers the release
process, versioning rules, commit conventions, CI, and where things live. Read
the [README](README.md) for the user-facing overview first; this file is about
_how to ship changes_.

## Release process

Releases are cut as **annotated git tags** named `v<semver>` (lowercase `v`, no
`release-` prefix). Pushing the tag is what triggers
[`.github/workflows/release.yml`](.github/workflows/release.yml) to build
artefacts for every supported platform and publish a single GitHub Release with
all of them attached:

| Platform       | Format                   | Install                                     |
| -------------- | ------------------------ | ------------------------------------------- |
| Linux x86_64   | `.deb`, `.rpm`, AppImage | double-click (Software Center / GDebi)      |
| Linux aarch64  | `.deb`, `.rpm`, AppImage | same                                        |
| macOS arm64    | `.dmg`                   | open .dmg → drag .app to Applications       |
| Windows x86_64 | NSIS `Setup-*.exe`       | run installer (per-user, no admin required) |

Canonical steps:

1. **Bump the version** in `neutralino.config.json` (the workflow, the packages
   and the app all read from this file).
2. **Run the tests** — `bun run test` must be green before tagging.
3. **Commit** the version bump with a message that summarises what's in the
   release (see _Commit conventions_ below).
4. **Tag and push**:

   ```bash
   git tag -a v<version> -m "v<version>: <one-line summary>"
   git push --follow-tags
   ```

   `--follow-tags` pushes the branch _and_ any annotated tags reachable from it.
   Equivalent: `git push origin master && git push origin v<version>`.
5. Watch the run in the **Actions** tab. The workflow fans out across four
   native runners (one per OS/arch). On success a release tagged `v<version>`
   lands with **eight** attached artefacts (see the table above).

The workflow has two other paths kept for compatibility:

- **Branch push that bumps `neutralino.config.json`** on `master`/`main` with no
  tag still triggers a build (legacy auto-trigger). Diff detection skips no-op
  pushes.
- **Manual `workflow_dispatch`** from the Actions UI — use this to re-publish
  the current version's artefacts.

**GitLab and GitHub.** The repository on GitLab (`git.novora.ai`) pushes itself
to `github.com/JamesClarke7283/LibreNotebook`. A tag pushed to GitLab therefore
also starts the release on GitHub, and everything pushed there becomes public.
Deleted branches and branches that diverged on GitHub are left alone.

**Tag clash.** `softprops/action-gh-release@v3` reuses an existing tag
gracefully, so a re-run won't create a duplicate. But re-running for a tag that
already published will _replace_ the attached artefacts. Re-tag deliberately.

## Versioning

We follow [SemVer 2.0.0](https://semver.org/) on the version in
`neutralino.config.json`:

| Part  | Bump when…                                                                                                      |
| ----- | --------------------------------------------------------------------------------------------------------------- |
| major | a breaking change — config-file rename, dropped run mode, DB schema break without migration, removed CLI flag   |
| minor | backward-compatible feature or new optional knob — new `.env` var, new packaging target, new ingest source type |
| patch | bugfix, doc-only update, or behaviour-preserving refactor                                                       |

Concrete examples from this project's history:

- **0.0.x → 0.1.0** would be the first minor bump after the multi-user split: a
  new `.env` flag (`MULTI_USER`) was added without breaking existing single-user
  installs.
- **0.1.0 → 0.1.1** was a patch: window-mode forces single-user regardless of
  `$MULTI_USER`, fixing a leaking-config bug.
- **0.1.1 → 0.1.2** was a patch: cross-platform release pipeline (arm64 Linux,
  macOS x86_64+arm64, Windows x86_64) — adds new artefact targets but doesn't
  change runtime behaviour.
- **0.2.10 → 0.3.0** was a minor bump: the move from Deno and Fresh to Bun and
  Solid, a new interface, server mode in Settings, the rest of the Studio and
  speech servers. Data from older versions is taken over.
- A future change that removes window mode entirely would be a major bump (drops
  a documented run mode).

## Commit conventions

Commits use a loose conventional-commit-ish prefix style. One-line summary,
lower-case prefix, optional scope in parens:

| Prefix              | When                                                         |
| ------------------- | ------------------------------------------------------------ |
| `feat:`             | new user-visible capability                                  |
| `fix:`              | bug fix                                                      |
| `docs:`             | README, AGENTS.md, in-code comments only                     |
| `chore:`            | build deps, lockfile churn, scaffolding                      |
| `test:`             | adds or fixes tests                                          |
| `test+pkg:`         | combined test + packaging change (used for the .rpm landing) |
| `feat(scope):` etc. | use a parenthesised scope when it disambiguates              |

Not strictly enforced. Aim for the _why_, not the _what_, in the body.

## CI expectations

Two workflows live under `.github/workflows/`:

- **`ci.yml`** — on every PR and every push to `master`/`main`: `bun run check`,
  all three layers of tests, and the Docker image, started and asked for its
  health.
- **`release.yml`** — see _Release process_ above. Triggers on tag push, on
  `neutralino.config.json` bumps to `master`/`main`, or via `workflow_dispatch`.

```bash
bun run check             # Biome (format, lint) and tsc; `bun run format` fixes
bun run test:unit         # tests/unit: functions on their own
bun run test:integration  # tests/integration: a real server, over HTTP
bun run test:e2e          # tests/e2e: the built app in a real Chromium
bun run test              # all of the above
```

`tests/harness.ts` starts servers on free ports with empty data directories, and
a stand-in for the model and speech servers; `tests/e2e/browser.ts` drives the
page by the words on it. Nothing touches a LibreNotebook you have running. Don't
tag a release if anything is red.

## What lives where

- **`src/lib/`** — everything that isn't about HTTP or the screen: storage
  (JSON files), ingest, search, chat, Studio, speech, settings from the
  environment. `types.ts` is shared with the web app.
- **`src/server/`** — the server. `main.ts` → `cli.ts` (commands) →
  `listener.ts` (which address) → `app.ts` (routes, who may do what) →
  `routes/`. `accounts.ts` is Better Auth plus approval and invites.
  `window.ts` opens the desktop window.
- **`src/web/`** — the web app, Solid 2. `pages/`, `notebook/` (the open
  notebook), `studio/`, `settings/`, `components/`, `lib/`. `sw.js` is the
  service worker of server mode. Colours and shared styles are in `styles.css`.
- **App version** — `neutralino.config.json` (`.version`), read by
  `src/lib/version.ts` and the build scripts.
- **Build scripts** — `scripts/build.sh` is the common step: the web app, then
  `scripts/compile.ts` puts it into one program with the server and Bun, then
  Neutralino's binary next to it. It produces `dist/staging/` and, for Linux,
  `dist/AppDir/`. Honours `LN_TARGET_OS` (linux|macos|windows) and
  `LN_TARGET_ARCH` (x86_64|aarch64). `build-deb.sh`, `build-rpm.sh`,
  `build-appimage.sh`, `build-macos.sh` and `build-windows.sh` (with
  `installer.nsi`) pack that up.
- **Cross-compiling** works from any machine to any other, because no dependency
  has native code. Keep it that way: check a new dependency for `.node` files.
  Only the `.dmg` needs a Mac, for `hdiutil` and `codesign`.
- **Data directories** — `src/lib/base-dir.ts` (per system) and
  `src/lib/paths.ts` (per account). With accounts on, everyone's data is in
  `users/<id>/`, except the first account's, which stays in the base directory:
  so notebooks from before aren't moved, and turning accounts off brings them
  back.
- **Env schema** — `.env.example` is the source of truth. Models, speech and
  mail: `src/lib/env-config.ts`. Server: `src/lib/server-config.ts`.

## How it runs

- **Window, server, configured.** The installed program opens its window unless
  told `server`; from source it does what Settings and the environment say. In
  window mode only `PORT` is read from the environment, so a stray `.env` can't
  put a sign-in page in front of a desktop app; Settings still can.
- **Server mode** (Settings, `SERVER_MODE`, or the `server` command) listens on
  all addresses and has accounts unless `MULTI_USER=0`. The first account is the
  admin; `SIGNUP_POLICY` decides about the rest, with `approval` as the default.
- **Development.** `bun run dev` runs Vite on 5173, which passes `/api` on to a
  server on 5174. `WEB_PORT` and `API_PORT` change them.
- **Requests from members** never reach the server's own network:
  use `guardedFetch` from `src/lib/net-guard.ts` for every address a user can
  enter. Requests that change something must come from our own pages; see
  `src/server/origin.ts`.

## Solid 2

It isn't Solid 1. What catches people out:

- `createEffect(compute, apply)` takes two functions; only the first tracks.
- A signal read right after writing it still has the old value.
- Don't read props or signals at the top of a component; wrap a deliberate one
  in `untrack`.
- Store setters change a draft. To replace an item, use `reconcile`.
- Data comes from async `createMemo`s, shown through `<Loading>` and
  `<Errored>`; `refresh(memo)` loads it again.

Run `bun run dev` with the browser's console open: Solid explains most mistakes
there.

## Quick checklist before tagging

- [ ] `bun run check` passes (format + lint + types)
- [ ] `bun run test` passes (all three layers)
- [ ] `neutralino.config.json` version bumped
- [ ] README and `.env.example` reflect any new knobs
- [ ] Release commit message summarises what's in the release
- [ ] Annotated tag `v<version>` created with `git tag -a`
- [ ] `git push --follow-tags`
