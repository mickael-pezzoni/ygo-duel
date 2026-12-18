# syntax=docker/dockerfile:1
# Image de production de ygo-duel : le jeu compilé + un petit serveur Node (seule dépendance : Better Auth, les comptes).
#
#   docker build -t ygo-duel .
#   docker run -p 8080:8080 -v ygo-cache:/app/cache ygo-duel
#
# /app/cache (volume conseillé) : images des cartes téléchargées, banlists des formats, base des comptes
# (ygo.sqlite) et sons (déposez vos .mp3 dans /app/cache/sounds, ils ne sont jamais inclus dans l'image).
# Comptes : ADMIN_EMAILS, RESEND_API_KEY, MAIL_FROM, APP_URL (voir .env.example).

# --- Données du moteur : scripts Lua des cartes, base des cartes, textes français ---
FROM alpine:3.22 AS data
RUN apk add --no-cache bash git curl
WORKDIR /src
COPY scripts/fetch-data.sh scripts/
RUN ./scripts/fetch-data.sh && rm -rf data/CardScripts/.git

# --- Compilation du jeu ---
FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY scripts ./scripts
RUN npm ci --no-audit --no-fund
COPY . .
COPY --from=data /src/data ./data
RUN npm run build

# --- Image finale ---
FROM node:24-alpine
ENV NODE_ENV=production PORT=8080 \
    DIST_DIR=/app/dist SCRIPTS_DIR=/app/cardscripts CACHE_DIR=/app/cache
WORKDIR /app
# Dépendances du serveur (Better Auth) : celles de production, sans les scripts d'installation (moteur du navigateur).
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY --from=build /src/dist ./dist
COPY --from=data /src/data/CardScripts/official ./cardscripts/official
COPY --from=data /src/data/CardScripts/pre-release ./cardscripts/pre-release
COPY server ./server
RUN mkdir -p /app/cache/pics /app/cache/formats /app/cache/sounds && chown -R node:node /app/cache
USER node
VOLUME /app/cache
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD wget -qO- http://127.0.0.1:${PORT}/healthz || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server/main.ts"]
