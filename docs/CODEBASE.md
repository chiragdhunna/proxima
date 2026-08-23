# Proxima Codebase Guide

## System shape

Proxima is a pnpm workspace with one browser client, one realtime service, a shared contract package, and a persistent API service.

```text
Browser React UI
  | Socket.IO: positions, proximity events, SDP, ICE
  v
Realtime server
  | in-memory Map<roomId, Map<socketId, position>>
  | 10 Hz pairwise distance evaluation
  v
Browser-to-browser WebRTC media
```

The server handles room state and signaling metadata only. It does not proxy, store, decode, or record media.

## Client

- `client/src/App.tsx` owns the room shell, environment picker, avatar picker, movement, chat UI, and media element mounting.
- `client/src/webrtc/WebRtcManager.ts` owns local media permissions, one `RTCPeerConnection` per nearby peer, SDP/ICE handling, and per-peer track gates.
- `client/src/styles.css` owns the visual language, room palettes, avatar tokens, and responsive layout.

The current UI uses CSS-rendered world furniture and avatars as a fast visual spike. The Phaser dependency is installed for the next engine integration phase; map assets remain under `maps/`.

## Realtime server

- `realtime-server/src/server.ts` creates the Socket.IO server, tracks room membership, broadcasts positions, relays signaling, and starts the 100 ms proximity timer.
- `realtime-server/src/proximity.ts` is deliberately plain O(n²) pairwise math for the v1 room target. `connectedPairs` persists across ticks to implement the 150/180 px hysteresis band.
- `realtime-server/src/index.ts` is the production listener entrypoint. Keeping it separate makes the factory importable in tests without opening a port.

## API server

- `api-server/src/index.ts` exposes registration, login, health, room lookup, and room creation endpoints.
- User passwords are stored as salted Node `scrypt` hashes. Session tokens are held in memory for the running API process.
- User and room records persist to PostgreSQL. The required `DATABASE_URL` environment variable is loaded from the root `.env` file locally; `.env.example` is the committed template.
- On startup, the API creates the `users` and `rooms` tables if needed and seeds `studio-07` with `ON CONFLICT DO NOTHING`; it never resets existing records.
- The browser stores the returned profile and session token locally, then sends the profile with the Socket.IO room join. The realtime service remains responsible for live room state, not account storage.

## Shared events

`shared/src/events.ts` is the source of truth for movement, proximity, signaling, presence, room configuration, zones, and socket event constants. When a feature needs a message, add its interface and constant there first.

## Media lifecycle

1. The client requests audio permission after Socket.IO connects.
2. The server emits `peer-should-connect` when positions enter range.
3. The lower socket id creates the offer; the other peer answers.
4. ICE candidates are relayed through Socket.IO and queued until the remote description exists.
5. Browser media flows directly between peers.
6. On exit, senders replace tracks with `null`; connections remain open to avoid boundary renegotiation churn.
7. Leaving the room closes connections and stops local tracks.

## Tests and checks

```bash
pnpm --filter @proxima/shared build
pnpm --filter @proxima/api-server build
pnpm --filter @proxima/realtime-server test:relay
pnpm --filter @proxima/realtime-server test:proximity
cd client && ./node_modules/.bin/tsc -p tsconfig.json && ./node_modules/.bin/vite build
```

The relay check uses two Socket.IO clients. The proximity check feeds synthetic positions and verifies hysteresis boundaries. Browser microphone/camera validation remains a manual two-browser check.
