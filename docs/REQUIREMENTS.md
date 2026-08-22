# Product Requirements Document (PRD)
## Project Codename: "Proxima" — Open-Source Proximity-Based Virtual Office

**Document version:** 1.0
**Status:** Draft for engineering handoff
**Author:** Chirag (Product Owner) — compiled with architecture assistance
**License intent:** Fully open source (target: MIT or AGPL — see licensing note in Architecture Plan)

---

## 1. Vision Statement

Build a free, open-source, browser-based virtual space where remote teams, friend groups, or communities can inhabit a 2D game-like environment (office, café, classroom, or custom theme) as pixel-art avatars. Voice and video communication is **spatial and proximity-driven**: two people can only hear/see each other when their avatars are physically near each other in the virtual world, exactly as if they were standing near each other in real life. Walking away ends the conversation naturally — no explicit "leave call" action required.

This is functionally an open-source alternative to Gather.town, built to be self-hostable, themeable, and free of per-seat licensing costs.

---

## 2. Goals

1. Recreate the core "walk up, auto-connect" proximity audio/video experience with low latency (<300ms perceived lag for proximity trigger).
2. Support multiple visual themes (Office, Café, Classroom, and an "Among Us"-inspired stylized theme) without changing the underlying engine.
3. Allow camera feed to render as the avatar's "face" (circular video crop positioned at the sprite's head).
4. Support 2–~25 concurrent users per "room" in v1 without requiring paid infrastructure (mesh WebRTC is fine at this scale).
5. Be self-hostable by anyone with basic Docker/Node knowledge — no vendor lock-in.
6. Be extensible: theme packs, custom maps, and plugins should be addable without forking core logic.

## 3. Non-Goals (v1)

- Mobile native apps (v1 is responsive web only; mobile browser support is a stretch goal, not a requirement).
- Support for 100+ concurrent users in a single room (requires SFU/media server — deferred to v2, see Architecture Plan Phase 5).
- Built-in screen recording or meeting transcription.
- Enterprise SSO/SAML (basic auth only in v1).
- Native mobile camera-as-avatar-face (desktop webcam only in v1).

---

## 4. User Personas

| Persona | Description | Primary Need |
|---|---|---|
| **Remote team member** | Works from home, wants ambient "office presence" with coworkers | Casual drop-in conversations without scheduling a call |
| **Room host/admin** | Sets up the space for their team/community | Easy map/theme selection, user management, room privacy controls |
| **Casual visitor (e.g., Harshita)** | Joins a room via link/code | Zero-friction join — no install, works in browser |
| **Self-hoster** | Technical user deploying their own instance | Clear docs, Docker Compose setup, minimal external dependencies |

---

## 5. Core Concepts & Terminology

- **World/Map**: A 2D tile-based space (e.g., an office floor plan) that users navigate.
- **Theme**: A visual skin applied to a map — Office, Café, Classroom, Among-Us-style — affecting tile sprites, avatar art style, and ambient sound design.
- **Avatar**: The player's on-screen character. Has a position (x, y), a direction, a walking animation state, and optionally a live camera feed rendered at the head.
- **Proximity Radius**: The configurable distance threshold within which two avatars' mics/cameras automatically connect.
- **Zone**: A designated area on the map with special audio rules — e.g., a "Meeting Room" zone where everyone inside hears everyone else regardless of exact distance (bounded-room audio instead of pure radius audio), or a "Quiet Zone" with no audio at all.
- **Presence**: A user's real-time state — online, idle, in a call, camera on/off, mic on/off.
- **Room**: A single instance of a map that a group of users occupies together (equivalent to a "workspace" in Gather.town).

---

## 6. Functional Requirements

### 6.1 World & Map System

