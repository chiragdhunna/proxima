import cors from 'cors';
import express from 'express';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';

type StoredUser = { id: string; email: string; passwordHash: string; profile: Record<string, string> };
type Store = { users: StoredUser[]; rooms: Array<{ id: string; name: string; createdBy: string }> };
const databasePath = process.env.PROXIMA_DATA_FILE ?? './data/proxima.json';
const initialStore: Store = { users: [], rooms: [{ id: 'studio-07', name: 'Studio 07', createdBy: 'system' }] };
const store: Store = existsSync(databasePath) ? JSON.parse(readFileSync(databasePath, 'utf8')) : initialStore;
const sessions = new Map<string, string>();
const app = express();
app.use(cors());
app.use(express.json());

function persist() {
  const directory = databasePath.slice(0, databasePath.lastIndexOf('/'));
  if (directory) mkdirSync(directory, { recursive: true });
  writeFileSync(databasePath, JSON.stringify(store, null, 2));
}
function hashPassword(password: string, salt = randomBytes(16).toString('hex')) {
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}
function verifyPassword(password: string, stored: string) {
  const [salt, expected] = stored.split(':');
  const actual = scryptSync(password, salt, 64);
  return timingSafeEqual(actual, Buffer.from(expected, 'hex'));
}
function authResponse(user: StoredUser) {
  const token = randomUUID();
  sessions.set(token, user.id);
  return { token, profile: user.profile };
}

app.post('/api/auth/register', (request, response) => {
  const { email, password, profile } = request.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string' || password.length < 8 || !profile?.displayName) return response.status(400).json({ error: 'Email, display name, and an 8-character password are required.' });
  if (store.users.some((user) => user.email === email.toLowerCase())) return response.status(409).json({ error: 'An account with that email already exists.' });
  const user: StoredUser = { id: randomUUID(), email: email.toLowerCase(), passwordHash: hashPassword(password), profile };
  store.users.push(user); persist(); return response.status(201).json(authResponse(user));
});
app.post('/api/auth/login', (request, response) => {
  const { email, password } = request.body ?? {};
  const user = store.users.find((candidate) => candidate.email === String(email).toLowerCase());
  if (!user || typeof password !== 'string' || !verifyPassword(password, user.passwordHash)) return response.status(401).json({ error: 'Invalid email or password.' });
  return response.json(authResponse(user));
});
app.get('/api/rooms/:roomId', (request, response) => {
  const room = store.rooms.find((candidate) => candidate.id === request.params.roomId);
  return room ? response.json(room) : response.status(404).json({ error: 'Room not found.' });
});
app.post('/api/rooms', (request, response) => {
  const { name, createdBy } = request.body ?? {};
  const room = { id: randomBytes(4).toString('hex'), name: String(name || 'New room').slice(0, 60), createdBy: String(createdBy || 'guest') };
  store.rooms.push(room); persist(); return response.status(201).json(room);
});
app.get('/health', (_request, response) => response.json({ ok: true }));

const port = Number(process.env.PORT ?? 3002);
app.listen(port, () => console.log(`Proxima API server listening on port ${port}`));