# LibreNotebook

An open-source NotebookLM. Put PDFs, web pages, videos and notes in a notebook, ask questions, and get answers that show which passages they came from. Turn the sources into reports, flashcards, slides, audio and more. It works with models on your own computer through [Ollama](https://ollama.com/), and with every service that speaks OpenAI's API.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/notebook-dark.png">
  <img alt="A notebook: sources on the left, a question with a cited answer in the middle, the Studio on the right" src="docs/screenshots/notebook-light.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/shelf-dark.png">
  <img alt="The shelf with all notebooks as coloured exercise books" src="docs/screenshots/shelf-light.png">
</picture>

## What it does

- **Sources.** PDFs, web pages, YouTube videos (their transcript) and pasted text. Pictures in PDFs and pages are kept for models that can look at them.
- **Answers you can check.** Each source has its own highlighter colour. A citation opens the source with the quoted sentences marked. Ask again to get another answer next to the first.
- **Studio.** Audio conversations, narrated video slides, slide decks, mind maps, reports, flashcards, quizzes, infographics and tables, each in the language and length you choose. Audio is 5 minutes, 25 minutes or an hour, and a recorded video downloads as MP4. Save them as files or into the notebook's note.
- **Speech.** Your browser reads audio and video aloud, or a speech server records them. See [Speech](#speech).
- **Light and dark**, or whatever your device is set to.
- **For yourself or for several people.** A desktop window, or [server mode](#server-mode) with accounts that you can install as an app on phones and other computers.

## Install

Download a package from the [releases](https://github.com/JamesClarke7283/LibreNotebook/releases):

| System                | Package                                                                                                                                  |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Debian, Ubuntu, Mint  | `librenotebook_<version>_<arch>.deb`                                                                                                     |
| Fedora, openSUSE      | `librenotebook-<version>-1.<arch>.rpm`                                                                                                   |
| Any Linux             | `LibreNotebook-<version>-<arch>.AppImage`                                                                                                |
| macOS (Apple Silicon) | `LibreNotebook-<version>-macos-arm64.dmg`. Not notarised: right-click and Open the first time, or `xattr -d com.apple.quarantine <app>`. |
| Windows               | `LibreNotebook-Setup-<version>-x86_64.exe`                                                                                               |

Or run it [in Docker](#docker).

For YouTube videos you also need [`yt-dlp`](https://github.com/yt-dlp/yt-dlp) (`apt install yt-dlp`, `brew install yt-dlp`, `pip install yt-dlp`). YouTube changes often, so if videos stop working, update it first.

To download the Studio's videos as MP4 you need [`ffmpeg`](https://ffmpeg.org/download.html) (`apt install ffmpeg`, `brew install ffmpeg`, `winget install ffmpeg`). The Docker image has both.

The first start asks for two models: one that answers and an embedding model that searches your sources. With Ollama, for example:

```bash
ollama pull llama3.1
ollama pull nomic-embed-text
```

## Server mode

In server mode other devices can use your LibreNotebook in their browser. There are two ways to turn it on:

- **In the app:** Settings, Server, tick _Server mode_. Works in the desktop window too, for as long as it's open.
- **When starting it:** `librenotebook server`, or `SERVER_MODE=1` in the environment. In [Docker](#docker) it's always on.

The first account created is the **admin**. After that nobody gets in by themselves: whoever signs up has to wait until an admin accepts them, or needs an invite link. Settings, Server changes that to _invites only_ or _anyone_. Everyone has their own notebooks, and uses the models and speech server the admin set up unless they enter their own.

If you had notebooks before turning on accounts, they belong to the admin.

### Install it as an app

Server mode is a web app that can be installed (a PWA). Open it in the browser of the other device and choose _Install_ or _Add to Home Screen_. Browsers only allow that over **https** or on the same computer, so for phones put a reverse proxy with a certificate in front and tell LibreNotebook its address with `PUBLIC_URL` or in Settings. With [Caddy](https://caddyserver.com/) that is:

```
notes.example.com {
  reverse_proxy localhost:5173
}
```

## Docker

```bash
docker compose up -d
```

Then open <http://localhost:5173> and create the admin account. Notebooks, accounts and settings are in the `data` volume. Settings from [`.env.example`](.env.example) can go in a `.env` file next to `docker-compose.yml`; none are required, but set `PUBLIC_URL` if people reach it under another address, so links in mails are right.

Without Compose:

```bash
docker build -t librenotebook .
docker run -d -p 5173:5173 -v librenotebook:/data librenotebook
```

If Ollama runs on the same computer, its address from inside the container is `http://host.docker.internal:11434`, and Ollama has to listen on more than localhost (`OLLAMA_HOST=0.0.0.0`). The Compose file sets that name up; with `docker run` on Linux add `--add-host host.docker.internal:host-gateway`.

## Speech

Without any setup the browser reads the Studio's audio and video aloud with its own voices. For better voices, and recordings to download, set up a speech server in Settings, Speech:

- **Anything OpenAI-compatible.** Give its address, a key if it needs one, a model and two voices. [Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI) is an easy one to run yourself and is filled in as the example:

  ```bash
  docker run -d -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu:latest
  ```

- **ElevenLabs.** Give your API key and pick two of your voices.

The models and voices are looked up once you've entered the address and key, and become lists to choose from if the server says what it has. OpenRouter does, for each of its speech models, and Kokoro's voices are listed wherever it runs. _Play a sample_ lets you hear a voice before saving.

## Settings from the environment

[`.env.example`](.env.example) lists every variable. What's set there wins over the app and is locked in Settings, and API keys set there are never sent to a browser. That's how to run LibreNotebook for others with models you pay for.

Command line:

```
librenotebook [window]   open the desktop window
librenotebook server     run without a window, for other devices too
                         (SERVER_MODE=0 keeps it on this computer)
  --port N
  --version
  --help
```

On Windows `librenotebook server` runs but prints nothing, because it's a program without a console.

## Where your data is

| System  | Folder                                                             |
| ------- | ------------------------------------------------------------------ |
| Linux   | `$XDG_DATA_HOME/librenotebook` (or `~/.local/share/librenotebook`) |
| macOS   | `~/Library/Application Support/librenotebook`                      |
| Windows | `%APPDATA%\librenotebook`                                          |

`LIBRENOTEBOOK_DATA_DIR` changes that. Notebooks are plain JSON files, so a copy of the folder is a backup. The log, `librenotebook.log`, is there too.

## Development

You need [Bun](https://bun.sh/) 1.5 or newer.

```bash
git clone https://github.com/JamesClarke7283/LibreNotebook
cd LibreNotebook
bun install
bun run dev        # http://localhost:5173, reloads as you edit
bun run neu        # the same in the desktop window
```

Without the development server:

```bash
bun run build      # the web app, into build/client
bun start          # this computer only, or as set in Settings
bun run server     # server mode
```

Checks:

```bash
bun run check      # format, lint, types
bun run test       # everything below
bun run test:unit
bun run test:integration   # a real server and a stand-in for the models
bun run test:e2e           # the same in a real browser
```

The end-to-end tests use the Chrome or Chromium that's installed; `CHROME_PATH` points to another one.

Packages end up in `dist/`:

| Command                  | Needs                                         |
| ------------------------ | --------------------------------------------- |
| `bun run build:deb`      | `dpkg-deb`                                    |
| `bun run build:rpm`      | `rpmbuild`                                    |
| `bun run build:appimage` | nothing; downloads `appimagetool`             |
| `bun run build:macos`    | a Mac                                         |
| `bun run build:windows`  | `makensis` (NSIS), on Windows or Linux        |
| `bun run compile`        | nothing; only the programs, without a package |

It's built with [Bun](https://bun.sh/), [Solid 2](https://www.solidjs.com/), [Tailwind CSS](https://tailwindcss.com/), [LangChain.js](https://js.langchain.com/), [Better Auth](https://better-auth.com/), [Mermaid](https://mermaid.js.org/), [PDF.js](https://mozilla.github.io/pdf.js/), [Readability](https://github.com/mozilla/readability) and [Neutralinojs](https://neutralino.js.org/). [AGENTS.md](AGENTS.md) explains where things are and how releases are made.

## License

GNU Affero General Public License, version 3 or later. See [LICENSE.md](LICENSE.md).
