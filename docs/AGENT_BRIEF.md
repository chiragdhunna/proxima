# Agent Brief — "Proxima" Build Execution
## For any coding agent (Claude Code, or otherwise) picking up this project

**Read order:** `REQUIREMENTS.md` (what) → `ARCHITECTURE_PLAN.md` (how, in what order) → this document (exact contracts, task breakdown, and rules to follow while building).

This document exists because a spec and an architecture plan tell an agent *what* to build, but not *the exact shape* to build it in, or *how to behave* when something in the spec is ambiguous mid-implementation. This closes that gap.

---

## 1. Hard Constraints — Do Not Deviate Without Flagging It

These are decisions already made in the architecture discussion. An agent must treat them as fixed unless the human explicitly reopens them — do not "improve" or reinterpret them mid-build:

1. **Mesh WebRTC for v1, not SFU.** No media server. Do not introduce LiveKit/mediasoup/etc. until Phase 5 is explicitly reached and triggered by a real reported scale problem.
2. **Mute-not-teardown at proximity boundaries.** Use `track.enabled = false` on exit-of-range, never `peerConnection.close()`, except on full room-leave or >30s out-of-range cleanup.
3. **Server never touches media bytes.** The realtime server only relays position data and WebRTC signaling messages (SDP/ICE). If you find yourself piping audio/video through the server, stop — that's a constraint violation, not a valid alternative implementation.
4. **Zones live inside the Tiled map JSON as object-layer metadata, not a separate DB table.** One source of truth for map designers.
5. **No premature spatial-indexing (quadtree/grid) for proximity checks.** Plain O(n²) pairwise distance check per room per tick is correct for v1's ≤25-user target. Do not add this optimization speculatively.
6. **Hysteresis band required on the proximity radius** (connect distance < disconnect distance) — a single threshold will cause audio flicker at the boundary. This is not optional polish; treat it as part of the correct implementation of FR-3.3/3.4.
7. **Zero-click connection.** Never implement a "call request/accept" UX for proximity. If any accept/reject dialog appears when two avatars meet, that's a spec violation.

If a task seems to require violating one of these, stop and surface the conflict rather than resolving it unilaterally.

---

## 2. Resolved Open Questions (defaults — confirm with the human before Phase 3 if unsure)

REQUIREMENTS.md §10 left these open. Defaults below are reasonable and unblock building now; flag to the human if you hit a decision point where the default clearly doesn't fit:

- **License**: MIT. Rationale: maximizes adoption/forking for an OSS project without a commercial product to protect; matches the project's "free and open source" goal over "prevent SaaS resale" goal.
- **TURN server**: Stand up self-hosted `coturn` starting in **Phase 3**, not deferred indefinitely — it is a required production component per the architecture plan's risk table, not optional polish.
- **Accounts in v1**: Guest-only (display name + avatar picker, no login) for v1. Persisted accounts are a v1.1+ feature. Do not build a full auth/accounts system before the core proximity loop works.
- **Reference hosting cost ceiling**: Design defaults (VPS size, DB choice) around the ~$30/month reference deployment in ARCHITECTURE_PLAN.md §9 — don't introduce infrastructure (e.g., managed Kubernetes, managed media servers) that breaks that budget for v1.
- **Fork WorkAdventure vs. build custom**: **Resolved — build custom.** WorkAdventure is a full production/SaaS-backed platform (multi-service backend, Kubernetes/Helm deployment path, GDPR compliance layer, hosted-offering business model) sized for up to ~100 users and multi-tenant hosting — meaningfully heavier than this project's target (small self-hosted rooms, ≤25 concurrent users). Every artifact in this repo (shared schemas in §4, the repo skeleton in §3, the task breakdown in §5) is already built around a from-scratch Phaser + React + Socket.IO stack; forking would discard that planning and require reverse-engineering an unfamiliar, differently-scoped codebase instead. Building custom also keeps the project fully aligned with the mesh-WebRTC/no-media-server constraint (§1.3), which WorkAdventure's internals were not necessarily designed around. **Do not fork WorkAdventure. Proceed directly to T0.1 as scoped below.** WorkAdventure's public docs/source remain useful as a reference for map-format conventions and avatar-loading patterns — consult it for ideas, not as a base.

