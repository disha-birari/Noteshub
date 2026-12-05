export type AmbientChannel = 'lofi' | 'rain' | 'cafe';

interface ActiveSynthNodes {
  gain: GainNode;
  stop: () => void;
}

let sharedCtx: AudioContext | null = null;
const activeChannels = new Map<AmbientChannel, ActiveSynthNodes>();

function getAudioContext(): AudioContext {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === 'suspended') {
    void sharedCtx.resume();
  }
  return sharedCtx;
}

function createNoiseBuffer(ctx: AudioContext, mode: 'pink' | 'brown'): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = sampleRate * 2;
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  if (mode === 'brown') {
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * white) / 1.02;
      data[i] = lastOut * 3.0;
    }
  } else {
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.15;
    }
  }
  return buffer;
}

/**
 * Starts a synthesized Web Audio API ambient soundscape so Focus Space works completely offline.
 */
export function startSynthAmbient(channel: AmbientChannel, volume: number): void {
  stopSynthAmbient(channel);
  const ctx = getAudioContext();

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(Math.max(0.001, volume * 0.22), ctx.currentTime);
  masterGain.connect(ctx.destination);

  if (channel === 'lofi') {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, ctx.currentTime);
    filter.connect(masterGain);

    const freqs = [174.61, 220.0, 261.63];
    const oscs = freqs.map((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      osc.detune.setValueAtTime((idx - 1) * 4, ctx.currentTime);
      osc.connect(filter);
      osc.start();
      return osc;
    });

    activeChannels.set(channel, {
      gain: masterGain,
      stop: () => {
        oscs.forEach((o) => {
          try {
            o.stop();
            o.disconnect();
          } catch {
            // ignore
          }
        });
        masterGain.disconnect();
      },
    });
    return;
  }

  const noiseSource = ctx.createBufferSource();
  noiseSource.buffer = createNoiseBuffer(ctx, channel === 'rain' ? 'pink' : 'brown');
  noiseSource.loop = true;

  const filter = ctx.createBiquadFilter();
  filter.type = channel === 'rain' ? 'bandpass' : 'lowpass';
  filter.frequency.setValueAtTime(channel === 'rain' ? 1100 : 450, ctx.currentTime);

  noiseSource.connect(filter);
  filter.connect(masterGain);
  noiseSource.start();

  activeChannels.set(channel, {
    gain: masterGain,
    stop: () => {
      try {
        noiseSource.stop();
        noiseSource.disconnect();
      } catch {
        // ignore
      }
      masterGain.disconnect();
    },
  });
}

export function setSynthVolume(channel: AmbientChannel, volume: number): void {
  const active = activeChannels.get(channel);
  if (!active || !sharedCtx) return;
  active.gain.gain.setTargetAtTime(Math.max(0.001, volume * 0.22), sharedCtx.currentTime, 0.05);
}

export function stopSynthAmbient(channel: AmbientChannel): void {
  const active = activeChannels.get(channel);
  if (!active) return;
  active.stop();
  activeChannels.delete(channel);
}

export function stopAllSynthAmbient(): void {
  Array.from(activeChannels.keys()).forEach((ch) => stopSynthAmbient(ch));
}

/**
 * Plays a gentle two-note synthesized completion bell chime without external network dependencies.
 */
export function playSynthChime(): void {
  try {
    const ctx = getAudioContext();
    const notes = [523.25, 659.25];
    notes.forEach((freq, idx) => {
      const start = ctx.currentTime + idx * 0.16;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.2, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.75);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.8);
    });
  } catch {
    // Non-blocking if browser blocks audio playback
  }
}
