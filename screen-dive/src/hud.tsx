import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Hash, Mic, MicOff, Pause, Play, Radio, Send, Square, X } from 'lucide-react';
import { createRoot } from 'react-dom/client';
import './index.css';
import type { AppSnapshotState } from './types/screendive';
import logoUrl from '../assets/logo.png';

type HudNotice = {
  text: string;
  tone: 'info' | 'voice' | 'error';
};

function hexToRgba(hex: string | undefined, alpha: number, fallback: string): string {
  if (!hex || !hex.startsWith('#')) return fallback;
  const raw = hex.slice(1);
  const full = raw.length === 3 ? raw.split('').map((c) => c + c).join('') : raw;
  if (full.length !== 6) return fallback;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return fallback;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function HudApp() {
  const [state, setState] = useState<AppSnapshotState | null>(null);
  const [input, setInput] = useState('');
  const [notice, setNotice] = useState<HudNotice | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const resizeInput = () => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(72, Math.max(28, el.scrollHeight))}px`;
  };

  useEffect(() => {
    resizeInput();
  }, [input]);

  useEffect(() => {
    window.screenDive.getState().then(setState).catch(() => {});
    const offState = window.screenDive.onStateChange(setState);
    const offSpeech = window.screenDive.onSpeechEvent((ev) => {
      if (ev.type === 'hypothesized') setNotice({ tone: 'voice', text: `Hearing: "${ev.text}"` });
      else if (ev.type === 'recognized') setNotice({ tone: 'voice', text: `Heard: "${ev.text}"` });
    });
    const offVoice = window.screenDive.onVoiceEvent((ev) => {
      if (ev.type === 'heard' && ev.text) setNotice({ tone: 'voice', text: `Heard: "${ev.text}"` });
      else if (ev.type === 'status' && ev.text) setNotice({ tone: 'voice', text: ev.text });
      else if (ev.type === 'error' && ev.text) setNotice({ tone: 'error', text: `Voice: ${ev.text}` });
    });
    const offLive = window.screenDive.onLiveEvent((ev) => {
      if (ev.kind === 'error' && ev.text) setNotice({ tone: 'error', text: ev.text });
      else if (ev.kind === 'reply' && ev.text) setNotice({ tone: 'info', text: ev.text });
    });
    const onFocus = () => inputRef.current?.focus();
    window.addEventListener('focus', onFocus);
    return () => {
      offState();
      offSpeech();
      offVoice();
      offLive();
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const runSubmit = async () => {
    const t = input.trim();
    if (!t) return;
    setInput('');

    // Fast instant commands work right from the floating HUD over any window!
    const inst = await window.screenDive.runInstantCommand(t);
    if (inst.matched) {
      setNotice({ tone: inst.error ? 'error' : 'info', text: inst.error || inst.reply || 'Done' });
      return;
    }

    if (state?.liveStream?.connected) {
      await window.screenDive.liveSendText(t);
      setNotice({ tone: 'info', text: 'Sent to live stream…' });
      return;
    }

    await window.screenDive.hudRedirect(t);
    setNotice({ tone: 'info', text: `Queued: ${t}` });
  };

  const submitCommand = (e: React.FormEvent) => {
    e.preventDefault();
    void runSubmit();
  };

  const toggleMic = async () => {
    if (state?.voiceActive) {
      await window.screenDive.voiceSetActive(false);
      setNotice({ tone: 'info', text: 'Voice muted — switched to text' });
      inputRef.current?.focus();
    } else {
      try {
        const res = await window.screenDive.voiceSetActive(true);
        setNotice({
          tone: 'voice',
          text: res.engine === 'offline-sapi' ? 'Listening offline…' : 'Live voice ON — just talk!',
        });
      } catch (err) {
        setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Mic unavailable' });
      }
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        void toggleMic();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state?.voiceActive]);

  const toggleNumbers = async () => {
    if (state?.numbersActive) {
      await window.screenDive.hideNumbers();
    } else {
      const r = await window.screenDive.showNumbers();
      setNotice({
        tone: 'info',
        text: r.count > 0 ? `${r.count} controls numbered` : 'Focus another app window first',
      });
    }
  };

  const accentCol = state?.settings?.accentColor || '#2ce6f5';
  const hudBg = hexToRgba(state?.settings?.overlayBgColor, 0.95, 'rgba(6, 15, 29, 0.95)');
  const hudText = state?.settings?.overlayTextColor || '#ffffff';

  const modeColor = state?.emergencyStopped
    ? '#ff4d6d'
    : state?.mode === 'control'
      ? '#ff9f43'
      : state?.mode === 'automate'
        ? '#60f2b0'
        : accentCol;

  const noticeToneCls =
    notice?.tone === 'error'
      ? 'border-[#ff4d6d]/55 text-[#ff9eb0]'
      : notice?.tone === 'voice'
        ? 'border-[#2ce6f5]/45 text-[#7ef2ff]'
        : 'border-white/15 text-[#dbe9ff]';

  return (
    <div className="h-screen w-screen flex flex-col items-center justify-center p-1 gap-1 bg-transparent">
      <div
        className="sd-drag w-full min-h-11 py-1.5 rounded-2xl flex items-center gap-1.5 px-2.5 shadow-2xl border"
        style={{
          background: hudBg,
          borderColor: `${modeColor}55`,
          boxShadow: `0 6px 26px rgba(0,0,0,0.65), 0 0 18px ${modeColor}22`,
        }}
      >
        <img src={logoUrl} alt="Screen Dive" className="w-6 h-6 rounded-lg shrink-0" />
        <div className="flex items-center gap-1 shrink-0">
          <span className="w-2 h-2 rounded-full sd-soft-pulse" style={{ background: modeColor }} />
          <span className="text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: modeColor }}>
            {state?.emergencyStopped ? 'Stopped' : state?.mode || 'Observe'}
          </span>
        </div>

        {state?.liveStream?.connected && (
          <span className="px-1.5 py-0.5 rounded-full bg-[#60f2b0]/15 text-[#60f2b0] text-[9px] font-bold flex items-center gap-1 shrink-0">
            <Radio className="w-2.5 h-2.5" /> LIVE
          </span>
        )}

        <form onSubmit={submitCommand} className="sd-no-drag flex-1 flex items-center gap-1 min-w-0">
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void runSubmit();
              }
            }}
            placeholder="Prompt, redirect, or Ctrl+M for Voice…"
            style={{ color: hudText, minHeight: 28, maxHeight: 72 }}
            className="w-full px-2.5 py-1.5 rounded-xl bg-[#0f2138]/90 border border-white/10 text-[11px] leading-snug placeholder-[#7ca0c4] resize-none overflow-y-auto focus:outline-none focus:border-[#2ce6f5]/60"
          />
          <button
            type="submit"
            title="Run or redirect (Enter)"
            style={{ color: accentCol }}
            className="sd-tactile w-7 h-7 rounded-full flex items-center justify-center bg-[#2ce6f5]/15 hover:bg-[#2ce6f5]/30 cursor-pointer shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>

        <button
          type="button"
          onClick={toggleMic}
          title="Unmute/Mute continuous real-time voice (Ctrl+M / Ctrl+Shift+M)"
          className={`sd-tactile sd-no-drag w-7 h-7 rounded-full flex items-center justify-center cursor-pointer shrink-0 ${
            state?.voiceActive
              ? state?.voiceSpeaking
                ? 'bg-[#60f2b0]/30 text-[#7dffc4]'
                : 'bg-[#2ce6f5]/25 text-[#2ce6f5]'
              : 'bg-white/5 hover:bg-white/10 text-[#9db6d3]'
          }`}
        >
          {state?.voiceActive ? <Mic className="w-3.5 h-3.5 sd-soft-pulse" /> : <MicOff className="w-3.5 h-3.5" />}
        </button>

        <button
          type="button"
          onClick={toggleNumbers}
          title="Show/Hide control numbers"
          className={`sd-tactile sd-no-drag w-7 h-7 rounded-full flex items-center justify-center cursor-pointer shrink-0 ${
            state?.numbersActive ? 'bg-[#2ce6f5]/25 text-[#2ce6f5]' : 'bg-white/5 hover:bg-white/10 text-[#9db6d3]'
          }`}
        >
          <Hash className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => window.screenDive.setOverlayVisible(!state?.overlayVisible)}
          title="Toggle desktop overlay"
          className="sd-tactile sd-no-drag w-7 h-7 rounded-full flex items-center justify-center bg-white/5 hover:bg-white/10 text-[#9db6d3] hover:text-white cursor-pointer shrink-0"
        >
          {state?.overlayVisible ? <Eye className="w-3.5 h-3.5 text-[#2ce6f5]" /> : <EyeOff className="w-3.5 h-3.5" />}
        </button>

        {state?.assistantRunning && (
          <button
            type="button"
            onClick={() => window.screenDive.assistantPause(!state.assistantPaused)}
            title={state.assistantPaused ? 'Resume' : 'Pause'}
            className="sd-tactile sd-no-drag w-7 h-7 rounded-full flex items-center justify-center bg-white/5 hover:bg-white/10 text-[#2ce6f5] cursor-pointer shrink-0"
          >
            {state.assistantPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
          </button>
        )}

        <button
          type="button"
          onClick={() => window.screenDive.triggerEmergencyStop('hud_button')}
          title="EMERGENCY STOP (Double Esc or Ctrl+Alt+Shift+Esc)"
          className="sd-tactile sd-no-drag h-7 px-2.5 rounded-full flex items-center gap-1 bg-[#ff4d6d] hover:bg-[#ff3357] text-white text-[10px] font-bold tracking-wider cursor-pointer shrink-0"
        >
          <Square className="w-2.5 h-2.5 fill-current" />
          STOP
        </button>
      </div>

      {/* Dedicated status / error strip — stays visible while the user types */}
      {notice && (
        <div
          role={notice.tone === 'error' ? 'alert' : 'status'}
          style={{ background: hudBg }}
          className={`sd-no-drag sd-spring-pop w-full max-w-[96%] flex items-start justify-between gap-2 px-3 py-1 rounded-xl border text-[10.5px] leading-snug ${noticeToneCls}`}
        >
          <span className="break-words min-w-0 flex-1">{notice.text}</span>
          <button
            type="button"
            aria-label="Dismiss status message"
            onClick={() => setNotice(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer shrink-0 pt-0.5"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<HudApp />);