- FR-1.1: The system must render a 2D tile-based map using a game engine (rendering engine choice covered in Architecture Plan).
- FR-1.2: Maps must be defined in a data format (e.g., Tiled Map Editor `.json`/`.tmx` export) so non-engineers can design new layouts using the free Tiled editor.
- FR-1.3: The system must ship with at least 3 pre-built map themes at launch: **Office**, **Café**, **Classroom**.
- FR-1.4: Maps must support collision layers (walls, furniture) that block avatar movement.
- FR-1.5: Maps must support designated **Zones** (see 6.4) defined as polygon/rectangle regions with metadata (zone type: meeting-room / quiet-zone / spawn-point / private-desk).
- FR-1.6: The map must support interactive/decorative objects (whiteboards, desks, plants) — purely cosmetic in v1, extensible to interactive objects (e.g., shared whiteboard) in v2.
- FR-1.7: Each user should be able to have a "personal desk" object that only they can "own" and optionally see custom info on hover (name, status, current task — nice-to-have, not v1 blocker).

### 6.2 Avatar System

- FR-2.1: Users select or customize an avatar (color, accessory) at join time, similar to Among Us character customization.
- FR-2.2: Avatars move via keyboard (WASD/arrow keys) at a fixed walking speed with directional sprite animation (idle, walk-up/down/left/right).
- FR-2.3: Avatar position must sync to all other clients in the same room in real time (target: position updates broadcast at 10–20Hz, interpolated client-side for smoothness).
- FR-2.4: Each avatar displays the user's display name as a floating label.
- FR-2.5: When a user enables their camera, their live webcam feed is composited onto the avatar's head as a circular crop, replacing the default sprite head, updated at the video framerate.
- FR-2.6: When camera is off, the avatar shows its default pixel-art head/face.
- FR-2.7: Avatar collision with walls/furniture must be enforced client-side with server-authoritative correction to prevent obvious cheating (walking through walls) — server validates position deltas are physically plausible.

### 6.3 Proximity Audio/Video System (Core Feature)

- FR-3.1: Every user's microphone must be **muted to every other user by default** until proximity conditions are met (mirrors the exact requirement stated by the product owner: "our both mic are mute to each other, but the moment Harshita enters my vicinity her mic is enabled").
- FR-3.2: The system continuously calculates Euclidean distance between every pair of avatars in a room, at a configurable tick rate (recommend 10Hz — every 100ms).
- FR-3.3: When distance between two avatars drops below `PROXIMITY_RADIUS` (configurable per-room, default suggestion: ~2 tile-widths), a peer-to-peer audio (and video, if enabled) connection is established automatically between those two users — no manual "call" action required.
- FR-3.4: When distance exceeds `PROXIMITY_RADIUS` (+ a small hysteresis buffer to prevent flicker at the boundary), the connection's audio track is muted (not necessarily torn down — see Architecture Plan for the mute-vs-teardown tradeoff).
- FR-3.5: Optional (v1.1 nice-to-have): volume falloff — audio volume scales inversely with distance within the radius, so a user further away within range sounds quieter, mimicking real spatial audio.
- FR-3.6: This proximity rule must scale to N simultaneous pairwise connections — if 5 people are clustered together, all 5 should hear each other (full mesh among that cluster), while a 6th person standing far away hears none of them.
- FR-3.7: Users must have a manual override: a mute button (self-mute regardless of proximity) and a camera toggle button, always accessible in the UI regardless of position.
- FR-3.8: A visual indicator (e.g., a colored ring or speech-bubble icon) must appear around any avatar currently transmitting audio, so users have a visual cue of who's talking — even before/without proximity (helps users understand the state of the system).
- FR-3.9: **Zone override**: if two avatars are both inside the same designated "Meeting Room" zone, they should hear each other regardless of exact pixel distance within that zone (bounded-room behavior, not radius behavior) — this supports formal meeting rooms where people sit at varying distances around a virtual table.
- FR-3.10: "Quiet Zones" must support zero ambient proximity audio (used for library/focus areas) — optionally could route to a different behavior (e.g., text-only) in future versions.

