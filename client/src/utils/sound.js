// Synthesizes pleasant hospitality chimes & continuous looping alarm using Web Audio API, WAV Audio, Vibration API & Web Notifications
let audioCtx = null;
let listenersBound = false;
let alarmAudioEl = null;
let alarmIntervalId = null;
let alarmActive = false;

const getAudioContext = () => {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
};

const createBeepWavUrl = () => {
  if (typeof window === 'undefined' || typeof Blob === 'undefined') return null;
  const sampleRate = 22050;
  const durationSec = 0.95;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;
    // Double-tone ring: 0.00-0.18s (987.77Hz) + 0.24-0.44s (1318.51Hz), then 0.51s pause
    if (t < 0.18) {
      const env = Math.min(1, t / 0.012, (0.18 - t) / 0.015);
      sample = Math.sin(2 * Math.PI * 987.77 * t) * 0.55 * env;
    } else if (t >= 0.24 && t < 0.44) {
      const local = t - 0.24;
      const env = Math.min(1, local / 0.012, (0.20 - local) / 0.015);
      sample = Math.sin(2 * Math.PI * 1318.51 * t) * 0.6 * env;
    }
    view.setInt16(44 + i * 2, Math.max(-32767, Math.min(32767, Math.round(sample * 32767))), true);
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
};

const getAlarmAudio = () => {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (!alarmAudioEl) {
    const url = createBeepWavUrl();
    if (!url) return null;
    alarmAudioEl = new Audio(url);
    alarmAudioEl.loop = true;
    alarmAudioEl.volume = 0.9;
    alarmAudioEl.preload = 'auto';
  }
  return alarmAudioEl;
};

export const isAudioUnlocked = () =>
  Boolean(audioCtx && audioCtx.state === 'running');

export const unlockAudio = async () => {
  let unlocked = false;
  try {
    const ctx = getAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.01);
      unlocked = ctx.state === 'running';
    }
  } catch {
    // ignore
  }
  try {
    const el = getAlarmAudio();
    if (el && el.paused && !alarmActive) {
      el.muted = true;
      await el.play();
      el.pause();
      el.currentTime = 0;
      el.muted = false;
      unlocked = true;
    }
  } catch {
    if (alarmAudioEl) alarmAudioEl.muted = false;
  }
  return unlocked;
};

export const initAudioUnlockListeners = () => {
  if (typeof window === 'undefined' || listenersBound) return;
  listenersBound = true;
  const unlock = () => {
    unlockAudio().then((ok) => {
      if (alarmActive && alarmAudioEl?.paused) {
        alarmAudioEl.muted = false;
        alarmAudioEl.play().catch(() => {});
      }
      if (ok) {
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('touchstart', unlock, true);
        window.removeEventListener('keydown', unlock, true);
      }
    });
  };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('touchstart', unlock, true);
  window.addEventListener('keydown', unlock, true);
};

export const triggerMobileVibration = (pattern = [250, 100, 250, 100, 350]) => {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore on unsupported browsers
  }
};

export const getBrowserNotificationStatus = () => {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
};

export const requestBrowserNotificationPermission = async () => {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    if (window.Notification.permission === 'granted') return 'granted';
    return await window.Notification.requestPermission();
  } catch {
    return window.Notification.permission || 'default';
  }
};

export const showBrowserNotification = ({ title, body, tag }) => {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (window.Notification.permission !== 'granted') return;
  try {
    const notif = new window.Notification(title, {
      body,
      tag: tag || `tableflow_${Date.now()}`,
      renotify: true,
      requireInteraction: true,
      vibrate: [250, 100, 250],
    });
    notif.onclick = () => {
      try {
        window.focus();
        notif.close();
      } catch {
        // ignore
      }
    };
  } catch {
    // Some mobile webviews disallow direct new Notification() without a service worker
  }
};

export const playNotificationChime = (variant = 'default') => {
  try {
    const enabled = localStorage.getItem('tableflow_sound') !== 'false';
    if (!enabled) return false;

    const ctx = getAudioContext();
    if (!ctx) return false;

    const now = ctx.currentTime;
    const notes =
      variant === 'urgent'
        ? [987.77, 1318.51, 987.77, 1318.51]
        : variant === 'order'
        ? [523.25, 659.25, 783.99]
        : [587.33, 880];

    const peakGain = variant === 'urgent' ? 0.34 : variant === 'order' ? 0.18 : 0.15;
    const step = variant === 'urgent' ? 0.13 : 0.11;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = variant === 'urgent' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * step);

      gain.gain.setValueAtTime(0.001, now + idx * step);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + idx * step + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * step + 0.26);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * step);
      osc.stop(now + idx * step + 0.28);
    });
    return ctx.state === 'running';
  } catch {
    return false;
  }
};

/**
 * Starts a continuous looping beep alarm (HTMLAudio WAV loop + Web Audio fallback)
 * until stopContinuousAlarm() is called. Calls onBlocked(true) if browser autoplay blocks it.
 */
export const startContinuousAlarm = async (onBlocked) => {
  if (typeof window === 'undefined') return;
  const enabled = localStorage.getItem('tableflow_sound') !== 'false';
  if (!enabled) {
    stopContinuousAlarm();
    return;
  }

  alarmActive = true;
  const el = getAlarmAudio();
  if (el) {
    el.muted = false;
    el.loop = true;
    try {
      await el.play();
      onBlocked?.(false);
    } catch {
      onBlocked?.(true);
    }
  }

  if (!alarmIntervalId) {
    alarmIntervalId = setInterval(() => {
      if (!alarmActive) return;
      if (localStorage.getItem('tableflow_sound') === 'false') {
        stopContinuousAlarm();
        return;
      }
      // If WAV audio element is paused/blocked, fall back to Web Audio chime + vibration
      if (!alarmAudioEl || alarmAudioEl.paused) {
        const ok = playNotificationChime('urgent');
        if (ok) onBlocked?.(false);
      }
      triggerMobileVibration([220, 90, 220]);
    }, 1050);
  }
};

export const stopContinuousAlarm = () => {
  alarmActive = false;
  if (alarmIntervalId) {
    clearInterval(alarmIntervalId);
    alarmIntervalId = null;
  }
  if (alarmAudioEl) {
    try {
      alarmAudioEl.pause();
      alarmAudioEl.currentTime = 0;
    } catch {
      // ignore
    }
  }
};
