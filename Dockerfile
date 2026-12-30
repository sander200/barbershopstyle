FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG VITE_ADMIN_APP=false
ENV VITE_ADMIN_APP=$VITE_ADMIN_APP
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --from=builder /app/dist ./dist
COPY server.ts firebase-applet-config.json ./
COPY server ./server
EXPOSE 8080
CMD ["npx", "tsx", "server.ts"]
