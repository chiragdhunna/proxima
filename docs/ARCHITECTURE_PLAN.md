# Architecture & Execution Plan
## Project Codename: "Proxima" — Open-Source Proximity-Based Virtual Office

**Document version:** 1.0
**Companion document:** `REQUIREMENTS.md` (read that first for full functional scope)
**Author's stance:** Written as a senior solution architect would scope and sequence this for a small team building it as an open-source project, optimizing for "working v1 fast" over "perfect scale from day one."

---

## 1. Executive Summary

This system has exactly one hard technical problem — **low-latency proximity-triggered WebRTC negotiation synced to a real-time 2D game world** — and a large amount of otherwise well-trodden ground (2D game rendering, WebSocket sync, basic auth, room management). The architectural strategy is therefore:

1. De-risk the hard problem first (proximity + WebRTC) with a bare-bones prototype before investing in themes/polish.
2. Use a **P2P WebRTC mesh** for v1 (cheap, simple, no media server to operate) and explicitly design the signaling layer so it can be swapped for an **SFU (Selective Forwarding Unit)** later without a full rewrite — this is the single most important architectural decision and is explained in §4.3.
3. Keep the game client and the real-time backend cleanly separated so contributors can work on themes/maps without touching networking code, and vice versa.

This is a **monorepo, three-service architecture**: Game Client (browser), Realtime/Signaling Server, and a thin REST API + DB for rooms/auth. All three can run via Docker Compose on one VPS for self-hosters.

---

## 2. High-Level Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        BROWSER CLIENT                        │
│  ┌──────────────┐  ┌───────────────┐  ┌───────────────────┐ │
│  │ Phaser.js     │  │ WebRTC Peer   │  │ React UI Shell    │ │
│  │ Game Engine   │  │ Connections   │  │ (toolbar, chat,   │ │
│  │ (map, avatar, │  │ (mesh, one    │  │ settings, modals) │ │
│  │ movement)     │  │ per nearby    │  │                   │ │
│  │               │  │ peer)         │  │                   │ │
│  └──────┬───────┘  └───────┬───────┘  └─────────┬─────────┘ │
│         │                  │                     │           │
└─────────┼──────────────────┼─────────────────────┼───────────┘
          │ WebSocket        │ WebRTC signaling     │ REST/HTTPS
          │ (position sync)  │ (SDP/ICE exchange,   │ (room create,
          │                  │  via same WS conn)   │  auth, join)
          ▼                  ▼                     ▼
