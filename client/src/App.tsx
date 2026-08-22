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
import { SOCKET_EVENTS, type ChatMessage, type PositionBroadcast, type RoomParticipant, type UserProfile } from '@proxima/shared';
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
  skin?: 'explorer' | 'builder' | 'astronaut' | 'scientist' | 'ranger';
};

type Theme = {
  id: string;
  name: string;
  subtitle: string;
  icon: string;
  accent: string;
};

const THEMES: Theme[] = [
  { id: 'office', name: 'Studio office', subtitle: 'Desks, plants, and focus rooms', icon: '▦', accent: '#ef6d61' },
  { id: 'cafe', name: 'Corner cafe', subtitle: 'Coffee, chatter, and soft light', icon: '☕', accent: '#d88b58' },
  { id: 'school', name: 'Open school', subtitle: 'Classrooms and a common quad', icon: '▤', accent: '#5b93d3' },
  { id: 'playground', name: 'Playground', subtitle: 'A little room to roam', icon: '✦', accent: '#68a66f' },
  { id: 'rooftop', name: 'Rooftop garden', subtitle: 'Fresh air above the city', icon: '☼', accent: '#8c78c4' },
  { id: 'library', name: 'Quiet library', subtitle: 'Deep work, zero distractions', icon: '▥', accent: '#c39a51' },
];

const AVATAR_PRESETS = [
  { skin: 'explorer' as const, name: 'Explorer', color: '#ef6d61', detail: 'Red hoodie' },
  { skin: 'builder' as const, name: 'Builder', color: '#f2b84b', detail: 'Gold jacket' },
  { skin: 'astronaut' as const, name: 'Astronaut', color: '#5b93d3', detail: 'Sky suit' },
  { skin: 'scientist' as const, name: 'Scientist', color: '#9c7bd7', detail: 'Violet coat' },
  { skin: 'ranger' as const, name: 'Ranger', color: '#68a66f', detail: 'Green vest' },
];

