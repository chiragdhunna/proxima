import { createReadStream, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRealtimeServer } from '../dist/server.js';

const root = fileURLToPath(new URL('../spike/', import.meta.url));
const httpServer = createServer((request, response) => {
  const requestedPath = request.url === '/' ? '/alice.html' : request.url;
  const filePath = normalize(join(root, requestedPath));
  if (!filePath.startsWith(root)) {
    response.writeHead(404).end();
    return;
  }
  if (!existsSync(filePath)) {
    response.writeHead(404).end();
    return;
  }
  const contentType = extname(filePath) === '.js' ? 'text/javascript' : 'text/html';
  response.writeHead(200, { 'content-type': contentType });
  createReadStream(filePath).pipe(response);
});
const realtimeServer = createRealtimeServer(httpServer);
const port = Number(process.env.PORT ?? 3001);
httpServer.listen(port, () => console.log(`Audio spike available at http://localhost:${port}/alice.html and /bob.html`));