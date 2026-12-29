// Shared types for LibreNotebook.

export type ProviderKind = "openai" | "ollama";

export interface ProviderConfig {
  /** "openai" covers any OpenAI-compatible API (OpenAI, Together, Groq, vLLM, etc.). */
  provider: ProviderKind;
  /** Base URL of the server (e.g. https://api.openai.com/v1, http://localhost:11434). */
  baseUrl: string;
  /** Required for OpenAI-compatible servers. Optional for Ollama. */
  apiKey?: string;
  /** Model identifier (e.g. gpt-4o-mini, llama3.1, nomic-embed-text). */
  model: string;
}

/** LLM provider config — adds vision flag and Ollama context-window control. */
export interface LlmProviderConfig extends ProviderConfig {
  /**
   * Whether this model can read images. For OpenAI this is a manual user
   * toggle; for Ollama this is auto-detected from `/api/show`'s
   * `capabilities` array.
   */
  hasVision: boolean;
  /**
   * Ollama-only. "auto" = ask Ollama for the model's max context length and
   * use it. A number = use that many tokens. `undefined` for OpenAI.
   */
  numCtx?: "auto" | number;
}

export interface AppSettings {
  llm: LlmProviderConfig;
  embedding: ProviderConfig;
  /** ISO timestamp when the user completed onboarding. */
  configuredAt: string;
}

/** A server that turns text into speech. Without one, the browser's own
 *  voices are used. */
export interface SpeechConfig {
  /** "openai" is any server with OpenAI's speech API. */
  service: "openai" | "elevenlabs";
  /** With /v1 for "openai", without for "elevenlabs". */
  baseUrl: string;
  apiKey?: string;
  model: string;
  /** The first explains and narrates, the second asks. */
  voices: [string, string];
}

/** Auto-generated notebook overview shown at the top of the chat. */
export type SummaryStatus = "idle" | "generating" | "failed";

export interface Notebook {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  /** Colour on the shelf, 1–6. Missing on notebooks from before 0.3. */
  cover?: number;
  sourceCount: number;
  /** 1–2 paragraph summary, with **bold** key terms (rendered client-side). */
  summary?: string;
  /** Up to 3 short questions a user might ask. */
  suggestedQuestions?: string[];
  summaryGeneratedAt?: string;
  /** ISO timestamp the most recent generation flipped to "generating".
   *  Used by the route handlers to detect orphaned jobs after a server
   *  restart and auto-rekick them. */
  summaryStartedAt?: string;
  summaryStatus?: SummaryStatus;
  summaryError?: string;
}

// ---------- Studio items ---------------------------------------------------

/** What the Studio can make out of a notebook's sources. */
export type StudioItemKind =
  | "audio"
  | "video"
  | "slides"
  | "mindmap"
  | "report"
  | "flashcards"
  | "quiz"
  | "infographic"
  | "table";
export type StudioItemStatus = "generating" | "ready" | "failed";

export type ReportFormat = "briefing" | "guide" | "faq" | "article";

/** What was asked for. Infographics have their own set (see jobs.ts). */
export interface StudioOptions {
  language: string;
  length: "short" | "standard" | "long";
  /** What to concentrate on; "" for everything. */
  description: string;
  /** Reports only. */
  format?: ReportFormat;
}

export interface Slide {
  title: string;
  points: string[];
  /** What's said while it's on screen. */
  narration: string;
}
export interface QuizQuestion {
  question: string;
  options: string[];
  /** Index into `options`. */
  answer: number;
  explanation: string;
}

/** The finished thing. Mind maps and infographics are in `mermaid`. */
export type StudioContent =
  | { kind: "audio"; lines: Array<{ speaker: 0 | 1; text: string }> }
  | { kind: "video"; slides: Slide[] }
  | { kind: "slides"; slides: Slide[] }
  | { kind: "report"; markdown: string }
  | { kind: "flashcards"; cards: Array<{ front: string; back: string }> }
  | { kind: "quiz"; questions: QuizQuestion[] }
  | { kind: "table"; columns: string[]; rows: string[][] };

