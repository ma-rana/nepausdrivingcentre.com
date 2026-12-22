# The API and the worker: one image, two commands. Also runs the migrations (ops/README in the documents).
FROM node:22-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mobile/package.json apps/mobile/
COPY packages/shared/package.json packages/shared/
RUN npm ci -w @lms/api -w @lms/shared --include-workspace-root --include=dev --no-audit --no-fund && npm cache clean --force
COPY packages/shared packages/shared
COPY apps/api apps/api
WORKDIR /app/apps/api
RUN MIGRATE_DATABASE_URL=postgresql://build@localhost/build npx prisma generate
ENV NODE_ENV=production API_HOST=0.0.0.0 FILES_DIR=/files
# Private photos, on a volume shared by the API and the worker
RUN mkdir /files && chown node:node /files && chmod 700 /files
VOLUME /files
USER node
EXPOSE 4300
CMD ["node", "--import", "tsx", "src/main.ts"]
