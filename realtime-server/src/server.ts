import { createServer, type Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import {
  SOCKET_EVENTS,
  type JoinRoomEvent,
  type MoveEvent,
  type PositionBroadcast,
} from '@proxima/shared';

interface UserPosition {
  x: number;
  y: number;
  direction: MoveEvent['direction'];
  isMoving: boolean;
}

export interface RealtimeServer {
  httpServer: HttpServer;
  io: Server;
  rooms: Map<string, Map<string, UserPosition>>;
}

export function createRealtimeServer(httpServer = createServer()): RealtimeServer {
  const io = new Server(httpServer, {
    cors: { origin: true },
  });
  const rooms = new Map<string, Map<string, UserPosition>>();

  const removeFromRoom = (socket: Parameters<NonNullable<Parameters<typeof io.on>[1]>>[0]) => {
    const roomId = socket.data.roomId as string | undefined;
    if (!roomId) {
      return;
    }

    const room = rooms.get(roomId);
    room?.delete(socket.id);
    if (room && room.size === 0) {
      rooms.delete(roomId);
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
      room.set(socket.id, { x: 0, y: 0, direction: 'down', isMoving: false });
      rooms.set(roomId, room);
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

    socket.on('disconnect', () => {
      removeFromRoom(socket);
    });
  });

  return { httpServer, io, rooms };
}
