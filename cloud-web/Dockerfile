FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    ELECTRON_SKIP_BINARY_DOWNLOAD=1 \
    PUPPETEER_SKIP_DOWNLOAD=1 \
    DSH_HOME=/data/.dsh \
    NODE_OPTIONS=--max-old-space-size=1024

RUN npm install -g @deepseek-ai/dsh@0.2.2-rc.1 --no-audit --no-fund \
 && mkdir -p /data/.dsh/profiles /tmp

COPY dsh-profile/ /data/.dsh/profiles/web/

WORKDIR /data/.dsh/profiles/web
VOLUME ["/data/.dsh"]
EXPOSE 3093

CMD ["sh", "-c", "dsh --profile web --host 0.0.0.0 --port \"${DSH_PORT:-3093}\" --no-open"]
