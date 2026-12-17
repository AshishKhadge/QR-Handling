// Synthesizes pleasant hospitality chimes & mobile alerts using Web Audio API, Vibration API & Web Notifications
let audioCtx = null;
let listenersBound = false;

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

export const isAudioUnlocked = () =>
  Boolean(audioCtx && audioCtx.state === 'running');

export const unlockAudio = async () => {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    // Play a zero-gain 1ms silent pulse to unlock iOS Safari & Android Chrome audio
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.01);
    return ctx.state === 'running';
  } catch {
    return false;
  }
};

export const initAudioUnlockListeners = () => {
  if (typeof window === 'undefined' || listenersBound) return;
  listenersBound = true;
  const unlock = () => {
    unlockAudio().then((ok) => {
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

    const peakGain = variant === 'urgent' ? 0.24 : variant === 'order' ? 0.16 : 0.14;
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
    return true;
  } catch {
    return false;
  }
};
