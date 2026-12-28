/** An exercise book with one line of its label highlighted. Same drawing as
 *  public/icons/icon.svg. */
export function Logo(props: { class?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" class={props.class}>
      <rect x="9" y="4" width="46" height="56" rx="5" fill="#b8323f" />
      <path d="M9 9a5 5 0 0 1 5-5h5v56h-5a5 5 0 0 1-5-5z" fill="#8c2230" />
      <rect x="25" y="14" width="24" height="24" rx="2" fill="#fbfcfd" />
      <path d="M28.5 25.5h13.5" stroke="#ffe45c" stroke-width="6" />
      <path
        d="M29 21h16M29 26h12M29 31h16"
        stroke="#1d2433"
        stroke-width="2.2"
        stroke-linecap="round"
      />
    </svg>
  );
}
