const http = require('http');
const { createApp } = require('./app');
const { initSockets } = require('./sockets');
const { ensureStorageDir } = require('./services/videoService');
const { startRoomCleanup } = require('./services/cleanupService');
const { flushRooms } = require('./services/roomService');
const { startPruning } = require('./middleware/rateLimit');
const { describeLiveKitConfig } = require('./services/livekitService');
const { PORT, HOST } = require('./config');

ensureStorageDir();

const app = createApp();
const server = http.createServer(app);
initSockets(server);
startRoomCleanup();
startPruning();

server.listen(PORT, HOST, () => {
  console.log(`Rave backend listening on http://${HOST}:${PORT}`);
  console.log(`Health: http://localhost:${PORT}/health`);
  console.log(describeLiveKitConfig());
});

// Railway (and Docker) send SIGTERM before stopping the container on deploy.
// Save any batched room changes before exiting.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    console.log(`${signal} received: saving rooms and shutting down`);
    flushRooms();
    process.exit(0);
  });
}
