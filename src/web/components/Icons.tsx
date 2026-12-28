// Line icons on a 24-unit grid. Decorative: every button that uses one also
// has a text label or an aria-label.

import type { JSX } from "@solidjs/web";

function icon(draw: () => JSX.Element) {
  return (props: { class?: string }) => (
    <svg
      viewBox="0 0 24 24"
      width="1.25em"
      height="1.25em"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      class={["shrink-0", props.class]}
    >
      {draw()}
    </svg>
  );
}

export const PlusIcon = icon(() => <path d="M12 5v14M5 12h14" />);
export const CloseIcon = icon(() => <path d="M6 6l12 12M18 6L6 18" />);
export const CheckIcon = icon(() => <path d="M5 12.5l4.5 4.5L19 7.5" />);
export const BackIcon = icon(() => <path d="M15 5l-7 7 7 7" />);
export const NextIcon = icon(() => <path d="M9 5l7 7-7 7" />);
export const DownIcon = icon(() => <path d="M6 9l6 6 6-6" />);
export const SendIcon = icon(() => <path d="M12 19V5M6 11l6-6 6 6" />);
export const SearchIcon = icon(() => (
  <>
    <circle cx="10.5" cy="10.5" r="6" />
    <path d="M15 15l5 5" />
  </>
));
export const MoreIcon = icon(() => (
  <path stroke-width="3" d="M12 5.5v0M12 12v0M12 18.5v0" />
));
export const PencilIcon = icon(() => (
  <path d="M4 20l1-4.5L16.5 4a1.8 1.8 0 0 1 2.6 0l.9.9a1.8 1.8 0 0 1 0 2.6L8.5 19z" />
));
export const TrashIcon = icon(() => (
  <path d="M5 7h14M10 4h4M7 7l.8 12.2a1 1 0 0 0 1 .8h6.4a1 1 0 0 0 1-.8L17 7M10.5 11v5M13.5 11v5" />
));
export const RetryIcon = icon(() => (
  <path d="M19.5 12a7.5 7.5 0 1 1-2.4-5.5M19.5 3.5v4h-4" />
));
export const NoteIcon = icon(() => (
  <path d="M5 4h14v10l-6 6H5zM13 20v-6h6M8.5 8.5h7M8.5 12h3" />
));
export const TextIcon = icon(() => (
  <path d="M6 3.5h8l4.5 4.5v12.5H6zM14 3.5V8h4.5M9 12h6.5M9 15.5h6.5" />
));
export const PdfIcon = icon(() => (
  <path d="M6 3.5h8l4.5 4.5v12.5H6zM14 3.5V8h4.5M12 11v5.5M9.5 14.2l2.5 2.5 2.5-2.5" />
));
export const GlobeIcon = icon(() => (
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17" />
  </>
));
export const VideoIcon = icon(() => (
  <>
    <rect x="3" y="5.5" width="18" height="13" rx="3" />
    <path d="M10.3 9.3v5.4l4.6-2.7z" />
  </>
));
export const DiagramIcon = icon(() => (
  <>
    <rect x="3.5" y="4" width="7" height="5" rx="1" />
    <rect x="13.5" y="15" width="7" height="5" rx="1" />
    <path d="M7 9v5.5a3 3 0 0 0 3 3h3.5" />
  </>
));
export const DownloadIcon = icon(() => (
  <path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14" />
));
export const SettingsIcon = icon(() => (
  <>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  </>
));
export const PersonIcon = icon(() => (
  <>
    <circle cx="12" cy="8" r="3.7" />
    <path d="M4.8 20c.6-4 3.4-6 7.2-6s6.6 2 7.2 6" />
  </>
));
export const PanelIcon = icon(() => (
  <>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <path d="M9.5 4.5v15" />
  </>
));
export const CopyIcon = icon(() => (
  <>
    <rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2" />
    <path d="M15.5 8.5v-3a1.5 1.5 0 0 0-1.5-1.5H5.5A1.5 1.5 0 0 0 4 5.5V14a1.5 1.5 0 0 0 1.5 1.5h3" />
  </>
));
export const SunIcon = icon(() => (
  <path d="M12 8a4 4 0 100 8 4 4 0 000-8zM12 2.5v2M12 19.5v2M4.5 4.5L6 6M18 18l1.5 1.5M2.5 12h2M19.5 12h2M4.5 19.5L6 18M18 6l1.5-1.5" />
));
export const MoonIcon = icon(() => (
  <path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z" />
));
export const ExternalIcon = icon(() => (
  <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" />
));
export const ChatIcon = icon(() => <path d="M4 5h16v11H11l-5 4v-4H4z" />);

export const AudioIcon = icon(() => (
  <path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2M4.5 14h2.7v5.5H6a1.5 1.5 0 0 1-1.5-1.5zM19.5 14h-2.7v5.5H18a1.5 1.5 0 0 0 1.5-1.5z" />
));
export const SlidesIcon = icon(() => (
  <path d="M3 4.5h18M4.5 4.5V15h15V4.5M12 15v2.5M12 17l-3.5 3.5M12 17l3.5 3.5M8 11.5V10M12 11.5V8M16 11.5V9" />
));
export const MindMapIcon = icon(() => (
  <>
    <circle cx="6" cy="12" r="2.5" />
    <circle cx="18" cy="5.5" r="2" />
    <circle cx="18" cy="12" r="2" />
    <circle cx="18" cy="18.5" r="2" />
    <path d="M8.5 12H16M8 10.5c2-3.5 4-5 8-5M8 13.5c2 3.5 4 5 8 5" />
  </>
));
export const ReportIcon = icon(() => (
  <path d="M5.5 3.5h13v17h-13zM9 8h6M9 11.5h6M9 15h3.5" />
));
export const CardsIcon = icon(() => (
  <>
    <rect x="3.5" y="8.5" width="13" height="10" rx="1.5" />
    <path d="M7.5 5.5h11a2 2 0 0 1 2 2v7.5M7 12.5h6" />
  </>
));
export const QuizIcon = icon(() => (
  <path d="M4 6.5L5.5 8 8.5 5M4 14.5L5.5 16l3-3M12 7h8M12 15h8" />
));
export const TableIcon = icon(() => (
  <path d="M4 5h16v14H4zM4 9.8h16M4 14.4h16M10 9.8V19" />
));
export const StudioIcon = icon(() => (
  <>
    <rect x="3.5" y="3.5" width="7" height="7" rx="1" />
    <circle cx="17" cy="7" r="3.6" />
    <path d="M7 13.5l3.7 6.7H3.3zM14 14h6.5v6.5H14z" />
  </>
));
export const PlayIcon = icon(() => (
  <path fill="currentColor" d="M8 5.5v13l10.5-6.5z" />
));
export const PauseIcon = icon(() => (
  <path stroke-width="3.4" d="M8.5 6v12M15.5 6v12" />
));
export const FullscreenIcon = icon(() => (
  <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
));
export const PrintIcon = icon(() => (
  <path d="M7 9V4h10v5M7 17H4.5V9h15v8H17M7 14h10v6H7z" />
));
