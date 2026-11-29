#!/usr/bin/env node
// Entry point: node server/index.mjs
import http from 'node:http';
import { createApp } from './app.mjs';
import { loadConfig } from './config.mjs';

const config = loadConfig(process.env);
const app = createApp({ config });

const server = http.createServer(app);
server.headersTimeout = 15_000;
server.requestTimeout = 30_000;
server.keepAliveTimeout = 65_000;
server.on('clientError', (_err, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
  else socket.destroy();
});

server.listen(config.port, () => {
  // The API key itself is never logged, only whether one is configured.
  console.log(
    `geometric-defense server listening on :${config.port} — static: ${config.staticDir}, data: ${config.dataDir}, ` +
      `llm: ${config.openaiApiKey ? `${config.openaiModel}, budget $${config.llmDailyBudgetUsd}/day` : 'disabled (canned lines)'}`,
  );
});

let stopping = false;
function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal} received, shutting down`);
  const force = setTimeout(() => process.exit(1), 10_000);
  force.unref();
  server.close(async () => {
    await app.close().catch(() => {});
    process.exit(0);
  });
  server.closeIdleConnections();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
