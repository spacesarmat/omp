FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202

WORKDIR /app
COPY agent/*.mjs ./
USER node
EXPOSE 8090
CMD ["node", "main.mjs"]
