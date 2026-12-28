import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";

/** Emit sw.js with the list of files the app needs to open offline. */
function serviceWorker(): Plugin {
  return {
    name: "service-worker",
    apply: "build",
    generateBundle(_options, bundle) {
      const files = ["/theme.js", "/icons/icon.svg"];
      const queue = Object.values(bundle)
        .filter((f) => f.type === "chunk" && f.isEntry)
        .map((f) => f.fileName);
      for (const f of Object.values(bundle)) {
        // The app's own pages, but not Mermaid's many diagram types: those
        // are cached the first time one is drawn.
        const ownPage =
          f.type === "chunk" && f.facadeModuleId?.includes("/src/web/");
        const asset = f.type === "asset" && /\.(css|woff2)$/.test(f.fileName);
        if (ownPage || asset) queue.push(f.fileName);
      }
      const seen = new Set<string>();
      for (let name = queue.pop(); name; name = queue.pop()) {
        if (seen.has(name)) continue;
        seen.add(name);
        const f = bundle[name];
        if (f?.type === "chunk") queue.push(...f.imports);
      }
      files.push(...[...seen].sort().map((f) => `/${f}`));
      const version = createHash("sha256")
        .update(files.join("\n"))
        .digest("hex")
        .slice(0, 12);
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: readFileSync("src/web/sw.js", "utf8")
          .replace("__VERSION__", version)
          .replace('["__FILES__"]', JSON.stringify(files)),
      });
    },
  };
}

export default defineConfig({
  plugins: [solid(), tailwindcss(), serviceWorker()],
  build: {
    outDir: "build/client",
    emptyOutDir: true,
    // Mermaid is one big lazy chunk.
    chunkSizeWarningLimit: 4000,
  },
  server: {
    // The desktop window opens this port, so it can't drift.
    port: Number(process.env.WEB_PORT ?? 5173),
    strictPort: true,
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${process.env.API_PORT ?? 5174}`,
        // The server checks that requests come from its own pages.
        changeOrigin: false,
      },
    },
  },
});
