import { createSignal, For, Show, untrack } from "solid-js";
import type { QuizQuestion } from "../../lib/types.ts";
import { CheckIcon, CloseIcon } from "../components/Icons.tsx";
import { plural } from "../lib/format.ts";

export function Quiz(props: { questions: QuizQuestion[] }) {
  const questions = untrack(() => props.questions);
  const [at, setAt] = createSignal(0);
  /** The option picked for each question so far. */
  const [picked, setPicked] = createSignal<number[]>([]);
  const question = () => questions[at()];
  const choice = () => picked()[at()];
  const answered = () => choice() !== undefined;
  const right = () =>
    picked().filter((p, i) => p === questions[i].answer).length;

  return (
    <Show
      when={question()}
      fallback={
        <div>
          <p class="font-title text-2xl font-semibold" role="status">
            {right()} of {plural(questions.length, "answer")} right
          </p>
          <ol class="mt-5 space-y-4">
            <For each={questions}>
              {(q, i) => {
                const ok = () => picked()[i()] === q.answer;
                return (
                  <li class="flex gap-3">
                    <Mark right={ok()} />
                    <div>
                      <p class="font-semibold">{q.question}</p>
                      <p>{q.options[q.answer]}</p>
                      <Show when={!ok()}>
                        <p class="text-ink-2">
                          You said: {q.options[picked()[i()]]}
                        </p>
                      </Show>
                    </div>
                  </li>
                );
              }}
            </For>
          </ol>
          <button
            type="button"
            class="btn btn-pen mt-6"
            onClick={() => {
              setPicked([]);
              setAt(0);
            }}
          >
            Take it again
          </button>
        </div>
      }
    >
      {(q) => (
        <>
          <p class="mb-2 text-ink-2">
            Question {at() + 1} of {questions.length}
          </p>
          <h3 class="mb-4 text-xl wrap-anywhere">{q().question}</h3>
          <ul class="space-y-2">
            <For each={q().options}>
              {(option, i) => {
                const isRight = () => i() === q().answer;
                const isPicked = () => choice() === i();
                return (
                  <li>
                    <button
                      type="button"
                      class={[
                        "flex w-full items-start gap-3 rounded-md border px-4 py-2.5 text-left wrap-anywhere",
                        answered() && isRight()
                          ? "border-ok font-semibold text-ok"
                          : isPicked()
                            ? "border-danger text-danger"
                            : answered()
                              ? "border-rule text-ink-2"
                              : "border-field hover:border-pen hover:bg-pen-soft",
                      ]}
                      disabled={answered()}
                      onClick={() => setPicked((p) => [...p, i()])}
                    >
                      <span class="flex-1">{option}</span>
                      <Show when={answered() && (isRight() || isPicked())}>
                        <Mark right={isRight()} />
                      </Show>
                    </button>
                  </li>
                );
              }}
            </For>
          </ul>
          <Show when={answered()}>
            <div class="mt-5 flex flex-wrap items-end gap-4">
              <p role="status" class="min-w-60 flex-1">
                <strong>
                  {choice() === q().answer ? "That's right." : "Not quite."}
                </strong>{" "}
                {q().explanation}
              </p>
              <button
                type="button"
                class="btn btn-pen"
                onClick={() => setAt(at() + 1)}
              >
                {at() + 1 < questions.length ? "Next question" : "See my score"}
              </button>
            </div>
          </Show>
        </>
      )}
    </Show>
  );
}

function Mark(props: { right: boolean }) {
  return (
    <Show
      when={props.right}
      fallback={
        <>
          <CloseIcon class="mt-0.5 text-danger" />
          <span class="sr-only">Wrong</span>
        </>
      }
    >
      <CheckIcon class="mt-0.5 text-ok" />
      <span class="sr-only">Right</span>
    </Show>
  );
}
