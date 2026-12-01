FROM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530

WORKDIR /app
COPY agent/*.mjs ./
USER node
EXPOSE 8090
CMD ["node", "main.mjs"]
