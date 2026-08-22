import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  Bell,
  ChevronDown,
  CircleHelp,
  Headphones,
  MessageCircle,
  Mic,
  MoreHorizontal,
  Paperclip,
  Pin,
  Plus,
  Search,
  Send,
  Settings,
  Sparkles,
  Users,
  Video,
  Wifi,
  X,
} from 'lucide-react';
import { SOCKET_EVENTS, type PositionBroadcast } from '@proxima/shared';
import { WebRtcManager } from './webrtc/WebRtcManager';

type Avatar = {
  id: string;
  name: string;
  role: string;
  color: string;
  x: number;
  y: number;
  status: 'online' | 'idle';
  speaking?: boolean;
};

const ROOM_ID = 'studio-07';
const STARTING_AVATAR: Avatar = {
  id: 'local',
  name: 'You',
  role: 'Product design',
  color: '#ef6d61',
  x: 47,
  y: 52,
  status: 'online',
};

const INITIAL_AVATARS: Avatar[] = [
  { id: 'maya', name: 'Maya Chen', role: 'Research', color: '#f2b84b', x: 31, y: 26, status: 'online', speaking: true },
  { id: 'jon', name: 'Jon Bell', role: 'Engineering', color: '#5b93d3', x: 68, y: 32, status: 'online' },
  { id: 'nora', name: 'Nora Singh', role: 'Content', color: '#9c7bd7', x: 75, y: 67, status: 'idle' },
];

const messages = [
  { author: 'Maya Chen', text: 'The quiet room is free if anyone needs a focus block.', time: '10:18' },
  { author: 'Jon Bell', text: 'I left the latest prototype on the whiteboard.', time: '10:21' },
];

