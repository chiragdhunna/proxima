import { createRealtimeServer } from './server.js';

const port = Number(process.env.PORT ?? 3001);
const realtimeServer = createRealtimeServer();

realtimeServer.httpServer.listen(port, () => {
  console.log(`Proxima realtime server listening on port ${port}`);
});