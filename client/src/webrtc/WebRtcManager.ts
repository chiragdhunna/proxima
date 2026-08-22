import type { Socket } from 'socket.io-client';
import {
  SOCKET_EVENTS,
  type PeerShouldConnect,
  type RelayedSignalAnswer,
  type RelayedSignalIceCandidate,
  type RelayedSignalOffer,
} from '@proxima/shared';

type PeerState = {
  connection: RTCPeerConnection;
  audioSender?: RTCRtpSender;
  videoSender?: RTCRtpSender;
  pendingIceCandidates: RTCIceCandidateInit[];
  audioEnabled: boolean;
  videoEnabled: boolean;
};

export type WebRtcCallbacks = {
  onStatus: (message: string) => void;
  onLocalStream: (stream: MediaStream) => void;
  onRemoteStream: (peerId: string, stream: MediaStream) => void;
};

export class WebRtcManager {
  private readonly peers = new Map<string, PeerState>();
  private localStream: MediaStream | null = null;
  private micEnabled = true;
  private cameraEnabled = false;

  constructor(private readonly socket: Socket, private readonly callbacks: WebRtcCallbacks) {
    socket.on(SOCKET_EVENTS.PEER_SHOULD_CONNECT, (event: PeerShouldConnect) => void this.connectToPeer(event.peerId));
    socket.on(SOCKET_EVENTS.PEER_SHOULD_DISCONNECT, ({ peerId }: { peerId: string }) => this.mutePeer(peerId));
    socket.on(SOCKET_EVENTS.SIGNAL_OFFER, (event: RelayedSignalOffer) => void this.receiveOffer(event));
    socket.on(SOCKET_EVENTS.SIGNAL_ANSWER, (event: RelayedSignalAnswer) => void this.receiveAnswer(event));
    socket.on(SOCKET_EVENTS.SIGNAL_ICE_CANDIDATE, (event: RelayedSignalIceCandidate) => void this.receiveIceCandidate(event));
  }

