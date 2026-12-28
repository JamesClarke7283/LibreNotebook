import { Footer, Header } from "../components/Header.tsx";
import { reloadSession } from "../lib/session.ts";
import { pageTitle } from "../lib/title.ts";
import { ModelSettings } from "../settings/Models.tsx";

export default function Onboarding() {
  pageTitle(() => "Set up your models");
  return (
    <div class="flex min-h-dvh flex-col">
      <Header />
      <main class="mx-auto w-full max-w-3xl px-4 pt-6 pb-12 sm:px-8 sm:pt-10">
        <h1 class="text-3xl sm:text-4xl">Which models should answer?</h1>
        <p class="mt-3 mb-8 max-w-prose">
          LibreNotebook works with a model on your own computer, through Ollama,
          or with any service that speaks OpenAI's language. Your documents only
          go to the server you enter here.
        </p>
        <ModelSettings
          onboarding
          onSaved={async () => {
            await reloadSession();
          }}
        />
      </main>
      <Footer />
    </div>
  );
}
