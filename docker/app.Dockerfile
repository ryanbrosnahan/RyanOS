ARG NODE_VERSION=24.24.0-bookworm-slim
FROM node:${NODE_VERSION} AS base

ARG PNPM_VERSION=10.11.0
ARG GOGCLI_VERSION=v0.15.0

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH

RUN apt-get update \
  && apt-get install -y --no-install-recommends bash ca-certificates curl openssl ffmpeg \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g pnpm@${PNPM_VERSION} \
  && pnpm --version

RUN set -eux; \
  GOGCLI_VERSION_NO_V="${GOGCLI_VERSION#v}"; \
  curl -fsSL "https://github.com/openclaw/gogcli/releases/download/${GOGCLI_VERSION}/gogcli_${GOGCLI_VERSION_NO_V}_linux_amd64.tar.gz" -o /tmp/gogcli.tar.gz; \
  mkdir -p /tmp/gogcli; \
  tar -xzf /tmp/gogcli.tar.gz -C /tmp/gogcli; \
  install -m 0755 "$(find /tmp/gogcli -type f -name gog | head -n 1)" /usr/local/bin/gog; \
  gog --version; \
  rm -rf /tmp/gogcli /tmp/gogcli.tar.gz

WORKDIR /app

# Speech to text that runs on this server. Recordings are never sent anywhere else.
FROM base AS speech

ARG WHISPER_VERSION=1.7.5
ARG WHISPER_SHA256=2fda42b57b7b8427d724551bd041616d85401fb9382e42b0349132a28920a34f
ARG WHISPER_MODEL=base.en
# Published in models/README.md of the release above.
ARG WHISPER_MODEL_SHA1=137c40403d78fd54d454da0f9bd998f78703390c

RUN set -eux; \
  apt-get update; \
  apt-get install -y --no-install-recommends cmake g++ git make; \
  curl -fsSL "https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/refs/tags/v${WHISPER_VERSION}" -o /tmp/whisper.tar.gz; \
  echo "${WHISPER_SHA256}  /tmp/whisper.tar.gz" | sha256sum -c -; \
  mkdir -p /tmp/whisper /opt/whisper; \
  tar -xzf /tmp/whisper.tar.gz --strip-components=1 -C /tmp/whisper; \
  cmake -S /tmp/whisper -B /tmp/whisper/build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DWHISPER_BUILD_TESTS=OFF; \
  cmake --build /tmp/whisper/build --target whisper-cli -j "$(nproc)"; \
  install -m 0755 /tmp/whisper/build/bin/whisper-cli /opt/whisper/whisper-cli; \
  curl -fsSL "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${WHISPER_MODEL}.bin" -o /opt/whisper/model.bin; \
  echo "${WHISPER_MODEL_SHA1}  /opt/whisper/model.bin" | sha1sum -c -

FROM base AS build

ARG NEXT_PUBLIC_API_URL=/api
ARG RYANOS_INTERNAL_API_URL=http://api:4000

ENV CI=true
ENV NEXT_TELEMETRY_DISABLED=1
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
ENV RYANOS_INTERNAL_API_URL=${RYANOS_INTERNAL_API_URL}

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps ./apps
COPY packages ./packages
COPY scripts ./scripts

RUN pnpm install --frozen-lockfile
RUN pnpm -r --filter './packages/*' build
RUN pnpm --filter @ryanos/api build
RUN pnpm --filter @ryanos/worker build
RUN pnpm --filter @ryanos/ai build
RUN pnpm --filter @ryanos/web build

FROM base AS runtime

ENV CI=true
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

COPY --from=build /app /app
COPY --from=speech /opt/whisper /opt/whisper

EXPOSE 3000 4000

CMD ["node", "apps/api/dist/index.js"]