┌─────────────────────────────────────────────────────────────┐
│              REALTIME SERVER (Node.js)                       │
│  - Room state (who's in which room, positions)               │
│  - Proximity calculation loop (10Hz tick)                    │
│  - WebSocket relay for position + signaling messages         │
│  - Emits "proximity-enter" / "proximity-leave" events        │
│  - NEVER touches actual audio/video bytes (pure signaling)   │
└───────────────────────────┬───────────────────────────────────┘
                             │
                             ▼
┌─────────────────────────────────────────────────────────────┐
│              REST API + DATABASE (Node/Express + Postgres)   │
│  - Room CRUD, map/theme metadata, user accounts (optional)   │
│  - Not on the hot path — only hit on join/create/admin actions│
└─────────────────────────────────────────────────────────────┘

              (Actual audio/video bytes flow browser-to-browser
               directly via WebRTC — server never sees/stores them)
```

---

## 3. Technology Stack Decisions (with rationale)

| Layer | Choice | Why |
|---|---|---|
| Game rendering | **Phaser.js 3** | Purpose-built 2D game engine, native Tiled map (`.json`) import, built-in physics/collision, huge community, works great embedded inside a React shell. Alternative considered: PixiJS (lower-level, more work for less gain here) or raw Canvas (reinventing too much). |
| UI chrome (toolbar/chat/modals) | **React** | Overlays Phaser canvas in a DOM layer — Phaser handles the game world, React handles all the "normal app UI" (buttons, panels, forms). This split avoids fighting Phaser's UI system for things it's bad at. |
| Real-time transport | **Socket.IO** (over native WebSocket) | Handles reconnection, room namespaces, and fallback transport out of the box — saves weeks vs. hand-rolling reconnection logic on raw `ws`. |
| Audio/Video | **WebRTC (`RTCPeerConnection`)**, mesh topology in v1 | P2P = zero media server cost, lowest latency, matches NFR-5 (server never touches media). PeerJS optional as a thin wrapper to reduce boilerplate — evaluate during Phase 1. |
| Signaling transport | Reuse the same Socket.IO connection to relay SDP offers/answers/ICE candidates | Avoids standing up a second connection type; signaling messages are just another event type on the existing socket. |
| STUN/TURN | **Google's public STUN** for dev; **self-hosted `coturn`** for production reference deployment | STUN alone fails for ~10-15% of real-world NAT configurations (symmetric NAT, corporate firewalls); TURN is a *required* production component, not optional polish — budget for it from Phase 3 onward. |
| Backend REST API | **Node.js + Express** (or Fastify) | Keeps the whole stack in JS/TS — one language across client, realtime server, and API simplifies contributor onboarding for an open-source project. |
| Database | **PostgreSQL** | Rooms, users (optional accounts), map metadata. Simple relational data, no need for anything exotic. SQLite acceptable as a zero-config option for the "run it in 5 minutes" self-host path. |
| Map authoring | **Tiled Map Editor** (free, open-source desktop app) exporting to JSON | Industry-standard 2D map tool, non-engineers (theme designers) can build new maps without touching code — directly satisfies FR-1.2. |
| Deployment | **Docker Compose** (reference), with notes for single-VPS or split (realtime server on one box, static client on a CDN/Vercel/Netlify, DB managed or self-hosted) | Matches NFR-4 self-hostability requirement. |
| Monorepo tooling | **Turborepo** or plain **pnpm workspaces** | Three packages (client, realtime-server, api-server) sharing types (e.g., a `shared` package for the position/event schemas) benefit from a monorepo so the WebSocket message contract can't silently drift between client and server. |

---

## 4. Core Systems — Detailed Design

### 4.1 Position Sync

- Client sends its own position delta to the server at a throttled rate (e.g., only on movement, max 20Hz) via a `move` Socket.IO event: `{ x, y, direction, roomId }`.
- Server does light validation (max-speed check to prevent obvious teleport-cheating), stores authoritative position in an in-memory room state object (a plain JS Map keyed by roomId → Map of userId → {x,y,...}), and broadcasts to all other clients in that room.
- Other clients interpolate received positions client-side (simple lerp between last known and new position) to smooth out the ~50-100ms gaps between updates, avoiding visual jitter.

### 4.2 Proximity Detection & Event Emission

- Server runs a fixed-interval loop (e.g., `setInterval` every 100ms, i.e., 10Hz) **per room**:
  1. For every pair of users in the room, compute Euclidean distance.
  2. Compare against `PROXIMITY_RADIUS` (with a hysteresis band, e.g., connect at <150px, disconnect at >180px, to prevent boundary flicker).
  3. Maintain a `Set` of currently-connected pairs per room; diff against the previous tick to determine which pairs newly entered/left range.
  4. For newly-in-range pairs: emit a `peer-should-connect` event to both users (containing each other's socket/peer IDs) — this is the signal that kicks off WebRTC negotiation (§4.3).
  5. For newly-out-of-range pairs: emit `peer-should-disconnect`.
  6. Separately, check zone membership (point-in-polygon test against the room's zone definitions) each tick — if two users share a `meeting-room` zone, treat them as "in range" regardless of raw distance (overrides the radius check per FR-3.9/FR-4.3).
- **Complexity note**: naive pairwise distance check is O(n²) per tick. For v1's target of ≤25 users/room this is trivially fast (≤300 comparisons at 10Hz — negligible CPU). If room sizes grow significantly in a future version, a spatial grid/quadtree can reduce this, but **do not build that prematurely** — it's unnecessary complexity for the stated scale.

### 4.3 WebRTC Negotiation Flow (the critical path)

1. On receiving `peer-should-connect`, Client A creates an `RTCPeerConnection`, attaches its local audio (and video, if camera is on) `MediaStreamTrack`s, creates an SDP offer, and sends it to Client B **via the signaling server** (`signal-offer` event, relayed by the server to the target socket).
2. Client B receives the offer, creates its own `RTCPeerConnection`, sets the remote description, creates an SDP answer, sends it back (`signal-answer`).
3. Both sides exchange ICE candidates as they're discovered (`signal-ice-candidate` events), also relayed through the server.
4. Once connected, audio (and video) flows **directly between the two browsers** — the server's job is done for this pair until a disconnect event fires.
5. On `peer-should-disconnect`: **prefer muting over full teardown.** Set `track.enabled = false` on the outgoing audio track rather than closing the `RTCPeerConnection`. Rationale: users hovering near a proximity boundary would otherwise cause repeated expensive renegotiation (ICE gathering, SDP exchange) — muting is instant and free. Only fully tear down the connection if the user leaves the room entirely or after an extended period out of range (e.g., >30s, as a cleanup/resource-management measure).
6. **Video** follows the same mute pattern for the video track, gated additionally by the user's own camera on/off toggle (a track can be "enabled" by proximity but the user must also have chosen to broadcast video at all — two independent gates ANDed together).

**Why mesh (not SFU) for v1**: For ≤25 users where realistically only a handful are in proximity to each other at once (this isn't a 25-way group call — it's many small 2-4 person clusters), mesh WebRTC is simple, requires zero media-server infrastructure, and keeps hosting cost near-zero. Each user only opens peer connections to those *currently in their proximity radius*, not to everyone in the room — this is the key insight that makes mesh viable here even at moderate room sizes, because the effective concurrent-peer-count per user is small (rarely more than 3-5 people standing near each other), not the full room size.

**When this breaks down**: if a `meeting-room` zone holds, say, 15 people simultaneously (all-hear-all per FR-3.9), that's 15-way mesh for those users — 14 simultaneous peer connections each, which is where bandwidth/CPU starts to hurt on typical laptops. This is the documented trigger for introducing an SFU (§5, Phase 5) — but explicitly **do not build SFU support until this scenario is actually reported as a problem** by real usage. Building it upfront is premature optimization for a v1 open-source project with unknown initial usage patterns.

### 4.4 Camera-on-Avatar-Head Rendering

- Local and remote video streams are attached to hidden `<video>` elements (one per user with camera on), never directly displayed as normal video-call tiles.
- Each frame, a Phaser render-loop hook draws the current video frame onto an off-screen canvas, applies a circular clip mask, and renders it as a texture on the avatar sprite's head position (which moves/updates every frame with the avatar).
- Fallback: if `getUserMedia` fails or is denied, avatar silently reverts to default pixel-art head — never blocks the user from participating via audio/text.

### 4.5 Data Model (simplified)

```
Room
 - id, name, mapId, proximityRadius, isPrivate, passwordHash?, createdBy, createdAt

Map/Theme
 - id, name (Office/Café/Classroom), tiledJsonUrl, thumbnailUrl

User (optional accounts) / GuestSession
 - id, displayName, avatarConfig (color/style), roomId (current), lastSeenAt

Zone (embedded in map's Tiled JSON as object-layer metadata, not a separate DB table)
 - type (meeting-room / quiet-zone / spawn-point), polygon coordinates, name
```

Keeping zones inside the Tiled map file itself (rather than a separate DB table) means map designers define zones visually in the Tiled editor alongside walls/furniture — one artifact, one source of truth, easier for contributors.

---

## 5. Phased Execution Plan

### Phase 0 — Technical Spike (De-risk the hard part) — *~3-5 days*
**Goal:** Prove the core proximity-WebRTC loop works end-to-end before investing in any art/UI.
- Two plain HTML pages (no game engine yet), each just a colored square draggable on a canvas representing a position.
- Minimal Socket.IO server broadcasting positions + proximity events.
- Raw `RTCPeerConnection` wiring for audio only.
- **Success criterion**: open two browser tabs, drag the squares near each other, hear live audio auto-connect; drag apart, audio auto-mutes.
- This is deliberately ugly — the goal is confidence in the networking model, not a demo.

### Phase 1 — Core Engine Integration — *~1-2 weeks*
- Swap the placeholder squares for a real Phaser.js scene with a single test map (simple room, a few walls), WASD movement, collision.
- Integrate the Phase 0 proximity/WebRTC logic into the Phaser + React shell architecture properly.
- Basic mic-only proximity chat working inside the actual game engine.
- Add mute/camera toggle buttons (functional, unstyled).

### Phase 2 — Video & Avatar Polish — *~1-2 weeks*
- Implement camera-on-head circular video rendering (§4.4).
- Add pre-join device check modal (camera preview, mic meter).
- Basic avatar customization (color selection).
- Active-speaker visual indicator.

### Phase 3 — Rooms, Zones, Themes — *~2-3 weeks*
- Room creation/join flow with shareable codes/links (REST API + DB layer stood up here).
- Build out the 3 launch themes as actual Tiled maps (Office, Café, Classroom) — this can run in parallel with engineering if a designer/contributor is available.
- Implement zone system (meeting-room bounded audio, quiet-zone).
- Room admin controls (kick/mute, proximity radius setting, theme switch).
- Stand up self-hosted `coturn` TURN server; test connectivity across restrictive NATs.

### Phase 4 — Chat, Presence, Polish — *~1-2 weeks*
- Global + nearby text chat.
- Participant list sidebar with live state icons.
- Idle/away presence detection.
- Onboarding/landing page, guest-name entry flow.
- Cross-browser QA pass (Chrome/Firefox/Edge/Safari) — WebRTC quirks are the most likely source of bugs here.

### Phase 5 — Scale Path (only if/when needed, post-launch) — *sized when triggered*
- Introduce an SFU (recommend **LiveKit** or **mediasoup**, both open-source and self-hostable, consistent with the project's OSS-first stance) for large `meeting-room` zones or rooms exceeding mesh's practical ceiling.
- Architect this as a **parallel path**, not a replacement: small proximity clusters continue using cheap P2P mesh; only zones/rooms that exceed a configurable peer-count threshold get upgraded to route through the SFU. This hybrid approach is what Gather.town itself effectively does at scale, and avoids paying SFU infrastructure cost for the common case (small clusters).

### Phase 6 — Open-Source Launch Readiness — *~1 week, can overlap earlier phases*
- README with architecture diagram, quickstart (`docker-compose up`), and contribution guide.
- `CONTRIBUTING.md`, issue templates, a `CODE_OF_CONDUCT.md`.
- License file (see §7).
- Example `.env.example` covering STUN/TURN config, DB connection, ports.
- A short screen-recorded demo GIF for the README (first impressions matter a lot for OSS adoption).

**Total estimated timeline for a small team (1-2 engineers) to a usable v1**: roughly 8-11 weeks of focused part-time/side-project effort, excluding Phase 5 (which is explicitly deferred until real usage demands it).

---

## 6. Team / Skill Requirements

Realistically achievable by 1-2 people given the stack overlaps with your existing experience (Node/Lambda, real-time sync from Pesa Barbaadi, Flutter/frontend familiarity transfers reasonably to React):

- **Frontend/game engineer**: Phaser.js + React — this is the largest chunk of net-new learning if you haven't used a game engine before; budget extra time in Phase 1 for the Phaser learning curve specifically.
- **Backend/realtime engineer**: Node.js + Socket.IO + WebRTC signaling — you already have relevant real-time sync experience (Firestore work) that transfers conceptually, though WebRTC signaling itself (SDP/ICE) will be new territory worth a focused day of just reading MDN's WebRTC guides before Phase 0.
- **Map/theme designer** (can be you wearing a different hat, or a contributor): Tiled Map Editor + pixel art (can use free/CC0 tilesets initially — e.g., itch.io has many free top-down tilesets — to avoid needing original art for v1).

---

## 7. Open Source Considerations

- **License recommendation**: **MIT** if the goal is maximum adoption/forking freedom (matches most Gather.town-alternative OSS projects like the existing "Workadventure" project — worth studying, since it's a very similar existing OSS project you may want to review for prior art/lessons before building). **AGPL-3.0** if the explicit goal is to prevent SaaS companies from taking the code, hosting it commercially, and never contributing back — common choice for self-hostable "alternative to a SaaS product" tools. This is a values decision, not a technical one — worth deciding deliberately rather than defaulting.
- **Prior art worth studying before/during Phase 0**: **WorkAdventure** (github.com/workadventure/workadventure) is an existing open-source project extremely close to this spec (Phaser + proximity WebRTC + Tiled maps). Reviewing its architecture is likely to save significant design time — no need to reinvent decisions it's already validated in production, and it may even be viable as a base to fork/theme rather than building fully from scratch, depending on your goals (fully custom build vs. faster themed launch).
- **Repo structure** (monorepo): `/client`, `/realtime-server`, `/api-server`, `/shared` (types/schemas), `/maps` (Tiled source files + exported JSON), `/docs`.

---

## 8. Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| WebRTC NAT traversal failures in production (no TURN) | Users behind strict NATs simply can't connect — silent failure, confusing UX | Stand up `coturn` by Phase 3, not as a "later" item; test explicitly on a mobile-hotspot/corporate-network connection before calling v1 done |
| Mesh WebRTC CPU/bandwidth blowup in dense meeting-room zones | Laggy audio/video, browser tab crashes for users in large group calls | Cap meeting-room zone occupancy in v1 (e.g., soft warning above 8-10 people) until Phase 5 SFU work lands |
| Proximity boundary flicker (rapid connect/disconnect at the radius edge) | Choppy, annoying audio pops | Hysteresis band (§4.2) + mute-not-teardown pattern (§4.3) |
| Scope creep toward "recreate every Gather.town feature" | Project never ships v1 | REQUIREMENTS.md explicitly marks screen-share, minimap, and interactive objects as v1.1/nice-to-have — hold this line |
| Reinventing what WorkAdventure already solved | Wasted months | Spike time studying WorkAdventure's source in Phase 0, before committing to build-from-scratch vs. fork-and-theme |

---

## 9. Cost Estimate (Reference Self-Hosted Deployment)

For a small-to-medium community deployment (up to ~50 total registered users, rooms of ≤25 concurrent):

- **1 small VPS** (2-4 vCPU, 4-8GB RAM) running Docker Compose (realtime server + API + Postgres): ~$10-20/month (e.g., Hetzner, DigitalOcean).
- **TURN server** (`coturn`) can run on the same VPS for this scale; bandwidth cost only matters if many users are behind symmetric NAT (TURN relays media, unlike STUN) — budget an extra $5-15/month in bandwidth if TURN usage turns out to be heavy.
- **Static client hosting**: free tier of Vercel/Netlify/Cloudflare Pages is sufficient (it's just static JS/assets).
- **Total**: realistically **under $30/month** to self-host for a small team/community — a meaningful part of the "free and open source" value proposition, since even self-hosters face near-zero infrastructure cost at this scale.

---

## 10. Immediate Next Steps

1. **Decision made: build custom, not a WorkAdventure fork.** WorkAdventure is a production/SaaS-backed platform (multi-service backend, Kubernetes/Helm deployment, GDPR compliance layer) sized for up to ~100 users across multi-tenant hosting — heavier than this project's ≤25-user, single-team self-hosted target. Forking it would mean discarding the schemas, repo skeleton, and task breakdown already built for a from-scratch Phaser + React + Socket.IO stack, and reverse-engineering an unfamiliar codebase instead. Its public source remains a useful reference for map-format and avatar-loading conventions — not a base to build on. See `AGENT_BRIEF.md` §2 for the full rationale.
2. Start Phase 0 spike this week — it's small, fast, and will surface any nasty WebRTC surprises before real investment.
3. Pick the license (§7) — recommend MIT (see `AGENT_BRIEF.md` §2) — do this early since it affects what dependencies/prior art you're comfortable pulling in.
4. Set up the monorepo skeleton and CI (even just lint + build checks) before Phase 1, so contributor PRs have guardrails from day one.

---

*Pair this document with `REQUIREMENTS.md` when briefing any engineer, contributor, or LLM coding agent on this project — the requirements doc defines the "what," this document defines the "how" and "in what order."*