---

## 3. Repo Skeleton

```
proxima/
├── client/                 # Phaser.js + React app
│   ├── src/
│   │   ├── game/           # Phaser scenes, sprites, map loading, movement, collision
│   │   ├── webrtc/          # Peer connection management, signaling client
│   │   ├── ui/               # React components: toolbar, chat, modals, settings
│   │   └── App.tsx
│   ├── public/
│   └── package.json
├── realtime-server/         # Node.js + Socket.IO
│   ├── src/
│   │   ├── rooms.ts          # In-memory room/position state
│   │   ├── proximity.ts      # Distance calc + hysteresis + zone check loop
│   │   ├── signaling.ts      # SDP/ICE relay handlers
│   │   └── index.ts
│   └── package.json
├── api-server/               # Node.js + Express + Postgres
│   ├── src/
│   │   ├── routes/rooms.ts
│   │   ├── db/
│   │   └── index.ts
│   └── package.json
├── shared/                    # Types/schemas used by client + realtime-server (see §4)
│   └── src/events.ts
├── maps/                       # Tiled source .tmx/.json + exported assets, per theme
│   ├── office/
│   ├── cafe/
│   └── classroom/
├── docker-compose.yml
├── .env.example
├── README.md
├── CONTRIBUTING.md
└── docs/
    ├── REQUIREMENTS.md
    ├── ARCHITECTURE_PLAN.md
    └── AGENT_BRIEF.md
```

Set this up as a pnpm workspace (or Turborepo) so `shared/` types are imported directly by both `client` and `realtime-server` — never duplicate the event schema definitions in two places.

---

## 4. Shared Contracts — `shared/src/events.ts`

This is the single source of truth. Both client and server import from here. Implement this file first, before any feature code, in Phase 0.

```typescript
// ---- Position sync ----
export interface MoveEvent {
  roomId: string;
  x: number;
  y: number;
  direction: 'up' | 'down' | 'left' | 'right';
}

export interface PositionBroadcast {
  userId: string;
  x: number;
  y: number;
  direction: 'up' | 'down' | 'left' | 'right';
  isMoving: boolean;
}

// ---- Proximity events (server -> client) ----
export interface PeerShouldConnect {
  peerId: string;       // the socket/user id of the other party
  reason: 'radius' | 'zone';
  zoneId?: string;       // present if reason === 'zone'
}

export interface PeerShouldDisconnect {
  peerId: string;
}

// ---- WebRTC signaling relay (client -> server -> target client) ----
export interface SignalOffer {
  targetPeerId: string;
  sdp: RTCSessionDescriptionInit;
}

export interface SignalAnswer {
  targetPeerId: string;
  sdp: RTCSessionDescriptionInit;
}

export interface SignalIceCandidate {
  targetPeerId: string;
  candidate: RTCIceCandidateInit;
}

// ---- Presence ----
export interface PresenceUpdate {
  userId: string;
  micOn: boolean;
  cameraOn: boolean;
  status: 'online' | 'idle' | 'away';
}

// ---- Room/user config (REST, not socket) ----
export interface RoomConfig {
  id: string;
  name: string;
  mapId: 'office' | 'cafe' | 'classroom';
  proximityRadius: number;      // px, connect threshold
  proximityHysteresis: number;  // px, additional distance before disconnect (radius + hysteresis = disconnect threshold)
  isPrivate: boolean;
}

// ---- Zone metadata (read from Tiled map object layer, not DB) ----
export interface Zone {
  id: string;
  type: 'open-area' | 'meeting-room' | 'quiet-zone' | 'spawn-point';
  polygon: { x: number; y: number }[];
  name?: string;
}

// ---- Socket.IO event name constants (avoid magic strings) ----
export const SOCKET_EVENTS = {
  MOVE: 'move',
  POSITION_BROADCAST: 'position-broadcast',
  PEER_SHOULD_CONNECT: 'peer-should-connect',
  PEER_SHOULD_DISCONNECT: 'peer-should-disconnect',
  SIGNAL_OFFER: 'signal-offer',
  SIGNAL_ANSWER: 'signal-answer',
  SIGNAL_ICE_CANDIDATE: 'signal-ice-candidate',
  PRESENCE_UPDATE: 'presence-update',
} as const;
```

