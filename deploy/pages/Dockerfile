# BrainWaves pages server: pages you share from BrainWaves. Build from the repository root:
#   docker build -f deploy/pages/Dockerfile -t brainwaves-pages .
FROM rust:1-bookworm AS build
WORKDIR /src
COPY . .
RUN cargo build --release -p bw-pages

FROM debian:bookworm-slim
RUN useradd --system --uid 10001 pages && mkdir /data && chown pages /data
COPY --from=build /src/target/release/bw-pages /usr/local/bin/bw-pages
USER pages
ENV BW_PAGES_DATA=/data BW_PAGES_PORT=8095
EXPOSE 8095
VOLUME /data
HEALTHCHECK --interval=30s --timeout=3s CMD bash -c 'exec 3<>/dev/tcp/127.0.0.1/8095 && printf "GET /health HTTP/1.0\r\n\r\n" >&3 && grep -q ok <&3'
CMD ["bw-pages"]
