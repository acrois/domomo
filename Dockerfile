# syntax=docker/dockerfile:1
FROM debian:bookworm-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates unzip curl \
    && rm -rf /var/lib/apt/lists/*
ARG DENO_VERSION=2.9.5
RUN curl -fsSL "https://github.com/denoland/deno/releases/download/v${DENO_VERSION}/deno-x86_64-unknown-linux-gnu.zip" -o /tmp/deno.zip \
    && unzip -oq /tmp/deno.zip -d /usr/local/bin \
    && chmod +x /usr/local/bin/deno \
    && rm /tmp/deno.zip
WORKDIR /app
COPY deno.json .
COPY src ./src
COPY static ./static
COPY config ./config
# cache deps at build time
RUN deno cache src/main.ts
RUN useradd --create-home --uid 1000 deno \
    && mkdir -p /data && chown -R deno:deno /app /data
USER deno
ENV DOMOMO_DATA=/data
ENV PORT=3000
ENV HOST=0.0.0.0
EXPOSE 3000
CMD ["deno", "run", "--allow-net", "--allow-read", "--allow-write=/data,/var/run/secrets", "--allow-env", "src/main.ts"]
