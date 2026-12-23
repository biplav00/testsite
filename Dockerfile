# These stages only make platform-independent files, so they always run on the builder's own platform.
FROM --platform=$BUILDPLATFORM node:26.15.1-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.ts ./
COPY web web
RUN npm run build

FROM --platform=$BUILDPLATFORM node:26.15.1-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:26.15.1-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
COPY --from=deps /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY server server
COPY fakes fakes
USER node
EXPOSE 8080
CMD ["node", "--import", "./server/tracing.ts", "server/index.ts"]
