FROM node:26-bookworm-slim AS build
WORKDIR /app
RUN npm install --global pnpm@12.26.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY src ./src
COPY tsconfig.json tsconfig.node.json vite.config.ts tsdown.config.ts tsdown.host.config.ts ./
COPY ops/build-admin.sh ./ops/build-admin.sh
RUN pnpm build:admin && pnpm build:host

FROM node:26-bookworm-slim
WORKDIR /app
RUN npm install --global pnpm@12.26.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod
COPY src ./src
COPY prompts ./prompts
COPY --from=build /app/dist/admin ./dist/admin
COPY --from=build /app/dist/host ./dist/host
COPY --from=build /app/dist/node/src ./dist/node/src
USER node
CMD ["node", "dist/node/src/start.js"]
