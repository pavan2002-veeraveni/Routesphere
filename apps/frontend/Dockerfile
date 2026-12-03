FROM node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared-types/package.json ./packages/shared-types/
COPY packages/api-contracts/package.json ./packages/api-contracts/
COPY packages/shared-config/package.json ./packages/shared-config/
COPY apps/backend/package.json ./apps/backend/
COPY apps/frontend/package.json ./apps/frontend/
RUN npm ci
COPY packages ./packages
COPY apps/frontend ./apps/frontend
RUN mkdir -p /app/apps/frontend/public && \
    npm --workspace=packages/shared-types run build && \
    npm --workspace=packages/api-contracts run build && \
    npm --workspace=packages/shared-config run build && \
    npm --workspace=apps/frontend run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/apps/frontend/.next ./apps/frontend/.next
COPY --from=builder /app/apps/frontend/public ./apps/frontend/public
COPY --from=builder /app/apps/frontend/package.json ./apps/frontend/package.json
EXPOSE 3000
CMD ["npm", "--workspace=apps/frontend", "run", "start"]
