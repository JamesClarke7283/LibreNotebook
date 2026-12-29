# LibreNotebook in server mode. See docker-compose.yml for how to run it.

FROM oven/bun:1.5 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
# TARGETARCH is what the image is for: amd64 or arm64.
ARG TARGETARCH
# yt-dlp fetches the transcripts of videos. Debian's is too old for YouTube,
# which keeps changing; rebuild with --no-cache to get a newer one.
RUN bun -e 'const r = await fetch("https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux" + (process.env.TARGETARCH === "arm64" ? "_aarch64" : "")); if (!r.ok) throw new Error(r.statusText); await Bun.write("/yt-dlp", r)' \
 && chmod 755 /yt-dlp
COPY . .
RUN bun run build \
 && bun scripts/compile.ts /librenotebook linux \
      "$([ "$TARGETARCH" = arm64 ] && echo aarch64 || echo x86_64)"

FROM debian:trixie-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates ffmpeg tini \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --uid 1000 --create-home librenotebook \
 && install -d -o librenotebook /data
COPY --from=build /yt-dlp /librenotebook /usr/local/bin/

# Notebooks, accounts and settings: everything worth keeping.
VOLUME /data
ENV LIBRENOTEBOOK_DATA_DIR=/data \
    HOST=0.0.0.0 \
    PORT=5173 \
    LOG_FILE=0
USER librenotebook
WORKDIR /data
EXPOSE 5173
# The image has no curl; the program can ask itself.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["librenotebook", "healthcheck"]
ENTRYPOINT ["tini", "--", "librenotebook"]
CMD ["server"]
