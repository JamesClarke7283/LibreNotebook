import { Header } from "../components/Header.tsx";
import { pageTitle } from "../lib/title.ts";

export default function NotFound(props: { message?: string }) {
  pageTitle(() => "Not found");
  return (
    <div class="flex min-h-dvh flex-col">
      <Header />
      <main class="mx-auto flex max-w-md flex-1 flex-col items-start justify-center gap-4 px-6 pb-24">
        <h1 class="text-3xl">There's nothing here</h1>
        <p>
          {props.message ??
            "The address might have a typo, or the page was removed."}
        </p>
        <a href="/notebooks" class="btn btn-pen">
          Go to your notebooks
        </a>
      </main>
    </div>
  );
}
