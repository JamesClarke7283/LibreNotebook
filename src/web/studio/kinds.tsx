// What the Studio can make, in the order it's offered.

import type { JSX } from "@solidjs/web";
import type { StudioItemKind } from "../../lib/types.ts";
import {
  AudioIcon,
  CardsIcon,
  DiagramIcon,
  MindMapIcon,
  QuizIcon,
  ReportIcon,
  SlidesIcon,
  TableIcon,
  VideoIcon,
} from "../components/Icons.tsx";

interface Kind {
  id: StudioItemKind;
  /** On the tile. */
  label: string;
  /** In a sentence, after "Make". */
  a: string;
  about: string;
  icon: (props: { class?: string }) => JSX.Element;
  /** What "short" and "long" mean for it. */
  lengths: [string, string, string];
}

const LENGTHS: Kind["lengths"] = ["Short", "Standard", "Long"];
const AMOUNTS: Kind["lengths"] = ["Fewer", "Standard", "More"];

export const KINDS: Kind[] = [
  {
    id: "audio",
    label: "Audio",
    a: "an audio conversation",
    about: "Two people talk your sources through.",
    icon: AudioIcon,
    // MINUTES in lib/conversation.ts.
    lengths: ["Short, 5 minutes", "Medium, 25 minutes", "Long, 1 hour"],
  },
  {
    id: "video",
    label: "Video",
    a: "a video",
    about: "Slides with a voice explaining them.",
    icon: VideoIcon,
    lengths: LENGTHS,
  },
  {
    id: "slides",
    label: "Slides",
    a: "a slide deck",
    about: "To present yourself, with speaker notes.",
    icon: SlidesIcon,
    lengths: AMOUNTS,
  },
  {
    id: "mindmap",
    label: "Mind map",
    a: "a mind map",
    about: "How the ideas in your sources hang together.",
    icon: MindMapIcon,
    lengths: AMOUNTS,
  },
  {
    id: "report",
    label: "Report",
    a: "a report",
    about: "A text based on all your sources.",
    icon: ReportIcon,
    lengths: LENGTHS,
  },
  {
    id: "flashcards",
    label: "Flashcards",
    a: "flashcards",
    about: "To learn what's in your sources by heart.",
    icon: CardsIcon,
    lengths: AMOUNTS,
  },
  {
    id: "quiz",
    label: "Quiz",
    a: "a quiz",
    about: "Multiple choice questions, with explanations.",
    icon: QuizIcon,
    lengths: AMOUNTS,
  },
  {
    id: "infographic",
    label: "Infographic",
    a: "an infographic",
    about: "",
    icon: DiagramIcon,
    lengths: LENGTHS,
  },
  {
    id: "table",
    label: "Table",
    a: "a table",
    about: "Facts from your sources, side by side.",
    icon: TableIcon,
    lengths: AMOUNTS,
  },
];

export const kindOf = (id: StudioItemKind): Kind =>
  KINDS.find((k) => k.id === id) ?? KINDS[0];
