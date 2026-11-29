# Geometric Defense: build the three versions of the game and the launcher page,
# then run the small Node server that serves them and answers the API.
FROM node:22-alpine AS build
RUN apk add --no-cache bash
WORKDIR /app
# Dependencies first, one install per version, so that they stay cached.
COPY original/package.json original/package-lock.json original/
COPY v2/package.json v2/package-lock.json v2/
COPY city-of-light/package.json city-of-light/package-lock.json city-of-light/
RUN for v in original v2 city-of-light; do (cd $v && npm ci) || exit 1; done
COPY . .
RUN scripts/build.sh --test

FROM node:22-alpine
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY server ./server
ENV NODE_ENV=production PORT=8080 STATIC_DIR=/app/dist DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8080
CMD ["node", "server/index.mjs"]