**Rule for the agent**: if a feature needs a new event type mid-implementation, add it here first with a clear interface, then implement — never send ad-hoc untyped payloads over the socket.

---

## 5. Task Breakdown — Phase 0 & Phase 1 (agent-sized units)

Each task below should be small enough to implement, self-verify, and stop for review in one pass. Acceptance criteria are the definition of done — an agent should not mark a task complete without meeting them.

### Phase 0 — Technical Spike

**T0.1 — Repo skeleton + shared types**
- Scaffold the monorepo structure from §3.
- Implement `shared/src/events.ts` exactly as in §4.
- *Acceptance*: `pnpm install` succeeds at root; `shared` package builds with no type errors.

**T0.2 — Minimal realtime server**
- Socket.IO server with room join/leave, position broadcast relay.
- In-memory room state (plain object/Map — no DB yet).
- *Acceptance*: two Socket.IO client scripts (test scripts, not UI) can join the same room and see each other's position broadcasts in the console.

**T0.3 — Proximity calculation loop**
- Implement the 10Hz per-room distance loop with hysteresis (constraint §1.6).
- Emit `PEER_SHOULD_CONNECT` / `PEER_SHOULD_DISCONNECT` per §4.
- *Acceptance*: unit test — feed synthetic positions for two fake users, assert correct connect event fires when distance < radius, disconnect event fires only after distance > radius + hysteresis (not immediately at radius).

**T0.4 — Bare WebRTC audio spike**
- Two plain HTML pages (no game engine), draggable divs representing position, wired to T0.2/T0.3's server.
- On `PEER_SHOULD_CONNECT`, initiate `RTCPeerConnection` + audio-only offer/answer via signaling relay.
- On `PEER_SHOULD_DISCONNECT`, mute (not close) the audio track.
- *Acceptance*: two browser tabs (or two devices on the same network), dragging the divs together produces live audio; dragging apart mutes it. This is the single most important checkpoint in the whole project — do not proceed to Phase 1 until this works reliably.

### Phase 1 — Core Engine Integration

**T1.1 — Phaser scene with one test map**
- Single simple room (a few walls) built directly in code or a minimal Tiled export, WASD movement, collision against walls.
- *Acceptance*: avatar moves smoothly, cannot walk through walls, position updates visible in console via T0.2's broadcast.

**T1.2 — Wire T0.4's WebRTC logic into the real Phaser+React client**
- Move the spike logic from plain HTML into `client/src/webrtc/`.
- React toolbar with functional (unstyled) mic mute and camera toggle buttons.
- *Acceptance*: same audio-proximity behavior as T0.4, now running inside the actual game client with two real users controllable via WASD.

**T1.3 — Video track support**
- Extend T1.2 to negotiate video tracks when camera is enabled, still gated by the same proximity mute logic (constraint §1.2, applied to video too).
- *Acceptance*: camera toggle broadcasts video only to in-proximity peers; toggling off stops sending video without tearing down the audio connection.

---

## 6. Working Conventions for the Agent

- **Ambiguity handling**: if REQUIREMENTS.md or ARCHITECTURE_PLAN.md doesn't clearly specify something, check §2 of this doc for a resolved default first. If still unresolved, implement the smallest reasonable version and flag the assumption explicitly in the PR/commit description rather than silently picking one.
- **Testing expectation**: proximity logic (§5, T0.4) and any distance/hysteresis math must have unit tests — this is the part most likely to have subtle off-by-boundary bugs, and it's cheap to test in isolation without spinning up real WebRTC connections.
- **Commit granularity**: one task from §5 per commit/PR where possible — keeps review tractable and matches the task-sized breakdown intentionally.
- **Never silently swap an architectural decision** (e.g., switching to an SFU because mesh "seems hard") — surface it as a question instead, per §1.
- **Don't build ahead of the current phase.** If Phase 0 work reveals a nice idea for Phase 3, note it, don't implement it early — phases are ordered specifically to de-risk before polishing (per ARCHITECTURE_PLAN.md's stated philosophy of "prove the hard part first").