function App() {
  const socketRef = useRef<Socket | null>(null);
  const webrtcRef = useRef<WebRtcManager | null>(null);
  const [localAvatar, setLocalAvatar] = useState(STARTING_AVATAR);
  const [remoteAvatars, setRemoteAvatars] = useState<Avatar[]>(INITIAL_AVATARS);
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(false);
  const [chatOpen, setChatOpen] = useState(true);
  const [message, setMessage] = useState('');
  const [connectionLabel, setConnectionLabel] = useState('Room synced');
  const [sentMessages, setSentMessages] = useState(messages);
  const [remoteStreams, setRemoteStreams] = useState<Array<{ peerId: string; stream: MediaStream }>>([]);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);

  useEffect(() => {
    const socket = io(import.meta.env.VITE_REALTIME_URL ?? 'http://localhost:3001', { autoConnect: true });
    socketRef.current = socket;
    const webrtc = new WebRtcManager(socket, {
      onStatus: setConnectionLabel,
      onLocalStream: setLocalStream,
      onRemoteStream: (peerId, stream) => {
        setRemoteStreams((current) => current.some((item) => item.peerId === peerId)
          ? current.map((item) => item.peerId === peerId ? { peerId, stream } : item)
          : [...current, { peerId, stream }]);
      },
    });
    webrtcRef.current = webrtc;
    socket.on('connect', () => {
      setConnectionLabel('Room synced');
      socket.emit('join-room', { roomId: ROOM_ID });
      emitPosition(socket, localAvatar);
      void webrtc.startAudio();
    });
    socket.on('disconnect', () => setConnectionLabel('Reconnecting...'));
    socket.on(SOCKET_EVENTS.POSITION_BROADCAST, (position: PositionBroadcast) => {
      setRemoteAvatars((current) => current.some((avatar) => avatar.id === position.userId)
        ? current.map((avatar) => avatar.id === position.userId ? { ...avatar, x: position.x, y: position.y } : avatar)
        : [...current, { id: position.userId, name: `Guest ${position.userId.slice(0, 4)}`, role: 'Guest', color: '#5b93d3', x: position.x, y: position.y, status: 'online' }]);
    });
    return () => {
      webrtc.close();
      socket.disconnect();
    };
    // The socket should be created once for the room session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((event.target as HTMLElement).tagName)) return;
      const step = event.shiftKey ? 2 : 1;
      const direction = event.key.toLowerCase();
      if (!['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(direction)) return;
      event.preventDefault();
      setLocalAvatar((avatar) => {
        const next = { ...avatar };
        if (direction === 'w' || direction === 'arrowup') next.y = Math.max(12, next.y - step);
        if (direction === 's' || direction === 'arrowdown') next.y = Math.min(84, next.y + step);
        if (direction === 'a' || direction === 'arrowleft') next.x = Math.max(10, next.x - step);
        if (direction === 'd' || direction === 'arrowright') next.x = Math.min(88, next.x + step);
        emitPosition(socketRef.current, next);
        return next;
      });
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  function sendMessage(event: React.FormEvent) {
    event.preventDefault();
    if (!message.trim()) return;
    setSentMessages((current) => [...current, { author: 'You', text: message.trim(), time: 'now' }]);
    setMessage('');
  }

  function toggleMic() {
    setMicOn((enabled) => {
      const next = !enabled;
      webrtcRef.current?.setMicEnabled(next);
      return next;
    });
  }

  async function toggleCamera() {
    const enabled = await webrtcRef.current?.setCameraEnabled(!cameraOn);
    setCameraOn(enabled ?? false);
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-lockup"><span className="brand-mark">P</span><span>proxima</span></div>
        <div className="room-switcher"><span className="room-dot" /> Studio 07 <ChevronDown size={14} /></div>
        <div className="top-actions">
          <span className="sync-state"><Wifi size={14} /> {connectionLabel}</span>
          <button className="icon-button" aria-label="Notifications"><Bell size={18} /></button>
          <button className="avatar-menu" aria-label="Open profile"><span className="mini-avatar" style={{ background: localAvatar.color }}>Y</span><ChevronDown size={14} /></button>
        </div>
      </header>

      <div className="workspace-layout">
        <aside className="left-rail">
          <button className="rail-button active" aria-label="Workspace"><Sparkles size={19} /><span>Space</span></button>
          <button className="rail-button" aria-label="People"><Users size={19} /><span>People</span><b>4</b></button>
          <button className="rail-button" aria-label="Messages" onClick={() => setChatOpen((open) => !open)}><MessageCircle size={19} /><span>Chat</span></button>
          <div className="rail-spacer" />
          <button className="rail-button" aria-label="Help"><CircleHelp size={19} /><span>Help</span></button>
          <button className="rail-button" aria-label="Settings"><Settings size={19} /><span>Settings</span></button>
        </aside>

        <section className="world-column">
          <div className="world-toolbar">
            <div><p className="eyebrow">Tuesday, Aug 20</p><h1>Studio 07</h1></div>
            <div className="world-tools"><button className="tool-button"><Search size={16} /> Find a teammate</button><button className="tool-icon" aria-label="More options"><MoreHorizontal size={19} /></button></div>
          </div>
          <div className="world-stage" aria-label="Studio 07 virtual workspace">
            <div className="stage-grid" />
            <div className="room-label lounge-label"><span /> LOUNGE</div>
            <div className="room-label focus-label"><span /> FOCUS ROOM</div>
            <div className="room-label table-label"><span /> COMMON TABLE</div>
            <div className="rug rug-one" /><div className="rug rug-two" />
            <div className="plant plant-one">✦</div><div className="plant plant-two">✦</div>
            <div className="desk desk-one"><i /><i /><i /></div><div className="desk desk-two"><i /><i /><i /></div>
            {remoteAvatars.map((avatar) => <AvatarToken key={avatar.id} avatar={avatar} stream={remoteStreams.find((item) => item.peerId === avatar.id)?.stream} />)}
            <AvatarToken avatar={localAvatar} local stream={localStream ?? undefined} />
            {remoteStreams.map(({ peerId, stream }) => <RemoteMedia key={peerId} peerId={peerId} stream={stream} />)}
            <div className="map-controls"><button aria-label="Zoom out">−</button><span>100%</span><button aria-label="Zoom in">+</button></div>
            <div className="stage-hint"><span className="key-chip">W</span><span className="key-chip">A</span><span className="key-chip">S</span><span className="key-chip">D</span><span>to move around</span></div>
          </div>
          <div className="control-dock">
            <button className={`dock-button ${micOn ? '' : 'off'}`} onClick={toggleMic} aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}><Mic size={19} /><span>{micOn ? 'Mute' : 'Unmute'}</span></button>
            <button className={`dock-button ${cameraOn ? 'selected' : ''}`} onClick={() => void toggleCamera()} aria-label="Toggle camera"><Video size={19} /><span>Camera</span></button>
            <button className="dock-button" aria-label="Listen to nearby audio"><Headphones size={19} /><span>Nearby</span></button>
            <div className="dock-divider" />
            <button className="dock-button leave" aria-label="Leave room"><X size={19} /><span>Leave</span></button>
          </div>
        </section>

        {chatOpen && <aside className="chat-panel">
          <div className="panel-heading"><div><p className="eyebrow">Room conversation</p><h2>Studio chat</h2></div><button className="icon-button" onClick={() => setChatOpen(false)} aria-label="Close chat"><X size={17} /></button></div>
          <div className="chat-tabs"><button className="chat-tab active">Everyone <span>4</span></button><button className="chat-tab">Nearby</button></div>
          <div className="messages">{sentMessages.map((item, index) => <div className="message" key={`${item.time}-${index}`}><div className="message-meta"><span className="message-avatar" style={{ background: index % 2 ? '#5b93d3' : '#f2b84b' }}>{item.author[0]}</span><strong>{item.author}</strong><time>{item.time}</time></div><p>{item.text}</p></div>)}</div>
          <form className="composer" onSubmit={sendMessage}><input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Message the room..." aria-label="Message the room" /><button type="button" aria-label="Attach file"><Paperclip size={17} /></button><button type="submit" aria-label="Send message"><Send size={17} /></button></form>
        </aside>}
      </div>
    </main>
  );
}

function AvatarToken({ avatar, local = false, stream }: { avatar: Avatar; local?: boolean; stream?: MediaStream }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = stream ?? null;
      if (stream) videoRef.current.play().catch(() => undefined);
    }
  }, [stream]);
  return <div className={`avatar-token ${local ? 'local' : ''} ${avatar.speaking ? 'speaking' : ''}`} style={{ left: `${avatar.x}%`, top: `${avatar.y}%` }}><div className="avatar-shadow" /><div className="avatar-body" style={{ background: avatar.color }}><span className="avatar-face">{local ? 'Y' : avatar.name[0]}</span>{stream?.getVideoTracks().length ? <video className="avatar-video" ref={videoRef} autoPlay playsInline muted={local} /> : null}</div><div className="avatar-name"><span className={`presence ${avatar.status}`} />{avatar.name}</div>{avatar.speaking && <span className="speaking-wave">)))</span>}</div>;
}

function RemoteMedia({ stream }: { peerId: string; stream: MediaStream }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.srcObject = stream;
      audioRef.current.play().catch(() => undefined);
    }
    if (videoRef.current) videoRef.current.srcObject = stream;
  }, [stream]);
  return <div className="remote-media"><audio ref={audioRef} autoPlay /><video ref={videoRef} autoPlay playsInline muted /></div>;
}

function emitPosition(socket: Socket | null, avatar: Avatar) {
  socket?.emit(SOCKET_EVENTS.MOVE, { roomId: ROOM_ID, x: avatar.x, y: avatar.y, direction: 'down' });
}

export default App;