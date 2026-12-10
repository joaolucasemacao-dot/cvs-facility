# CVS Facility — servidor + app (para Railway, Fly.io, VPS ou qualquer lugar com Docker)
# A imagem já traz os fusos horários; a variável TZ define o da empresa.
FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run voz:navegador && npm run build && npm prune --omit=dev
ENV NODE_ENV=production TZ=America/Sao_Paulo DATA_DIR=/data STATIC_DIR=dist PORT=8787
VOLUME ["/data"]
EXPOSE 8787
CMD ["node", "--experimental-strip-types", "--disable-warning=ExperimentalWarning", "server/index.ts"]
