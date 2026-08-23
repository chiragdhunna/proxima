# Troubleshooting Runbook

## Dependency installation

pnpm 11 protects lifecycle scripts by default. `esbuild` is explicitly allowed in `pnpm-workspace.yaml` because Vite needs its native bundle step. If pnpm reports a global-store SQLite error, install with `--store-dir .pnpm-store`.

## LAN addresses

Use the host's active Wi-Fi address from `ip -4 addr show wlan0`. `127.0.0.1` is loopback and `172.17.0.1` is Docker's bridge, so neither is reachable as the host application address from another laptop.

## Firewalld

This Linux setup uses firewalld rather than ufw:

```bash
sudo firewall-cmd --permanent --add-port=3001/tcp
sudo firewall-cmd --permanent --add-port=4173/tcp
sudo firewall-cmd --reload
sudo firewall-cmd --list-ports
```

The Node listeners should report `*:3001` and `*:4173` in `ss -ltnp`.

## Media permissions

The client needs microphone permission on connection and camera permission when the Camera control is enabled. For a remote LAN URL, serve the client over HTTPS because browsers restrict `getUserMedia` to secure contexts. Clear blocked site permissions before retrying.

## API authentication

Run the API separately from the realtime server:

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/proxima pnpm --filter @proxima/api-server start
curl http://localhost:3002/health
```

The client defaults to `http://localhost:3002`; use `VITE_API_URL` when the API runs on another host. The API requires `DATABASE_URL` to point to PostgreSQL and creates its schema automatically at startup. Registration stores a salted password hash in PostgreSQL, not the browser. Existing stale `localStorage` profiles without `proxima-token` are sent back to the login screen.

## WebRTC debugging

Open DevTools on both clients. Look for `RTCPeerConnection` state transitions, ICE failures, and permission errors. Audio/video is P2P; the realtime server can only prove signaling and proximity, never media delivery.

## Known implementation decisions

- Proximity uses a 150 px connect threshold and 180 px disconnect threshold.
- Exiting range mutes by replacing outgoing tracks, not by closing peer connections.
- The client uses public Google STUN for development. coturn is deferred to the production networking phase.
- The first visual world uses CSS furniture and avatar tokens. Phaser/Tiled map integration is a subsequent engine task.