  async startAudio(): Promise<void> {
    if (this.localStream) return;
    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      this.callbacks.onLocalStream(this.localStream);
      for (const peer of this.peers.values()) {
        if (!peer.audioSender) {
          peer.audioSender = peer.connection.addTrack(this.localStream.getAudioTracks()[0], this.localStream);
        }
      }
      for (const [peerId, peer] of this.peers) await this.sendOffer(peerId, peer);
      this.callbacks.onStatus('Microphone ready');
    } catch {
      this.callbacks.onStatus('Microphone permission needed');
    }
  }

  async setCameraEnabled(enabled: boolean): Promise<boolean> {
    this.cameraEnabled = enabled;
    if (!enabled) {
      this.localStream?.getVideoTracks().forEach((track) => { track.enabled = false; });
      for (const peer of this.peers.values()) {
        peer.videoEnabled = false;
        void peer.videoSender?.replaceTrack(null);
      }
      return false;
    }

    try {
      if (!this.localStream) await this.startAudio();
      if (!this.localStream) return false;
      let videoTrack = this.localStream.getVideoTracks()[0];
      if (!videoTrack) {
        const videoStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        videoTrack = videoStream.getVideoTracks()[0];
        this.localStream.addTrack(videoTrack);
      }
      videoTrack.enabled = true;
      for (const [peerId, peer] of this.peers) {
        if (peer.videoSender) peer.videoSender.replaceTrack(videoTrack);
        else peer.videoSender = peer.connection.addTrack(videoTrack, this.localStream);
        peer.videoEnabled = true;
        await this.sendOffer(peerId, peer);
      }
      return true;
    } catch {
      this.cameraEnabled = false;
      this.callbacks.onStatus('Camera permission unavailable');
      return false;
    }
  }

  setMicEnabled(enabled: boolean): void {
    this.micEnabled = enabled;
    this.localStream?.getAudioTracks().forEach((track) => { track.enabled = enabled; });
    for (const peer of this.peers.values()) {
      peer.audioEnabled = enabled;
      void peer.audioSender?.replaceTrack(enabled ? this.localStream?.getAudioTracks()[0] ?? null : null);
    }
  }

  close(): void {
    for (const peer of this.peers.values()) peer.connection.close();
    this.peers.clear();
    this.localStream?.getTracks().forEach((track) => track.stop());
    this.localStream = null;
  }

  private async connectToPeer(peerId: string): Promise<void> {
    const peer = this.getPeer(peerId);
    peer.audioEnabled = this.micEnabled;
    peer.videoEnabled = this.cameraEnabled;
    await this.updatePeerTracks(peer);
    this.callbacks.onStatus('Nearby audio connected');
    if ((this.socket.id ?? '') < peerId && peer.connection.signalingState === 'stable') {
      await this.sendOffer(peerId, peer);
    }
  }

  private getPeer(peerId: string): PeerState {
    const existing = this.peers.get(peerId);
    if (existing) return existing;
    const connection = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    const peer: PeerState = {
      connection,
      pendingIceCandidates: [],
      audioEnabled: this.micEnabled,
      videoEnabled: this.cameraEnabled,
    };
    if (this.localStream) {
      const audioTrack = this.localStream.getAudioTracks()[0];
      if (audioTrack) peer.audioSender = connection.addTrack(audioTrack, this.localStream);
      const videoTrack = this.localStream.getVideoTracks()[0];
      if (videoTrack && this.cameraEnabled) peer.videoSender = connection.addTrack(videoTrack, this.localStream);
    }
    connection.onicecandidate = ({ candidate }) => {
      if (candidate) this.socket.emit(SOCKET_EVENTS.SIGNAL_ICE_CANDIDATE, { targetPeerId: peerId, candidate });
    };
    connection.ontrack = ({ streams: [stream] }) => this.callbacks.onRemoteStream(peerId, stream);
    this.peers.set(peerId, peer);
    return peer;
  }

  private async sendOffer(peerId: string, peer: PeerState): Promise<void> {
    if (peer.connection.signalingState !== 'stable') return;
    const offer = await peer.connection.createOffer();
    await peer.connection.setLocalDescription(offer);
    this.socket.emit(SOCKET_EVENTS.SIGNAL_OFFER, { targetPeerId: peerId, sdp: offer });
  }

  private async receiveOffer({ senderPeerId, sdp }: RelayedSignalOffer): Promise<void> {
    const peer = this.getPeer(senderPeerId);
    if (peer.connection.signalingState !== 'stable') return;
    await this.updatePeerTracks(peer);
    await peer.connection.setRemoteDescription(sdp);
    await this.flushIceCandidates(peer);
    const answer = await peer.connection.createAnswer();
    await peer.connection.setLocalDescription(answer);
    this.socket.emit(SOCKET_EVENTS.SIGNAL_ANSWER, { targetPeerId: senderPeerId, sdp: answer });
  }

  private async receiveAnswer({ senderPeerId, sdp }: RelayedSignalAnswer): Promise<void> {
    const peer = this.getPeer(senderPeerId);
    if (peer.connection.signalingState !== 'have-local-offer') return;
    await peer.connection.setRemoteDescription(sdp);
    await this.flushIceCandidates(peer);
  }

  private async receiveIceCandidate({ senderPeerId, candidate }: RelayedSignalIceCandidate): Promise<void> {
    const peer = this.getPeer(senderPeerId);
    if (!peer.connection.remoteDescription) {
      peer.pendingIceCandidates.push(candidate);
      return;
    }
    await peer.connection.addIceCandidate(candidate);
  }

  private mutePeer(peerId: string): void {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    peer.audioEnabled = false;
    peer.videoEnabled = false;
    void peer.audioSender?.replaceTrack(null);
    void peer.videoSender?.replaceTrack(null);
    this.callbacks.onStatus('Out of range: media muted');
  }

  private async updatePeerTracks(peer: PeerState): Promise<void> {
    if (!this.localStream) return;
    const audioTrack = this.localStream.getAudioTracks()[0];
    if (audioTrack) {
      if (peer.audioSender) await peer.audioSender.replaceTrack(this.micEnabled ? audioTrack : null);
      else if (this.micEnabled) peer.audioSender = peer.connection.addTrack(audioTrack, this.localStream);
    }
    const videoTrack = this.localStream.getVideoTracks()[0];
    if (videoTrack && this.cameraEnabled) {
      if (peer.videoSender) await peer.videoSender.replaceTrack(videoTrack);
      else peer.videoSender = peer.connection.addTrack(videoTrack, this.localStream);
    }
  }

  private async flushIceCandidates(peer: PeerState): Promise<void> {
    const candidates = peer.pendingIceCandidates.splice(0);
    for (const candidate of candidates) await peer.connection.addIceCandidate(candidate);
  }
}