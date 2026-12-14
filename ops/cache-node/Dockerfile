FROM node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f

WORKDIR /app
COPY agent/*.mjs ./
USER node
EXPOSE 8090
CMD ["node", "main.mjs"]
