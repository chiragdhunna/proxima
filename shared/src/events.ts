// ---- Position sync ----
export interface MoveEvent {
  roomId: string;
  x: number;
  y: number;
  direction: 'up' | 'down' | 'left' | 'right';
}

export interface JoinRoomEvent {
  roomId: string;
  profile?: UserProfile;
}

export interface UserProfile {
  displayName: string;
  role: string;
  color: string;
  skin: 'explorer' | 'builder' | 'astronaut' | 'scientist' | 'ranger';
}

export interface RoomParticipant extends UserProfile {
  userId: string;
  x: number;
  y: number;
  micOn: boolean;
  cameraOn: boolean;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  userId: string;
  author: string;
  text: string;
  createdAt: string;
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
  peerId: string;
  reason: 'radius' | 'zone';
  zoneId?: string;
}

export interface PeerShouldDisconnect {
  peerId: string;
}

// ---- WebRTC signaling relay (client -> server -> target client) ----
export interface SignalOffer {
  targetPeerId: string;
  sdp: RTCSessionDescriptionInit;
}

export interface RelayedSignalOffer extends SignalOffer {
  senderPeerId: string;
}

export interface SignalAnswer {
  targetPeerId: string;
  sdp: RTCSessionDescriptionInit;
}

export interface RelayedSignalAnswer extends SignalAnswer {
  senderPeerId: string;
}

export interface SignalIceCandidate {
  targetPeerId: string;
  candidate: RTCIceCandidateInit;
}

export interface RelayedSignalIceCandidate extends SignalIceCandidate {
  senderPeerId: string;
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
  proximityRadius: number;
  proximityHysteresis: number;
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
  JOIN_ROOM: 'join-room',
  LEAVE_ROOM: 'leave-room',
  ROOM_STATE: 'room-state',
  CHAT_MESSAGE: 'chat-message',
  CHAT_MESSAGE_RECEIVED: 'chat-message-received',
  MEDIA_STATE: 'media-state',
  MOVE: 'move',
  POSITION_BROADCAST: 'position-broadcast',
  PEER_SHOULD_CONNECT: 'peer-should-connect',
  PEER_SHOULD_DISCONNECT: 'peer-should-disconnect',
  SIGNAL_OFFER: 'signal-offer',
  SIGNAL_ANSWER: 'signal-answer',
  SIGNAL_ICE_CANDIDATE: 'signal-ice-candidate',
  PRESENCE_UPDATE: 'presence-update',
} as const;