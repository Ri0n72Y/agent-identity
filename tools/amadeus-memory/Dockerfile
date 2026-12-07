FROM node:26-bookworm-slim
WORKDIR /app
RUN npm install --global pnpm@10.30.0
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod
COPY src ./src
COPY prompts ./prompts
USER node
CMD ["node", "src/start.ts"]