/** One thing made in the Studio (right pane). */
export interface StudioItem {
  id: string;
  notebookId: string;
  kind: StudioItemKind;
  /** "Generating infographic…" while in flight, then a derived title. */
  title: string;
  status: StudioItemStatus;
  /** Snapshot of `notebook.sourceCount` at start time. */
  basedOnSources: number;
  /** For everything but infographics; kept to be able to try again. */
  options?: StudioOptions;
  content?: StudioContent;
  /** Audio and video: set once every spoken part has been recorded by the
   *  speech server. Until then the browser reads them out. */
  recording?: { parts: number; type: "mp3" | "wav"; seconds?: number };
  /** Why there is no recording although there is a speech server. */
  recordingError?: string;
  /** What's happening while it's being made, if there's more to say than
   *  "generating". */
  step?: string;
  /** Last refinement iteration (1..N). */
  iteration?: number;
  /** Latest iteration's Mermaid (overwritten each iteration; settles on
   *  the final value when status flips to "ready"). */
  mermaid?: string;
  /** Latest iteration's DONE verdict — true means refine signalled stop. */
  modelDoneVerdict?: boolean | null;
  /** Job id for the in-flight iteration; lets the client send the next
   *  /refine without re-reading the studio item. */
  jobId?: string;
  /** True while a background task is running (LLM is thinking). The
   *  client uses the true→false transition as the signal that a new
   *  iteration's Mermaid is now available to render + post back. */
  inFlight?: boolean;
  /** Chat message id where the rendered diagram lives. */
  messageId?: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export type SourceKind = "text" | "url" | "pdf" | "youtube";

export interface SourceImage {
  /** Filename within the source's images folder, e.g. "page-3-img-1.png"
   *  for PDFs or "img-1.png" for webpages. */
  filename: string;
  /** 1-based page number for PDFs, 1 for single-page sources (webpages). */
  page: number;
  width: number;
  height: number;
  /** Original web URL for webpage-extracted images (handy for citation). */
  src?: string;
  /** Alt text or caption when known. */
  alt?: string;
}

/**
 * Lifecycle of a source as it moves through ingestion:
 *   pending  → just created, not yet embedded into the vector store
 *   ready    → embedded, available for retrieval
 *   failed   → embedding failed (e.g. embedding server unreachable);
 *              `error` holds the message, the source is still browsable
 */
export type SourceStatus = "pending" | "ready" | "failed";

export interface NotebookSource {
  id: string;
  notebookId: string;
  name: string;
  kind: SourceKind;
  /** Where it came from, for webpages and videos. */
  url?: string;
  /** Plain-text content extracted from the source (already chunkable). */
  content: string;
  /** Extracted images (PDFs only, currently). */
  images?: SourceImage[];
  /** Number of pages (PDFs only). */
  pageCount?: number;
  status: SourceStatus;
  /** Populated when `status === "failed"`. */
  error?: string;
  /** Live ingestion progress; only meaningful while status === "pending". */
  progress?: { current: number; total: number };
  createdAt: string;
}

/** What the source list needs: everything but the text, which can be
 *  megabytes and is fetched when a source is opened. */
export type SourceListItem = Omit<NotebookSource, "content" | "images"> & {
  imageCount: number;
  /** Whether "Try again" can do anything (a failed upload has no file). */
  canRetry: boolean;
};

/**
 * One retrieved chunk surfaced as a citation. The LLM is prompted to refer
 * to chunks by their `index` (e.g. `[2]`), and the UI rewrites those
 * markers into hoverable popovers that show `content` and link back to
 * the originating source via `sourceId` / `sourceName`.
 */
/** A highlighted span within a citation's chunk content. Multiple
 *  ranges per citation are common — different sentences from the same
 *  chunk can each be relevant to different parts of the answer. */
export interface CitationRange {
  /** UTF-16 character offset into `content` (inclusive). */
  start: number;
  /** UTF-16 character offset into `content` (exclusive). */
  end: number;
}

export interface Citation {
  index: number;
  sourceId: string;
  sourceName: string;
  content: string;
  /** Sentence-level spans within `content` that the assistant's answer
   *  echoed verbatim (4-gram overlap heuristic, computed server-side
   *  after the LLM stream completes). When absent or empty, the UI
   *  falls back to highlighting the whole chunk. */
  ranges?: CitationRange[];
}

export interface ChatMessage {
  id: string;
  notebookId: string;
  role: "user" | "assistant";
  content: string;
  /** Only populated for assistant messages that grounded their reply. */
  citations?: Citation[];
  createdAt: string;
  /** Only on assistant messages: the id of the user message this reply
   *  is answering. Multiple assistant messages with the same `replyToId`
   *  are alternative responses produced via the Retry button — the UI
   *  groups them and shows one at a time with a `< 1 / N >` pager.
   *  Optional for backwards-compatibility with messages stored before
   *  this field existed; those legacy assistants are paired
   *  positionally with the most recent user message before them. */
  replyToId?: string;
}

// ---------- What the API sends to the browser --------------------------------

/** Provider config without the key: keys never leave the server. */
export type PublicProviderConfig = Omit<ProviderConfig, "apiKey"> & {
  hasApiKey: boolean;
};
export type PublicLlmConfig = Omit<LlmProviderConfig, "apiKey"> & {
  hasApiKey: boolean;
};

export interface SettingsView {
  llm: PublicLlmConfig | null;
  embedding: PublicProviderConfig | null;
  locks: { llm: boolean; embedding: boolean };
  /** shared: these are the server's settings. own: this person's. */
  scope: "shared" | "own";
  canEditShared: boolean;
}

export interface SpeechView {
  /** null: the browser reads things out. */
  speech: (Omit<SpeechConfig, "apiKey"> & { hasApiKey: boolean }) | null;
  locked: boolean;
  scope: "shared" | "own";
  canEditShared: boolean;
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: "admin" | "member";
}

export interface Bootstrap {
  version: string;
  logLevel: string;
  /** Both models are set up. False while signed out. */
  configured: boolean;
  serverMode: boolean;
  accounts: boolean;
  signup: "approval" | "invite" | "open";
  /** Accounts are on but nobody has one yet: the next one is the admin. */
  needsSetup: boolean;
  emailEnabled: boolean;
  /** There is a speech server, so audio and video get recorded. */
  speech: boolean;
  user: SessionUser | null;
  /** People waiting for an admin; 0 for everyone else. */
  pendingPeople: number;
}

export interface NotebookBundle {
  notebook: Notebook;
  sources: SourceListItem[];
  messages: ChatMessage[];
  studioItems: StudioItem[];
  note: string;
}

export interface ServerView {
  serverMode: boolean;
  port: number;
  accounts: boolean;
  signup: "approval" | "invite" | "open";
  publicUrl: string | null;
  locks: Record<
    "serverMode" | "port" | "accounts" | "signup" | "publicUrl",
    boolean
  >;
  /** Addresses other devices can use, when server mode is on. */
  urls: string[];
  hasAccounts: boolean;
  windowMode: boolean;
}

export type ChatEvent =
  | { type: "start"; userMessage: ChatMessage }
  | { type: "citations"; citations: Citation[] }
  | { type: "token"; text: string }
  | {
      type: "highlights";
      ranges: Array<{ index: number; ranges: CitationRange[] }>;
    }
  | { type: "done"; message: ChatMessage }
  | { type: "error"; error: string };