function AuthScreen({ onComplete }: { onComplete: (profile: UserProfile, token: string) => void }) {
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [selectedSkin, setSelectedSkin] = useState(AVATAR_PRESETS[0]);
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [error, setError] = useState('');
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    try {
      const response = await fetch(`${API_URL}/api/auth/${mode}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, profile: { displayName: name.trim(), role: role.trim() || 'Team member', color: selectedSkin.color, skin: selectedSkin.skin } }) });
      const result = await response.json() as { error?: string; profile?: UserProfile; token?: string };
      if (!response.ok || !result.profile || !result.token) throw new Error(result.error || 'Unable to authenticate.');
      onComplete(result.profile, result.token);
    } catch (submissionError) {
      setError(submissionError instanceof Error ? submissionError.message : 'Unable to authenticate.');
    }
  }
  return <main className="auth-shell"><div className="auth-card"><div className="brand-lockup"><span className="brand-mark">P</span><span>proxima</span></div><p className="eyebrow">A shared place to work</p><h1>{mode === 'register' ? 'Make a little room.' : 'Welcome back.'}</h1><p className="auth-copy">Create your profile, then invite your people into the same room.</p><div className="auth-tabs"><button className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>Register</button><button className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>Log in</button></div><form onSubmit={submit}><label>Email<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" autoFocus required /></label><label>Password<input type="password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" required /></label>{mode === 'register' && <><label>Name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Your display name" required /></label><label>Role <span>optional</span><input value={role} onChange={(event) => setRole(event.target.value)} placeholder="Design, engineering, research..." /></label><fieldset><legend>Choose your character</legend><div className="auth-avatar-row">{AVATAR_PRESETS.map((preset) => <button type="button" className={preset.skin === selectedSkin.skin ? 'selected' : ''} key={preset.skin} onClick={() => setSelectedSkin(preset)}><span className="avatar-preview" style={{ background: preset.color }}><i /></span><small>{preset.name}</small></button>)}</div></fieldset></>}{error && <p className="auth-error">{error}</p>}<button className="auth-submit" type="submit">{mode === 'register' ? 'Enter workspace' : 'Continue to workspace'} <span>→</span></button></form><p className="auth-note">Passwords are stored as secure hashes by the Proxima API.</p></div></main>;
}

const ROOM_ID = new URLSearchParams(window.location.search).get('room') ?? 'studio-07';
const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3002';
const STARTING_AVATAR: Avatar = {
  id: 'local',
  name: 'You',
  role: 'Product design',
  color: '#ef6d61',
  skin: 'explorer',
  x: 47,
  y: 52,
  status: 'online',
};

function App() {
  const socketRef = useRef<Socket | null>(null);
  const webrtcRef = useRef<WebRtcManager | null>(null);
  const [localAvatar, setLocalAvatar] = useState(STARTING_AVATAR);
  const [remoteAvatars, setRemoteAvatars] = useState<Avatar[]>([]);
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(false);
  const [chatOpen, setChatOpen] = useState(true);
  const [message, setMessage] = useState('');
  const [connectionLabel, setConnectionLabel] = useState('Room synced');
  const [sentMessages, setSentMessages] = useState<ChatMessage[]>([]);
  const [remoteStreams, setRemoteStreams] = useState<Array<{ peerId: string; stream: MediaStream }>>([]);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [theme, setTheme] = useState(THEMES[0]);
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(() => {
    const saved = localStorage.getItem('proxima-profile');
    return saved && localStorage.getItem('proxima-token') ? JSON.parse(saved) as UserProfile : null;
  });

  useEffect(() => {
    if (profile) setLocalAvatar((avatar) => ({ ...avatar, name: profile.displayName, role: profile.role, color: profile.color, skin: profile.skin }));
  }, [profile]);

  if (!profile) return <AuthScreen onComplete={(nextProfile, token) => { localStorage.setItem('proxima-profile', JSON.stringify(nextProfile)); localStorage.setItem('proxima-token', token); setProfile(nextProfile); }} />;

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
      socket.emit(SOCKET_EVENTS.JOIN_ROOM, { roomId: ROOM_ID, profile });
      emitPosition(socket, localAvatar);
      void webrtc.startAudio();
    });
    socket.on('disconnect', () => setConnectionLabel('Reconnecting...'));
    socket.on(SOCKET_EVENTS.ROOM_STATE, (state: RoomParticipant[]) => {
      setRemoteAvatars(state.filter((participant) => participant.userId !== socket.id).map((participant) => ({ id: participant.userId, name: participant.displayName, role: participant.role, color: participant.color, skin: participant.skin, x: participant.x, y: participant.y, status: 'online' })));
    });
    socket.on(SOCKET_EVENTS.CHAT_MESSAGE_RECEIVED, (chatMessage: ChatMessage) => setSentMessages((current) => [...current, chatMessage]));
    socket.on(SOCKET_EVENTS.POSITION_BROADCAST, (position: PositionBroadcast) => {
      setRemoteAvatars((current) => current.some((avatar) => avatar.id === position.userId)
        ? current.map((avatar) => avatar.id === position.userId ? { ...avatar, x: position.x, y: position.y } : avatar)
        : [...current, { id: position.userId, name: `Guest ${position.userId.slice(0, 4)}`, role: 'Guest', color: '#5b93d3', skin: 'explorer', x: position.x, y: position.y, status: 'online' }]);
    });
    return () => {
      webrtc.close();
      socket.disconnect();
    };
    // The socket should be created once for the room session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile]);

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
    socketRef.current?.emit(SOCKET_EVENTS.CHAT_MESSAGE, { text: message.trim() });
    setMessage('');
  }

  function toggleMic() {
    setMicOn((enabled) => {
      const next = !enabled;
      webrtcRef.current?.setMicEnabled(next);
      socketRef.current?.emit(SOCKET_EVENTS.MEDIA_STATE, { micOn: next, cameraOn });
      return next;
    });
  }

  async function toggleCamera() {
    const enabled = await webrtcRef.current?.setCameraEnabled(!cameraOn);
    setCameraOn(enabled ?? false);
    socketRef.current?.emit(SOCKET_EVENTS.MEDIA_STATE, { micOn, cameraOn: enabled ?? false });
  }

  return (
    <main className={`app-shell theme-${theme.id}`}>
      <header className="topbar">
        <div className="brand-lockup"><span className="brand-mark">P</span><span>proxima</span></div>
        <div className="room-switcher"><span className="room-dot" /> Studio 07 <ChevronDown size={14} /></div>
        <div className="top-actions">
          <span className="sync-state"><Wifi size={14} /> {connectionLabel}</span>
          <button className="icon-button" aria-label="Notifications"><Bell size={18} /></button>
          <button className="avatar-menu" aria-label="Open profile" onClick={() => setAvatarPickerOpen((open) => !open)}><span className="mini-avatar" style={{ background: localAvatar.color }}>Y</span><ChevronDown size={14} /></button>
        </div>
      </header>

      <div className="workspace-layout">
        <aside className="left-rail">
          <button className="rail-button active" aria-label="Workspace"><Sparkles size={19} /><span>Space</span></button>
          <button className="rail-button" aria-label="People"><Users size={19} /><span>People</span><b>{remoteAvatars.length + 1}</b></button>
          <button className="rail-button" aria-label="Messages" onClick={() => setChatOpen((open) => !open)}><MessageCircle size={19} /><span>Chat</span></button>
          <div className="rail-spacer" />
          <button className="rail-button" aria-label="Help"><CircleHelp size={19} /><span>Help</span></button>
          <button className="rail-button" aria-label="Settings"><Settings size={19} /><span>Settings</span></button>
        </aside>

        <section className="world-column">
          <div className="world-toolbar">
            <div><p className="eyebrow">Tuesday, Aug 20</p><h1>Studio 07</h1></div>
            <div className="world-tools"><button className="tool-button" onClick={() => setThemePickerOpen((open) => !open)}><span className="theme-swatch" style={{ background: theme.accent }} /> {theme.name} <ChevronDown size={14} /></button><button className="tool-button share-button" onClick={() => void navigator.clipboard?.writeText(`${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(ROOM_ID)}`)}><Pin size={15} /> Copy invite link</button><button className="tool-icon" aria-label="Find a teammate"><Search size={18} /></button><button className="tool-icon" aria-label="More options"><MoreHorizontal size={19} /></button></div>
          </div>
          {themePickerOpen && <ThemePicker theme={theme} onSelect={(nextTheme) => { setTheme(nextTheme); setThemePickerOpen(false); }} />}
          {avatarPickerOpen && <AvatarPicker selected={localAvatar.skin ?? 'explorer'} onSelect={(preset) => { setLocalAvatar((avatar) => ({ ...avatar, color: preset.color, skin: preset.skin })); setAvatarPickerOpen(false); }} />}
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
          <div className="chat-tabs"><button className="chat-tab active">Everyone <span>{remoteAvatars.length + 1}</span></button><button className="chat-tab">Nearby</button></div>
          <div className="messages">{sentMessages.map((item, index) => <div className="message" key={item.id}><div className="message-meta"><span className="message-avatar" style={{ background: index % 2 ? '#5b93d3' : '#f2b84b' }}>{item.author[0]}</span><strong>{item.author}</strong><time>{new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></div><p>{item.text}</p></div>)}</div>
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
  return <div className={`avatar-token ${local ? 'local' : ''} ${avatar.speaking ? 'speaking' : ''} skin-${avatar.skin ?? 'explorer'}`} style={{ left: `${avatar.x}%`, top: `${avatar.y}%` }}><div className="avatar-shadow" /><div className="avatar-body" style={{ background: avatar.color }}><span className="avatar-face">{local ? 'Y' : avatar.name[0]}</span>{stream?.getVideoTracks().length ? <video className="avatar-video" ref={videoRef} autoPlay playsInline muted={local} /> : null}</div><div className="avatar-name"><span className={`presence ${avatar.status}`} />{avatar.name}</div>{avatar.speaking && <span className="speaking-wave">)))</span>}</div>;
}

function ThemePicker({ theme, onSelect }: { theme: Theme; onSelect: (theme: Theme) => void }) {
  return <div className="selection-popover theme-picker"><div className="popover-heading"><div><p className="eyebrow">Change environment</p><strong>Pick a world</strong></div><span className="popover-count">{THEMES.length} themes</span></div><div className="theme-grid">{THEMES.map((option) => <button className={`theme-option ${option.id === theme.id ? 'selected' : ''}`} key={option.id} onClick={() => onSelect(option)}><span className="theme-icon" style={{ color: option.accent }}>{option.icon}</span><span><strong>{option.name}</strong><small>{option.subtitle}</small></span>{option.id === theme.id && <span className="checkmark">✓</span>}</button>)}</div></div>;
}

function AvatarPicker({ selected, onSelect }: { selected: string; onSelect: (preset: typeof AVATAR_PRESETS[number]) => void }) {
  return <div className="selection-popover avatar-picker"><div className="popover-heading"><div><p className="eyebrow">Your character</p><strong>Choose a skin</strong></div><span className="popover-count">Blocky set</span></div><div className="avatar-grid">{AVATAR_PRESETS.map((preset) => <button className={`avatar-option ${preset.skin === selected ? 'selected' : ''}`} key={preset.skin} onClick={() => onSelect(preset)}><span className={`avatar-preview skin-${preset.skin}`} style={{ background: preset.color }}><i /></span><strong>{preset.name}</strong><small>{preset.detail}</small></button>)}</div></div>;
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