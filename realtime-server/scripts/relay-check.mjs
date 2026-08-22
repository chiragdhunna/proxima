import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { io as connect } from 'socket.io-client';
import { createRealtimeServer } from '../dist/server.js';

const httpServer = createServer();
const realtimeServer = createRealtimeServer(httpServer);
await new Promise((resolve) => httpServer.listen(0, resolve));
const address = httpServer.address();
const url = `http://localhost:${address.port}`;
const firstClient = connect(url);
const secondClient = connect(url);

try {
  await Promise.all([
    new Promise((resolve) => firstClient.on('connect', resolve)),
    new Promise((resolve) => secondClient.on('connect', resolve)),
  ]);

  const receivedPosition = new Promise((resolve) => {
    secondClient.on('position-broadcast', (position) => {
      if (position.x === 42 && position.y === 84) resolve(position);
    });
  });
  firstClient.emit('join-room', { roomId: 'relay-check' });
  secondClient.emit('join-room', { roomId: 'relay-check' });
  await new Promise((resolve) => setTimeout(resolve, 50));
  firstClient.emit('move', {
    roomId: 'relay-check',
    x: 42,
    y: 84,
    direction: 'right',
  });

  const position = await Promise.race([
    receivedPosition,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Position relay timed out')), 1000)),
  ]);
  assert.equal(position.userId, firstClient.id);
  assert.deepEqual(
    { x: position.x, y: position.y, direction: position.direction },
    { x: 42, y: 84, direction: 'right' },
  );
  console.log('Position relay check passed');
} finally {
  firstClient.close();
  secondClient.close();
  realtimeServer.stop();
  await new Promise((resolve, reject) => realtimeServer.io.close((error) => error ? reject(error) : resolve()));
  httpServer.close();
}