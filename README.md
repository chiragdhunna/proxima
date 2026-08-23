# Proxima

Proxima is an open-source proximity workspace: move a character around a shared 2D room and audio/video connects automatically when teammates enter range. It uses a browser client, a Socket.IO realtime server, and direct peer-to-peer WebRTC media. The realtime server never receives audio or video bytes.

## Screenshots

### Create an account

![Proxima registration screen with email, password, profile fields, and avatar selection](docs/screenshots/account-register.png)

### Log in

![Proxima login screen](docs/screenshots/login.png)

### Workspace dashboard

![Proxima workspace showing the Studio 07 world, avatars, room chat, and media controls](docs/screenshots/workspace.png)

The PostgreSQL database is backend-only, so it has no user-facing screen. It persists user and room records.

The workspace includes selectable environments, blocky character skins, live presence, room chat, keyboard movement, and the proximity media controls.

## Current experience

- Six selectable environments: Studio office, Corner cafe, Open school, Playground, Rooftop garden, and Quiet library.
- Five blocky character skins: Explorer, Builder, Astronaut, Scientist, and Ranger.
- WASD or arrow-key movement with live position broadcasts.
- Global room chat UI, participant labels, presence styling, and camera-on-avatar-head rendering.
- Automatic mesh WebRTC audio/video negotiation on proximity entry.
- Hysteresis: peers connect below 150 px and mute above 180 px without closing the connection.
- Functional microphone and camera controls with browser permission prompts.

## Repository layout

```text
client/           React/Vite workspace UI and client WebRTC manager
realtime-server/  Socket.IO rooms, position relay, proximity loop, signaling relay
shared/           Shared TypeScript event contracts and event constants
api-server/       Persistent REST API for auth and room records
maps/             Tiled theme asset directories
docs/             Architecture, requirements, codebase guide, and troubleshooting
```

The shared contract lives in `shared/src/events.ts`. Client and server must import event names and payload types from there instead of creating ad-hoc socket messages.

## Requirements

- Node.js 20 or newer
- pnpm 11 or newer
- PostgreSQL 14 or newer (local installation or hosted instance)
- Two browsers for the cross-device media test
- A microphone for audio; a webcam for video

## Setup

From the repository root:

```bash
cp .env.example .env
pnpm install
pnpm --filter @proxima/shared build
pnpm --filter @proxima/realtime-server build
pnpm --filter @proxima/api-server build
pnpm --filter @proxima/client build
```

Edit `.env` to use your local or hosted PostgreSQL connection. `.env` is ignored by Git; use `.env.example` as the shareable configuration template. Vite reads the `VITE_*` variables from this root file, while the API reads `DATABASE_URL` from it. In a deployment platform, configure the same values in its environment-variable settings instead of uploading `.env`.

pnpm may ask about dependency build scripts. The repository policy allows the Vite dependency that needs compilation:

```yaml
allowBuilds:
	esbuild: true
```

Start the realtime server in one terminal:

```bash
pnpm --filter @proxima/realtime-server start
```

Start the API in a second terminal:

```bash
pnpm --filter @proxima/api-server start
```

`DATABASE_URL` is required. On its first start, the API creates the `users` and `rooms` tables and seeds the default `studio-07` room without modifying existing data. For a hosted PostgreSQL service, use the provider's connection string as `DATABASE_URL`.

Start the client in a third:

```bash
cd client
VITE_REALTIME_URL=http://localhost:3001 pnpm dev --host 0.0.0.0 --port 4173
```

For a non-local API address, set `VITE_API_URL` as well:

```bash
VITE_API_URL=http://localhost:3002 VITE_REALTIME_URL=http://localhost:3001 pnpm dev --host 0.0.0.0 --port 4173
```

Open `http://localhost:4173/` on the host laptop.

## Two-laptop test

On the host laptop, find its Wi-Fi address:

```bash
ip -4 addr show wlan0
```

Use the `inet` address, not `127.0.0.1` and not the Docker address `172.17.0.1`. For example, if the address is `10.62.65.158`, start the client with:

```bash
VITE_REALTIME_URL=http://10.62.65.158:3001 pnpm dev --host 0.0.0.0 --port 4173
```

Allow the two TCP ports through firewalld when needed:

```bash
sudo firewall-cmd --permanent --add-port=3001/tcp
sudo firewall-cmd --permanent --add-port=3002/tcp
sudo firewall-cmd --permanent --add-port=4173/tcp
sudo firewall-cmd --reload
```

Open this URL on both laptops:

```text
http://10.62.65.158:4173/
```

Allow microphone and camera access in both browsers. Move the avatars together. Audio/video should connect without a call request. Move them apart and media should mute while the peer connection remains open.

The first visitor registers with email, password, display name, role, and avatar. Returning visitors use the Log in tab. The default room is `studio-07`; an invite link preserves it as `?room=studio-07`.

## Troubleshooting

### pnpm install fails on esbuild

Confirm `pnpm-workspace.yaml` contains `allowBuilds: esbuild: true`, then run `pnpm install` again. A global pnpm store can also fail with a SQLite permission error; use a local store:

```bash
pnpm install --store-dir .pnpm-store
```

### The second laptop cannot load the page

Use the host Wi-Fi address and verify the server is listening on all interfaces:

```bash
ss -ltnp | grep -E '3001|4173'
```

Do not use `localhost` or `172.17.0.1` from the second laptop. Guest Wi-Fi may have client isolation enabled.

### The UI stays on Reconnecting

The frontend URL is compiled when Vite starts. Stop and restart Vite with `VITE_REALTIME_URL` set to the host Wi-Fi address. Confirm the realtime server is running on port 3001.

### Registration or API startup fails

Confirm `DATABASE_URL` is set to a reachable PostgreSQL database, then start the API server on port 3002. Ensure the client was started with the matching `VITE_API_URL`. Check its health endpoint:

```bash
curl http://localhost:3002/health
```

### Permission or media failures

Use a secure context for non-localhost deployments: HTTPS is required by browsers for `getUserMedia`. Check the browser site-permission settings, then reload both tabs. WebRTC uses public STUN for development; restrictive networks require the planned coturn deployment.

## Architecture and development notes

Read the detailed guides in [docs/](docs/), especially [docs/CODEBASE.md](docs/CODEBASE.md) and [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md). The API persists users and room records to PostgreSQL; realtime positions and participant state remain in memory, and mesh WebRTC is used for media.

## License

MIT is the resolved license direction for the project. A license file will be added as part of launch-readiness work.
