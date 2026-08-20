import type { PeerShouldConnect, PeerShouldDisconnect } from '@proxima/shared';

export interface ProximityPosition {
  x: number;
  y: number;
}

export interface ProximityPairEvents {
  connects: Array<{ pair: [string, string]; event: PeerShouldConnect }>;
  disconnects: Array<{ pair: [string, string]; event: PeerShouldDisconnect }>;
}

export const DEFAULT_PROXIMITY_RADIUS = 150;
export const DEFAULT_PROXIMITY_HYSTERESIS = 30;

export function pairKey(firstUserId: string, secondUserId: string): string {
  return [firstUserId, secondUserId].sort().join(':');
}

export function evaluateProximity(
  positions: Map<string, ProximityPosition>,
  connectedPairs: Set<string>,
  radius = DEFAULT_PROXIMITY_RADIUS,
  hysteresis = DEFAULT_PROXIMITY_HYSTERESIS,
): ProximityPairEvents {
  const connects: ProximityPairEvents['connects'] = [];
  const disconnects: ProximityPairEvents['disconnects'] = [];
  const users = [...positions.entries()];
  const disconnectRadius = radius + hysteresis;

  for (let firstIndex = 0; firstIndex < users.length; firstIndex += 1) {
    const [firstUserId, firstPosition] = users[firstIndex];
    for (let secondIndex = firstIndex + 1; secondIndex < users.length; secondIndex += 1) {
      const [secondUserId, secondPosition] = users[secondIndex];
      const distance = Math.hypot(
        firstPosition.x - secondPosition.x,
        firstPosition.y - secondPosition.y,
      );
      const key = pairKey(firstUserId, secondUserId);
      const isConnected = connectedPairs.has(key);

      if (!isConnected && distance < radius) {
        connectedPairs.add(key);
        connects.push({
          pair: [firstUserId, secondUserId],
          event: { peerId: secondUserId, reason: 'radius' },
        });
        connects.push({
          pair: [secondUserId, firstUserId],
          event: { peerId: firstUserId, reason: 'radius' },
        });
      } else if (isConnected && distance > disconnectRadius) {
        connectedPairs.delete(key);
        disconnects.push({
          pair: [firstUserId, secondUserId],
          event: { peerId: secondUserId },
        });
        disconnects.push({
          pair: [secondUserId, firstUserId],
          event: { peerId: firstUserId },
        });
      }
    }
  }

  return { connects, disconnects };
}