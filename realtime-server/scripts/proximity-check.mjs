import assert from 'node:assert/strict';
import { evaluateProximity } from '../dist/proximity.js';

const positions = new Map([
  ['alice', { x: 0, y: 0 }],
  ['bob', { x: 100, y: 0 }],
]);
const connectedPairs = new Set();

let result = evaluateProximity(positions, connectedPairs, 150, 30);
assert.equal(result.connects.length, 2);
assert.equal(result.disconnects.length, 0);

positions.get('bob').x = 160;
result = evaluateProximity(positions, connectedPairs, 150, 30);
assert.equal(result.connects.length, 0);
assert.equal(result.disconnects.length, 0);

positions.get('bob').x = 181;
result = evaluateProximity(positions, connectedPairs, 150, 30);
assert.equal(result.connects.length, 0);
assert.equal(result.disconnects.length, 2);
assert.equal(connectedPairs.size, 0);

console.log('Proximity hysteresis check passed');