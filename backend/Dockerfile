FROM node:20-alpine

WORKDIR /app

# Build context is repo root (see railway.toml)
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev

COPY backend/src ./src
RUN mkdir -p storage/videos

ENV HOST=0.0.0.0
ENV NODE_ENV=production
# Railway puts one proxy in front of the app; trust it so rate limits use the real client IP.
ENV TRUST_PROXY=1
ENV VIDEO_STORAGE_DIR=/app/storage/videos
# Keep room state on the same volume as the videos (mounted at /app/storage/videos).
ENV ROOMS_FILE=/app/storage/videos/rooms.json

EXPOSE 3000

# Run node directly (not via npm) so it receives SIGTERM and saves rooms on shutdown.
CMD ["node", "src/index.js"]
