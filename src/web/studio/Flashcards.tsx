import { createSignal, Show, untrack } from "solid-js";
import { CheckIcon, RetryIcon } from "../components/Icons.tsx";
import { plural } from "../lib/format.ts";

interface Card {
  front: string;
  back: string;
}

/** Index cards. The ones you didn't know go to the back of the pile, until
 *  the pile is empty. */
export function Flashcards(props: { cards: Card[] }) {
  const cards = untrack(() => props.cards);
  const everything = untrack(() => cards.map((_, i) => i));
  const [round, setRound] = createSignal(everything);
  const [pile, setPile] = createSignal(everything);
  const [missed, setMissed] = createSignal<number[]>([]);
  const [turned, setTurned] = createSignal(false);
  const card = () => cards[pile()[0]];

  function start(which: number[]) {
    setRound(which);
    setPile(which);
    setMissed([]);
    setTurned(false);
  }

  function answer(knew: boolean) {
    const [now, ...rest] = pile();
    setTurned(false);
    if (knew) return setPile(rest);
    setPile([...rest, now]);
    setMissed((m) => (m.includes(now) ? m : [...m, now]));
  }

  return (
    <Show
      when={pile().length}
      fallback={
        <div class="py-8 text-center" role="status">
          <p class="font-title text-2xl font-semibold">That was the pile.</p>
          <p class="mt-2 mb-6 text-ink-2">
            You knew {round().length - missed().length} of {round().length}{" "}
            straight away.
          </p>
          <div class="flex flex-wrap justify-center gap-2">
            <Show when={missed().length}>
              <button
                type="button"
                class="btn btn-pen"
                onClick={() => start(missed())}
              >
                Repeat the {plural(missed().length, "card")} you missed
              </button>
            </Show>
            <button type="button" class="btn" onClick={() => start(everything)}>
              Start over
            </button>
          </div>
        </div>
      }
    >
      <p class="mb-3 text-center text-ink-2" role="status">
        {plural(pile().length, "card")} left
      </p>
      <button
        type="button"
        class="index-card"
        aria-label={turned() ? undefined : `${card()?.front} Turn the card`}
        onClick={() => setTurned((t) => !t)}
      >
        <span
          class={["wrap-anywhere", { "font-title font-semibold": !turned() }]}
          aria-live="polite"
        >
          {turned() ? card()?.back : card()?.front}
        </span>
      </button>
      <div class="mt-4 flex min-h-11 flex-wrap justify-center gap-2">
        <Show
          when={turned()}
          fallback={
            <button
              type="button"
              class="btn btn-pen"
              onClick={() => setTurned(true)}
            >
              Turn the card
            </button>
          }
        >
          <button type="button" class="btn" onClick={() => answer(false)}>
            <RetryIcon />
            Not yet
          </button>
          <button type="button" class="btn" onClick={() => answer(true)}>
            <CheckIcon />
            Knew it
          </button>
        </Show>
      </div>
    </Show>
  );
}
