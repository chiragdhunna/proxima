import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { Pool } from 'pg';

type UserProfile = { displayName: string; role: string; color: string; skin: string };
type StoredUser = { id: string; email: string; passwordHash: string; profile: UserProfile };
type Room = { id: string; name: string; createdBy: string };

dotenv.config({ path: resolve(fileURLToPath(new URL('../..', import.meta.url)), '.env'), quiet: true });
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL must be set to a PostgreSQL connection string.');

const database = new Pool({ connectionString: databaseUrl });
const app = express();
app.use(cors());
app.use(express.json());

async function initializeDatabase() {
  await database.query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      profile JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY,
      name VARCHAR(60) NOT NULL,
      created_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    INSERT INTO rooms (id, name, created_by)
    VALUES ('studio-07', 'Studio 07', 'system')
    ON CONFLICT (id) DO NOTHING;
  `);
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
  return { token, profile: user.profile };
}
function isProfile(value: unknown): value is UserProfile {
  if (!value || typeof value !== 'object') return false;
  const profile = value as Partial<UserProfile>;
  return ['displayName', 'role', 'color', 'skin'].every((field) => typeof profile[field as keyof UserProfile] === 'string');
}

app.post('/api/auth/register', async (request, response) => {
  const { email, password, profile } = request.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string' || password.length < 8 || !isProfile(profile) || !profile.displayName.trim()) return response.status(400).json({ error: 'Email, display name, and an 8-character password are required.' });
  const user: StoredUser = { id: randomUUID(), email: email.toLowerCase(), passwordHash: hashPassword(password), profile };
  try {
    await database.query('INSERT INTO users (id, email, password_hash, profile) VALUES ($1, $2, $3, $4::jsonb)', [user.id, user.email, user.passwordHash, JSON.stringify(user.profile)]);
    return response.status(201).json(authResponse(user));
  } catch (error) {
    if ((error as { code?: string }).code === '23505') return response.status(409).json({ error: 'An account with that email already exists.' });
    throw error;
  }
});
app.post('/api/auth/login', async (request, response) => {
  const { email, password } = request.body ?? {};
  const result = await database.query<StoredUser>('SELECT id, email, password_hash AS "passwordHash", profile FROM users WHERE email = $1', [String(email).toLowerCase()]);
  const user = result.rows[0];
  if (!user || typeof password !== 'string' || !verifyPassword(password, user.passwordHash)) return response.status(401).json({ error: 'Invalid email or password.' });
  return response.json(authResponse(user));
});
app.get('/api/rooms/:roomId', async (request, response) => {
  const result = await database.query<Room>('SELECT id, name, created_by AS "createdBy" FROM rooms WHERE id = $1', [request.params.roomId]);
  const room = result.rows[0];
  return room ? response.json(room) : response.status(404).json({ error: 'Room not found.' });
});
app.post('/api/rooms', async (request, response) => {
  const { name, createdBy } = request.body ?? {};
  const room = { id: randomBytes(4).toString('hex'), name: String(name || 'New room').slice(0, 60), createdBy: String(createdBy || 'guest') };
  await database.query('INSERT INTO rooms (id, name, created_by) VALUES ($1, $2, $3)', [room.id, room.name, room.createdBy]);
  return response.status(201).json(room);
});
app.get('/health', async (_request, response) => {
  await database.query('SELECT 1');
  return response.json({ ok: true });
});

const port = Number(process.env.PORT ?? 3002);
async function main() {
  await initializeDatabase();
  app.listen(port, () => console.log(`Proxima API server listening on port ${port}`));
}

void main().catch((error: unknown) => {
  console.error('Unable to start Proxima API server.', error);
  process.exitCode = 1;
});
