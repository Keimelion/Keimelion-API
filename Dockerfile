# syntax=docker/dockerfile:1

# deps: full install (tsc, tsx and drizzle-kit are devDependencies)
FROM node:26-alpine AS deps
WORKDIR /app
ENV HUSKY=0
COPY package.json package-lock.json ./
# npm workspace of the API: `npm ci` compiles it (prepare script)
COPY packages/sdk ./packages/sdk
RUN npm ci

# build: TypeScript -> dist/
FROM deps AS build
COPY tsconfig.json ./
COPY src ./src
RUN npx tsc

# runner
FROM node:26-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
# Full node_modules: `db:migrate` runs through tsx + drizzle-kit
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
# node_modules/@keimelion/sdk is a symlink to packages/sdk
COPY --from=deps --chown=node:node /app/packages/sdk/package.json ./packages/sdk/
COPY --from=deps --chown=node:node /app/packages/sdk/dist ./packages/sdk/dist
COPY --chown=node:node package.json drizzle.config.ts ./
COPY --chown=node:node src/db/migrations ./src/db/migrations
# Email images, served by the API at /assets/mail/*
COPY --chown=node:node assets/mail ./assets/mail
COPY --from=build --chown=node:node /app/dist ./dist
RUN mkdir -p /app/uploads && chown node:node /app/uploads
USER node
EXPOSE 3000
CMD ["sh", "-c", "npm run db:migrate && exec node dist/index.js"]