### 6.4 Zones (Detailed)

- FR-4.1: Zone types at launch: `open-area` (default radius-based proximity), `meeting-room` (bounded, all-hear-all within the zone boundary), `quiet-zone` (no proximity audio), `spawn-point` (where users land on join).
- FR-4.2: Room admins must be able to define zones visually via the map editor (Tiled) using object layers with custom properties, or via an in-app admin tool (v1.1+).
- FR-4.3: When a user crosses into a `meeting-room` zone, their proximity behavior switches from radius-based to zone-membership-based automatically.

### 6.5 Camera & Video

- FR-5.1: Users can toggle their webcam on/off at any time via a persistent UI control.
- FR-5.2: When on, the video feed must be requested via browser `getUserMedia()` with explicit permission prompts (standard browser flow — no bypassing consent).
- FR-5.3: Live video must be cropped/masked into a circular frame and rendered at the avatar's head position, following the avatar as it moves, each frame.
- FR-5.4: Video should only be transmitted to peers within proximity (bandwidth optimization — no reason to send video to someone across the map who can't see it anyway due to camera-render-at-head design, though a "screen-follow" wide camera panel is a v2 idea, not v1).
- FR-5.5: Users must be able to see their own camera preview locally (self-view) to confirm framing before/while broadcasting.

### 6.6 Screen Sharing (v1.1 — stretch, not blocking v1 launch)

- FR-6.1: A user inside proximity or inside a meeting-room zone can share their screen; nearby users see a floating screen-share panel.
- FR-6.2: Screen share should use the same proximity-gated peer connection as audio/video.

### 6.7 Text Chat

- FR-7.1: A global room text chat (sidebar) for anyone in the room, independent of proximity.
- FR-7.2: A "nearby chat" or "whisper" mode — optional, sends text only to users currently in proximity (mirrors the voice behavior for text).
- FR-7.3: Chat messages support basic formatting and emoji; no rich media required for v1.

### 6.8 Rooms, Auth & Access Control

- FR-8.1: Each "room" is created with a unique shareable link/code, similar to a Zoom/Meet link.
- FR-8.2: Room creator becomes the admin, able to kick/mute users, change the theme/map, and set room privacy (public link vs invite-only/password).
- FR-8.3: v1 auth: lightweight — email/guest name entry is sufficient; no mandatory account creation to join a room (reduces friction, matches Gather.town's guest-join UX). Optional account system for saved avatars/preferences.
- FR-8.4: Room admin can set the `PROXIMITY_RADIUS` and toggle available zones per room.

### 6.9 Presence & Status

- FR-9.1: Each avatar shows an online/idle/away indicator (idle after N minutes of no input).
- FR-9.2: A room-wide participant list (sidebar) showing all current occupants, their mic/camera state, and a "click to jump to zone" convenience (nice-to-have).

---

## 7. UI/UX Requirements

### 7.1 Overall Visual Direction
- Top-down 2D pixel-art aesthetic, similar visual weight/scale to Among Us (chunky, colorful, slightly cartoonish avatars against detailed but flat-shaded tile environments).
- Each theme (Office/Café/Classroom) reskins the tileset and ambient color palette but keeps avatar proportions and control scheme identical, so switching themes doesn't require users to relearn anything.

### 7.2 Screens/Views Required

1. **Landing/Join Screen**
   - Enter display name, pick avatar color/style.
   - Enter room code or click an invite link.
   - Camera/mic permission pre-check (device selection dropdown) before entering the world — this avoids surprise permission prompts once inside.

2. **Main World View** (primary screen)
   - Full-canvas 2D game viewport, camera follows the user's avatar (centered, with smooth scroll).
   - **Persistent bottom toolbar**: mic toggle, camera toggle, screen-share toggle, emoji/reaction button, settings gear, leave-room button.
   - **Top-right participant list**: avatar thumbnails of everyone in the room with live mic/camera state icons.
   - **Right-side collapsible chat panel**: global + nearby chat tabs.
   - **Active-speaker indicator**: glowing ring/animation around any avatar currently transmitting audio.
   - **Minimap** (nice-to-have v1.1): small corner overview of the full map with player dots, useful for larger maps.
   - **Floating video circle over avatar heads**: when camera is on, replaces default sprite head, remains circular even while avatar is mid-walk-animation.
   - **Zone visual cues**: subtle tint/border overlay when standing inside a Meeting Room or Quiet Zone so users understand the audio behavior has changed.

3. **Settings Panel**
   - Device selection (mic/camera/speaker).
   - Avatar customization.
   - Room admin controls (if applicable): theme switch, proximity radius slider, kick/mute users, room privacy toggle.

4. **Pre-join Device Check Modal**
   - Camera preview, mic level meter, speaker test — standard video-conferencing UX pattern (mirrors Zoom/Meet's pre-join screen) so users don't enter the world with a broken mic unknowingly.

### 7.3 Interaction Details
- Movement: WASD or arrow keys; click-to-move is a nice-to-have but not required for v1.
- Proximity connection should feel instantaneous and require **zero clicks** — this is the core magic of the product and must never feel laggy or require manual "accept call" prompts.
- A brief, subtle audio cue (soft chime) may play when a proximity connection first opens, so users notice someone has walked up — configurable/mutable in settings.

---

## 8. Non-Functional Requirements

- NFR-1: **Latency** — Position sync must feel real-time; target under 150ms round-trip for movement broadcast. Proximity trigger (mute→unmute) should occur within 300ms of avatars entering range.
- NFR-2: **Browser support** — Latest 2 versions of Chrome, Firefox, Edge, Safari (WebRTC support varies slightly by browser — must be tested across all four).
- NFR-3: **Scalability (v1 target)** — Support rooms of up to ~25 concurrent users without a media server, using pairwise WebRTC mesh, understanding this has a practical ceiling (see Architecture Plan §5 for scaling path beyond this).
- NFR-4: **Self-hostability** — The entire stack must be deployable via Docker Compose on a single VPS for small teams, with clear environment-variable configuration (no hardcoded secrets).
- NFR-5: **Security/Privacy** — Media (audio/video) must never route through or be stored on the server (true P2P) unless explicitly using the optional SFU mode; no call recording without explicit opt-in feature (not in v1).
- NFR-6: **Accessibility** — Keyboard-only navigation must be possible; UI text must meet basic WCAG AA contrast; captions/text-chat provide a non-audio communication path.
- NFR-7: **Open-source readiness** — Clean repo structure, contribution guide, issue templates, and permissive dependency licenses only (no GPL-conflicting deps if MIT is chosen — see licensing note).

---

## 9. Success Metrics (for v1 milestone)

- Two users in different browser tabs/machines can join the same room, walk toward each other, and have audio auto-connect within 300ms of entering proximity, and auto-disconnect on leaving — verified via manual QA.
- A self-hoster with basic Docker knowledge can get a working instance running from `git clone` to functional room in under 30 minutes, following the README.
- At least 3 themes selectable at room-creation time.
- Room supports 10 concurrent users with stable audio/video and no perceptible movement lag.

---

## 10. Open Questions (to resolve before/during build)

1. Do we want optional account persistence (saved avatars, room history) in v1, or defer entirely to v2?
2. AGPL vs MIT license — affects whether commercial forks must stay open (see Architecture Plan licensing section for tradeoffs).
3. Do we self-host a TURN server from day one, or rely on a free/public STUN-only setup initially and accept that some users behind strict NATs may fail to connect until TURN is added?
4. Target hosting cost ceiling for the reference deployment (affects choice of managed vs self-managed signaling server).

---

*This document is intended to be handed to any engineering agent, contributor, or LLM as a complete functional specification. Pair with the accompanying `ARCHITECTURE_PLAN.md` for the technical execution roadmap.*
