FROM node:20-alpine

# Small init so signals (Ctrl-C / docker stop) are handled cleanly
RUN apk add --no-cache tini

WORKDIR /app

# Install production deps using the lockfile for reproducible builds
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

# App source
COPY . .

ENV NODE_ENV=production
EXPOSE 8754

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "server.js"]
