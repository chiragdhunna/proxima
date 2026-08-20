const socket = io();
const roomId = 'audio-spike';
const avatar = document.querySelector('#avatar');
const arena = document.querySelector('#arena');
const status = document.querySelector('#status');
const micButton = document.querySelector('#mic');
const peers = new Map();
let localStream;
let micEnabled = true;

async function start() {
  localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  socket.emit('join-room', { roomId });
  sendPosition();
  status.textContent = 'Ready. Drag the square near the other browser tab.';
}

socket.on('connect', start);

socket.on('peer-should-connect', async ({ peerId }) => {
  const peer = getPeer(peerId);
  peer.audioTrack.enabled = micEnabled;
  status.textContent = 'In range: audio connected.';
  if (socket.id < peerId) {
    const offer = await peer.connection.createOffer();
    await peer.connection.setLocalDescription(offer);
    socket.emit('signal-offer', { targetPeerId: peerId, sdp: offer });
  }
});

socket.on('signal-offer', async ({ senderPeerId, sdp }) => {
  const peer = getPeer(senderPeerId);
  await peer.connection.setRemoteDescription(sdp);
  const answer = await peer.connection.createAnswer();
  await peer.connection.setLocalDescription(answer);
  socket.emit('signal-answer', { targetPeerId: senderPeerId, sdp: answer });
});

socket.on('signal-answer', async ({ senderPeerId, sdp }) => {
  await getPeer(senderPeerId).connection.setRemoteDescription(sdp);
});

socket.on('signal-ice-candidate', async ({ senderPeerId, candidate }) => {
  await getPeer(senderPeerId).connection.addIceCandidate(candidate);
});

socket.on('peer-should-disconnect', ({ peerId }) => {
  const peer = peers.get(peerId);
  if (peer) {
    peer.audioTrack.enabled = false;
    status.textContent = 'Out of range: audio muted.';
  }
});

function getPeer(peerId) {
  if (peers.has(peerId)) return peers.get(peerId);
  const connection = new RTCPeerConnection({
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
  });
  const audioTrack = localStream.getAudioTracks()[0];
  connection.addTrack(audioTrack, localStream);
  connection.onicecandidate = ({ candidate }) => {
    if (candidate) socket.emit('signal-ice-candidate', { targetPeerId: peerId, candidate });
  };
  connection.ontrack = ({ streams: [stream] }) => {
    const audio = document.createElement('audio');
    audio.autoplay = true;
    audio.srcObject = stream;
    audio.dataset.peerId = peerId;
    document.querySelector('#audio').append(audio);
  };
  const peer = { connection, audioTrack };
  peers.set(peerId, peer);
  return peer;
}

function sendPosition() {
  socket.emit('move', {
    roomId,
    x: avatar.offsetLeft,
    y: avatar.offsetTop,
    direction: 'down',
  });
}

let dragging = false;
avatar.addEventListener('pointerdown', (event) => {
  dragging = true;
  avatar.setPointerCapture(event.pointerId);
});
avatar.addEventListener('pointermove', (event) => {
  if (!dragging) return;
  const bounds = arena.getBoundingClientRect();
  avatar.style.left = `${Math.max(0, Math.min(bounds.width - avatar.offsetWidth, event.clientX - bounds.left - 24))}px`;
  avatar.style.top = `${Math.max(0, Math.min(bounds.height - avatar.offsetHeight, event.clientY - bounds.top - 24))}px`;
  sendPosition();
});
avatar.addEventListener('pointerup', () => { dragging = false; });

micButton.addEventListener('click', () => {
  micEnabled = !micEnabled;
  for (const peer of peers.values()) peer.audioTrack.enabled = micEnabled;
  micButton.textContent = micEnabled ? 'Mute microphone' : 'Unmute microphone';
});