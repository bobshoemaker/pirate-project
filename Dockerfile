# The game server in a container: Node 22 (for its built-in SQLite), the game's files, and a volume for the database.
#   docker build -t pirate-project .
#   docker run -p 8080:8080 -v pirate-data:/data -e PRODUCTION=1 pirate-project
# See docs/DEPLOY.md for hosting it.
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data PORT=8080
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY index.html ./
COPY src ./src
COPY assets ./assets
COPY home ./home
COPY server ./server
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server/server.js"]
