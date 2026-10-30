# Luna (assistente IA do CFN) — backend Node
# Imagem de produção: sem dependências externas (só Node 18+/standards).
FROM node:20-alpine

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080

WORKDIR /app

# Backend + índice RAG do catálogo da intranet + frontend standalone
COPY package.json ./
COPY server.js ./
COPY api/indice-ia.json ./api/indice-ia.json
COPY public/ ./public/

# Usuário sem privilégios
RUN addgroup -S luna && adduser -S luna -G luna && chown -R luna:luna /app
USER luna

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/mascot-chat.js" >/dev/null 2>&1 || exit 1

CMD ["node", "server.js"]
