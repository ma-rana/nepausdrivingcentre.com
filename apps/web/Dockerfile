FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mobile/package.json apps/mobile/
COPY packages/shared/package.json packages/shared/
RUN npm ci -w @lms/web -w @lms/shared --include-workspace-root --include=dev --no-audit --no-fund
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN cd apps/web && npx next build

FROM node:22-slim
WORKDIR /app
COPY --from=build --chown=node:node /app ./
WORKDIR /app/apps/web
ENV NODE_ENV=production
USER node
EXPOSE 3400
CMD ["node", "../../node_modules/next/dist/bin/next", "start", "-p", "3400"]
