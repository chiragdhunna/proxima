import { createServer, type Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import {
  SOCKET_EVENTS,
  type JoinRoomEvent,
  type MoveEvent,
  type PositionBroadcast,
  type SignalAnswer,
  type SignalIceCandidate,
  type SignalOffer,
} from '@proxima/shared';
import {
  DEFAULT_PROXIMITY_HYSTERESIS,
  DEFAULT_PROXIMITY_RADIUS,
  evaluateProximity,
  pairKey,
} from './proximity.js';

export interface UserPosition {
  x: number;
  y: number;
  direction: MoveEvent['direction'];
  isMoving: boolean;
}

export interface RealtimeServer {
  httpServer: HttpServer;
  io: Server;
  rooms: Map<string, Map<string, UserPosition>>;
  stop: () => void;
}

export function createRealtimeServer(httpServer = createServer()): RealtimeServer {
  const io = new Server(httpServer, {
    cors: { origin: true },
  });
  const rooms = new Map<string, Map<string, UserPosition>>();
  const connectedPairs = new Map<string, Set<string>>();

  const removeFromRoom = (socket: Parameters<NonNullable<Parameters<typeof io.on>[1]>>[0]) => {
    const roomId = socket.data.roomId as string | undefined;
    if (!roomId) {
      return;
    }

    const room = rooms.get(roomId);
    room?.delete(socket.id);
    const roomPairs = connectedPairs.get(roomId);
    if (roomPairs) {
      for (const key of [...roomPairs]) {
        if (key.split(':').includes(socket.id)) {
          roomPairs.delete(key);
        }
      }
    }
    if (room && room.size === 0) {
      rooms.delete(roomId);
      connectedPairs.delete(roomId);
    }
    socket.leave(roomId);
    delete socket.data.roomId;
  };

  io.on('connection', (socket) => {
    socket.on(SOCKET_EVENTS.JOIN_ROOM, ({ roomId }: JoinRoomEvent) => {
      if (!roomId || typeof roomId !== 'string') {
        return;
      }

      removeFromRoom(socket);
      socket.join(roomId);
      socket.data.roomId = roomId;
      const room = rooms.get(roomId) ?? new Map<string, UserPosition>();
      const initialPosition: UserPosition = { x: 0, y: 0, direction: 'down', isMoving: false };
      room.set(socket.id, initialPosition);
      rooms.set(roomId, room);
      connectedPairs.set(roomId, connectedPairs.get(roomId) ?? new Set<string>());
      socket.to(roomId).emit(SOCKET_EVENTS.POSITION_BROADCAST, { userId: socket.id, ...initialPosition } satisfies PositionBroadcast);
    });

    socket.on(SOCKET_EVENTS.LEAVE_ROOM, () => {
      removeFromRoom(socket);
    });

    socket.on(SOCKET_EVENTS.MOVE, (event: MoveEvent) => {
      const roomId = socket.data.roomId as string | undefined;
      if (
        !roomId ||
        event.roomId !== roomId ||
        !Number.isFinite(event.x) ||
        !Number.isFinite(event.y) ||
        !['up', 'down', 'left', 'right'].includes(event.direction)
      ) {
        return;
      }

      const position: UserPosition = {
        x: event.x,
        y: event.y,
        direction: event.direction,
        isMoving: true,
      };
      rooms.get(roomId)?.set(socket.id, position);
      const broadcast: PositionBroadcast = { userId: socket.id, ...position };
      socket.to(roomId).emit(SOCKET_EVENTS.POSITION_BROADCAST, broadcast);
    });

    socket.on(SOCKET_EVENTS.SIGNAL_OFFER, (event: SignalOffer) => {
      relaySignal(socket, event.targetPeerId, SOCKET_EVENTS.SIGNAL_OFFER, {
        ...event,
        senderPeerId: socket.id,
      });
    });

    socket.on(SOCKET_EVENTS.SIGNAL_ANSWER, (event: SignalAnswer) => {
      relaySignal(socket, event.targetPeerId, SOCKET_EVENTS.SIGNAL_ANSWER, {
        ...event,
        senderPeerId: socket.id,
      });
    });

    socket.on(SOCKET_EVENTS.SIGNAL_ICE_CANDIDATE, (event: SignalIceCandidate) => {
      relaySignal(socket, event.targetPeerId, SOCKET_EVENTS.SIGNAL_ICE_CANDIDATE, {
        ...event,
        senderPeerId: socket.id,
      });
    });

    socket.on('disconnect', () => {
      removeFromRoom(socket);
    });
  });

  function relaySignal(
    socket: Parameters<NonNullable<Parameters<typeof io.on>[1]>>[0],
    targetPeerId: string,
    eventName: string,
    payload: object,
  ): void {
    const roomId = socket.data.roomId as string | undefined;
    if (!roomId || !io.sockets.sockets.get(targetPeerId)?.rooms.has(roomId)) {
      return;
    }
    io.to(targetPeerId).emit(eventName, payload);
  }

  const proximityTimer = setInterval(() => {
    for (const [roomId, room] of rooms) {
      const roomPairs = connectedPairs.get(roomId) ?? new Set<string>();
      connectedPairs.set(roomId, roomPairs);
      const { connects, disconnects } = evaluateProximity(
        room,
        roomPairs,
        DEFAULT_PROXIMITY_RADIUS,
        DEFAULT_PROXIMITY_HYSTERESIS,
      );
      for (const { pair: [, recipientId], event } of connects) {
        io.to(recipientId).emit(SOCKET_EVENTS.PEER_SHOULD_CONNECT, event);
      }
      for (const { pair: [, recipientId], event } of disconnects) {
        io.to(recipientId).emit(SOCKET_EVENTS.PEER_SHOULD_DISCONNECT, event);
      }
    }
  }, 100);

  return {
    httpServer,
    io,
    rooms,
    stop: () => clearInterval(proximityTimer),
  };
}
