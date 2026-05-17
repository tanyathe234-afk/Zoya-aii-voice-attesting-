import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Mic, MicOff, Power, Globe, Zap, Heart, MessageCircle, LogIn, LogOut, User as UserIcon, Edit2, Check, X } from 'lucide-react';
import { AudioStreamer } from '../lib/audio-streamer';
import { cn } from '../lib/utils';
import { auth, signIn, logout, getUserProfile, createUserProfile, addMemory, updatePreferences, UserProfile } from '../lib/firebase';
import { onAuthStateChanged, User } from 'firebase/auth';

type SessionState = 'disconnected' | 'connecting' | 'idle' | 'listening' | 'speaking' | 'error';

export default function ZoyaUI() {
  const [state, setState] = useState<SessionState>('disconnected');
  const [error, setError] = useState<string | null>(null);
  const [lastTool, setLastTool] = useState<{ name: string, args: any } | null>(null);
  const [sessionStartTime, setSessionStartTime] = useState<number | null>(null);
  const [duration, setDuration] = useState('00:00');
  
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isSyncing, setIsSyncing] = useState(true);
  const [isEditingNickname, setIsEditingNickname] = useState(false);
  const [newNickname, setNewNickname] = useState('');
  
  const wsRef = useRef<WebSocket | null>(null);
  const audioStreamerRef = useRef<AudioStreamer | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        let p = await getUserProfile(firebaseUser.uid);
        if (!p) {
          p = await createUserProfile(firebaseUser);
        }
        setProfile(p);
      } else {
        setProfile(null);
      }
      setIsSyncing(false);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    let interval: any;
    if (state !== 'disconnected' && sessionStartTime) {
      interval = setInterval(() => {
        const diff = Math.floor((Date.now() - sessionStartTime) / 1000);
        const mins = Math.floor(diff / 60).toString().padStart(2, '0');
        const secs = (diff % 60).toString().padStart(2, '0');
        setDuration(`${mins}:${secs}`);
      }, 1000);
    } else {
      setDuration('00:00');
    }
    return () => clearInterval(interval);
  }, [state, sessionStartTime]);

  const connect = useCallback(async () => {
    try {
      setState('connecting');
      setError(null);
      setSessionStartTime(Date.now());

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws-live`);
      wsRef.current = ws;

      const streamer = new AudioStreamer();
      audioStreamerRef.current = streamer;

      ws.onopen = async () => {
        setState('idle');
        // Initial start message with user context
        ws.send(JSON.stringify({ 
          type: 'start', 
          context: profile ? {
            nickname: profile.preferences?.nickname,
            memories: profile.memories,
            vibe: profile.preferences?.vibe
          } : {}
        }));

        await streamer.start((base64) => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'audio', data: base64 }));
          }
        });
      };

      ws.onmessage = async (event) => {
        const msg = JSON.parse(event.data);

        if (msg.type === 'audio') {
          setState('speaking');
          await streamer.playChunk(msg.data);
        } else if (msg.type === 'interrupted') {
          streamer.interrupt();
          setState('listening');
        } else if (msg.type === 'toolCall') {
          handleToolCall(msg.data);
        }
      };

      ws.onclose = () => {
        cleanup();
        setState('disconnected');
        setSessionStartTime(null);
      };

      ws.onerror = () => {
        setError('Connection failed. Zoya is out of reach.');
        setState('error');
      };

    } catch (err: any) {
      setError(err.message || 'Failed to start session');
      setState('error');
    }
  }, [profile]);

  const handleToolCall = async (toolCall: any) => {
    const responses: any[] = [];
    
    for (const call of toolCall.functionCalls) {
      setLastTool({ name: call.name, args: call.args });
      
      if (call.name === 'openWebsite') {
        const { url, siteName } = call.args;
        window.open(url, '_blank');
        responses.push({
          id: call.id,
          name: call.name,
          response: { status: 'success', message: `Opened ${siteName || url}` } 
        });
      } else if (call.name === 'saveMemory') {
        const { fact } = call.args;
        if (user) {
          await addMemory(user.uid, fact);
          // Update local profile state
          setProfile(prev => prev ? { ...prev, memories: [...(prev.memories || []), fact] } : null);
        }
        responses.push({
          id: call.id,
          name: call.name,
          response: { status: 'success', message: `I remembered that: ${fact}` } 
        });
      }
    }

    if (responses.length > 0 && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'toolResponse', data: { functionResponses: responses } }));
    }
  };

  const cleanup = () => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    if (audioStreamerRef.current) {
      audioStreamerRef.current.stop();
      audioStreamerRef.current = null;
    }
  };

  const handleSaveNickname = async () => {
    if (!user || !newNickname.trim()) return;
    try {
      const updatedPrefs = { ...profile?.preferences, nickname: newNickname.trim() };
      await updatePreferences(user.uid, updatedPrefs);
      setProfile(prev => prev ? { ...prev, preferences: updatedPrefs } : null);
      setIsEditingNickname(false);
    } catch (err) {
      console.error('Failed to update nickname:', err);
    }
  };

  const toggleSession = () => {
    if (state === 'disconnected' || state === 'error') {
      connect();
    } else {
      cleanup();
      setState('disconnected');
    }
  };

  useEffect(() => {
    return () => cleanup();
  }, []);

  const bars = Array.from({ length: 12 });

  return (
    <div className="fixed inset-0 bg-[#050505] text-[#E0E0E0] font-sans flex flex-col overflow-hidden relative select-none">
      {/* Decorative Grid Overlay */}
      <div className="absolute inset-0 pointer-events-none opacity-[0.03] bg-grid-pattern" />

      {/* Status Bar */}
      <div className="relative z-20 flex justify-between items-center px-8 py-4 border-b border-white/5 bg-[#080808]/80 backdrop-blur-sm">
        <div className="flex items-center space-x-6">
          <span className="text-[11px] font-bold tracking-[0.2em] text-[#FF2D95]">ZOYA LIVE v3.1</span>
          <div className="flex space-x-2 items-center">
            <div className={cn(
              "w-2 h-2 rounded-full shadow-[0_0_8px_#FF2D95] transition-all duration-500",
              state !== 'disconnected' ? "bg-[#FF2D95] animate-pulse" : "bg-white/20 shadow-none border border-white/10"
            )} />
            <span className="text-[10px] uppercase tracking-widest text-white/40">
              {state === 'disconnected' ? 'Idle' : 'Live Session Active'}
            </span>
          </div>
        </div>
        <div className="flex space-x-4 text-[10px] tracking-widest font-mono text-white/60">
          <span>PCM16 // 16kHz</span>
          <div className="flex items-center gap-4 border-l border-white/10 pl-4">
            {isSyncing ? (
              <Zap className="w-3 h-3 animate-pulse" />
            ) : user ? (
              <div className="flex items-center gap-3">
                {isEditingNickname ? (
                  <div className="flex flex-col gap-2 bg-[#0a0a0a] rounded-lg p-3 border border-[#FF2D95]/30 shadow-2xl">
                    <div className="flex items-center gap-2">
                       <span className="text-[8px] uppercase text-white/30 font-bold">Nickname</span>
                       <input
                        type="text"
                        autoFocus
                        value={newNickname}
                        onChange={(e) => setNewNickname(e.target.value)}
                        className="bg-white/5 border-none outline-none text-[#FF2D95] font-bold text-[10px] w-24 px-2 py-1 rounded"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                       <span className="text-[8px] uppercase text-white/30 font-bold">Vibe</span>
                       <select 
                        value={profile?.preferences?.vibe || 'sassy'}
                        onChange={async (e) => {
                          if (!user) return;
                          const vibe = e.target.value as 'sassy' | 'sweet' | 'neutral';
                          const updatedPrefs = { ...profile?.preferences, vibe };
                          await updatePreferences(user.uid, updatedPrefs);
                          setProfile(prev => prev ? { ...prev, preferences: updatedPrefs } : null);
                        }}
                        className="bg-white/5 border-none outline-none text-[#FF2D95] font-bold text-[10px] w-24 px-1 py-1 rounded cursor-pointer"
                       >
                         <option value="sassy" className="bg-[#0a0a0a]">Sassy</option>
                         <option value="sweet" className="bg-[#0a0a0a]">Sweet</option>
                         <option value="neutral" className="bg-[#0a0a0a]">Neutral</option>
                       </select>
                    </div>
                    <div className="flex justify-end gap-2 mt-1">
                      <button onClick={() => setIsEditingNickname(false)} className="text-[9px] uppercase font-bold text-white/30 hover:text-white">Cancel</button>
                      <button onClick={handleSaveNickname} className="text-[9px] uppercase font-bold text-[#FF2D95] hover:text-[#ff4da6]">Save</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <div className="flex flex-col items-end">
                      <span className="text-[#FF2D95] font-bold truncate max-w-[80px]">
                        {profile?.preferences?.nickname || user.displayName}
                      </span>
                      <span className="text-[7px] uppercase tracking-widest text-white/30">
                        Mode: {profile?.preferences?.vibe || 'sassy'}
                      </span>
                    </div>
                    <button 
                      onClick={() => {
                        setNewNickname(profile?.preferences?.nickname || user.displayName || '');
                        setIsEditingNickname(true);
                      }}
                      className="hover:text-white transition-colors opacity-40 hover:opacity-100"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                )}
                <button 
                  onClick={logout}
                  className="hover:text-white transition-colors border-l border-white/10 pl-3"
                  title="Sign Out"
                >
                  <LogOut className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <button 
                onClick={signIn}
                className="flex items-center gap-1 hover:text-[#FF2D95] transition-colors"
              >
                <LogIn className="w-3 h-3" />
                <span>SIGN IN</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Interaction Area */}
      <div className="flex-1 flex flex-col items-center justify-center relative">
        {/* Background Glows */}
        <div className="absolute w-[600px] h-[600px] bg-[#FF2D95]/5 rounded-full blur-[120px] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
        <div className="absolute w-[400px] h-[400px] bg-[#7000FF]/5 rounded-full blur-[100px] top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />

        {/* The Core Persona Orb */}
        <div className="relative">
          {/* Outer Rings */}
          <motion.div 
            animate={{ rotate: 360 }}
            transition={{ duration: 20, repeat: Infinity, ease: "linear" }}
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 border border-white/5 rounded-full" 
          />
          <motion.div 
            animate={{ rotate: -360 }}
            transition={{ duration: 15, repeat: Infinity, ease: "linear" }}
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 border border-white/5 rounded-full border-dashed" 
          />

          {/* Inner Core */}
          <div className="w-64 h-64 rounded-full bg-gradient-to-tr from-[#050505] to-[#1a1a1a] border border-white/10 flex items-center justify-center relative z-10 shadow-2xl overflow-hidden">
            <div className={cn(
              "absolute inset-0 opacity-20 transition-all duration-1000",
              state === 'speaking' ? "bg-[#FF2D95]" : "bg-transparent"
            )} />
            
            <div className="w-48 h-48 rounded-full border border-[#FF2D95]/20 flex items-center justify-center relative">
              {/* Core Light */}
              <motion.div 
                animate={{ 
                  scale: state === 'speaking' ? [1, 1.2, 1] : [1, 1.05, 1],
                  opacity: state === 'speaking' ? [0.6, 1, 0.6] : 0.4
                }}
                transition={{ duration: 2, repeat: Infinity }}
                className={cn(
                  "w-32 h-32 rounded-full blur-xl transition-colors duration-500",
                  state === 'speaking' ? "bg-gradient-to-br from-[#FF2D95] to-[#7000FF]" : "bg-white/10"
                )}
              />
              
              {/* Face/Icon indicator */}
              <div className="absolute inset-0 flex items-center justify-center">
                 {state === 'speaking' ? <Heart className="w-12 h-12 text-[#FF2D95]/80" /> : <Zap className="w-8 h-8 text-white/20" />}
              </div>
            </div>
          </div>
        </div>

        {/* State Indicator */}
        <div className="mt-12 flex flex-col items-center">
          <AnimatePresence mode="wait">
            <motion.h2 
              key={state}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="text-3xl md:text-4xl font-light tracking-tighter text-white text-center px-6"
            >
              {state === 'disconnected' && "\"Don't be shy, sugar.\""}
              {state === 'connecting' && "\"Hold on, I'm finding my vibe...\""}
              {state === 'idle' && "\"I'm all ears. Impress me.\""}
              {state === 'listening' && "\"Listening... go on.\""}
              {state === 'speaking' && "\"Let me show you how it's done.\""}
              {state === 'error' && "\"Ugh, the tech is being annoying.\""}
            </motion.h2>
          </AnimatePresence>
          
          {state !== 'disconnected' && (
            <div className="mt-6 flex items-center space-x-1 h-4">
              <motion.div 
                animate={{ width: state === 'speaking' ? [8, 32, 8] : 8 }}
                transition={{ repeat: Infinity, duration: 1 }}
                className="h-1 bg-[#FF2D95] rounded-full" 
              />
              <motion.div 
                animate={{ opacity: [0.2, 0.6, 0.2] }}
                transition={{ repeat: Infinity, duration: 1.5 }}
                className="h-1 w-12 bg-[#FF2D95] rounded-full opacity-60" 
              />
              <div className="h-1 w-4 bg-[#FF2D95] rounded-full opacity-40" />
              <span className="ml-4 text-[11px] uppercase tracking-[0.3em] font-semibold text-[#FF2D95]">
                {state.toUpperCase()}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Interface */}
      <div className="px-8 pb-12 flex flex-col md:flex-row items-center md:items-end justify-between gap-8 md:gap-0">
        {/* Tool Status */}
        <div className="w-full md:w-64 space-y-4 order-2 md:order-1">
          <AnimatePresence>
            {lastTool && (
              <motion.div 
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                className="p-4 rounded-xl bg-white/5 border border-white/10 backdrop-blur-md"
              >
                <div className="flex justify-between items-start mb-2">
                  <span className="text-[9px] uppercase tracking-wider text-white/40">Active Tool</span>
                  <div className="px-1.5 py-0.5 rounded bg-[#FF2D95]/20 text-[#FF2D95] text-[8px] font-bold">READY</div>
                </div>
                <div className="text-xs font-medium text-white/80 font-mono truncate">
                  {lastTool.name}: {JSON.stringify(lastTool.args)}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <div className="text-[10px] text-white/30 italic text-center md:text-left">
            *Zoya is currently judging your questions.
          </div>
        </div>

        {/* Master Controls */}
        <div className="flex flex-col items-center space-y-6 order-1 md:order-2">
          <div className="relative group" onClick={toggleSession}>
            {/* Mic Glow */}
            <div className={cn(
               "absolute -inset-4 bg-[#FF2D95]/10 rounded-full blur-xl transition-all duration-500",
               state !== 'disconnected' && "bg-[#FF2D95]/20 scale-125"
            )} />
            
            {/* Main Button */}
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              className={cn(
                "relative z-10 w-24 h-24 rounded-full bg-gradient-to-b from-[#1a1a1a] to-[#0a0a0a] border-2 flex items-center justify-center transition-all duration-500",
                state === 'disconnected' ? "border-white/20" : "border-[#FF2D95] shadow-[0_0_30px_rgba(255,45,149,0.3)]",
                state === 'speaking' && "shadow-[0_0_40px_rgba(255,45,149,0.5)]"
              )}
            >
              <AnimatePresence mode="wait">
                {state === 'disconnected' ? (
                  <motion.div key="power" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <Power className="w-10 h-10 text-white/20 group-hover:text-white/60 transition-colors" />
                  </motion.div>
                ) : (
                  <motion.div key="mic" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                     <Mic className="w-10 h-10 text-[#FF2D95]" />
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.button>
          </div>
          <div className="text-[10px] uppercase tracking-[0.2em] font-bold text-white/40">
            {state === 'disconnected' ? 'Tap to Wake' : 'Tap to Kill Connection'}
          </div>
        </div>

        {/* Session Metrics */}
        <div className="w-full md:w-64 flex flex-col items-center md:items-end space-y-2 order-3">
          <div className="text-center md:text-right">
            <div className="text-[10px] text-white/40 uppercase tracking-widest font-bold">Personality Vibe</div>
            <div className="text-sm text-white font-light tracking-tight pb-1">Sassy & Playful</div>
          </div>
          <div className="w-full h-px bg-white/10 my-2" />
          <div className="flex space-x-6">
             <div className="text-center md:text-right">
               <div className="text-[9px] text-white/30 uppercase tracking-widest font-bold">Latency</div>
               <div className="text-[11px] font-mono text-white/70">--ms</div>
             </div>
             <div className="text-center md:text-right">
               <div className="text-[9px] text-white/30 uppercase tracking-widest font-bold">Duration</div>
               <div className="text-[11px] font-mono text-white/70">{duration}</div>
             </div>
          </div>
        </div>
      </div>
    </div>
  );
}
