import type { AttackKind } from './combat';
import { CODE_VISION, FLIGHT } from './config';
import type { GameEvent } from './player';

export interface SoundEngine {
  resume(): Promise<void>;
  playWhoosh(kind: 'punch' | 'kick', comboStep: number): void;
  playImpact(kind: AttackKind | 'body', counter?: boolean): void;
  playParry(): void;
  playGunshot(): void;
  playWhiz(): void;
  playBulletDrop(): void;
  setBulletTime(active: boolean): void;
  setFreezeHum(active: boolean, frozenCount: number, paused: boolean): void;
  setFlightWind(speed: number, flying: boolean, paused: boolean): void;
  playTelegraph(): void;
  playSlam(strength: number): void;
  playGlitch(): void;
  setCodeVision(active: boolean, paused: boolean): void;
  onGameEvent(event: GameEvent): void;
}

function makeWhiteNoiseBuffer(ctx: AudioContext, seconds = 2): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

export function createSoundEngine(ctx: AudioContext): SoundEngine {
  const noiseBuffer = makeWhiteNoiseBuffer(ctx);

  const masterFilter = ctx.createBiquadFilter();
  masterFilter.type = 'lowpass';
  masterFilter.frequency.value = 20000;
  masterFilter.Q.value = 0.7;

  const masterGain = ctx.createGain();
  masterGain.gain.value = 0.75;
  masterFilter.connect(masterGain).connect(ctx.destination);

  let windSource: AudioBufferSourceNode | null = null;
  let windFilter: BiquadFilterNode | null = null;
  let windGain: GainNode | null = null;

  let humOscA: OscillatorNode | null = null;
  let humOscB: OscillatorNode | null = null;
  let humGain: GainNode | null = null;
  let wasBulletTime = false;

  let codeVisionOscA: OscillatorNode | null = null;
  let codeVisionOscB: OscillatorNode | null = null;
  let codeVisionGain: GainNode | null = null;
  let codeVisionTarget = 0;

  function ensureWindNodes(): void {
    if (windSource) return;
    windSource = ctx.createBufferSource();
    windSource.buffer = noiseBuffer;
    windSource.loop = true;

    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 220;
    windFilter.Q.value = 0.85;

    windGain = ctx.createGain();
    windGain.gain.value = 0;

    windSource.connect(windFilter).connect(windGain).connect(masterFilter);
    windSource.start();
  }

  function ensureCodeVisionNodes(): void {
    if (codeVisionOscA) return;
    codeVisionOscA = ctx.createOscillator();
    codeVisionOscA.type = 'sine';
    codeVisionOscA.frequency.value = 110;

    codeVisionOscB = ctx.createOscillator();
    codeVisionOscB.type = 'sine';
    codeVisionOscB.frequency.value = 165;

    codeVisionGain = ctx.createGain();
    codeVisionGain.gain.value = 0;

    codeVisionOscA.connect(codeVisionGain);
    codeVisionOscB.connect(codeVisionGain);
    codeVisionGain.connect(masterGain);
    codeVisionOscA.start();
    codeVisionOscB.start();
  }

  function ensureHumNodes(): void {
    if (humOscA) return;
    humOscA = ctx.createOscillator();
    humOscA.type = 'sine';
    humOscA.frequency.value = 72;

    humOscB = ctx.createOscillator();
    humOscB.type = 'triangle';
    humOscB.frequency.value = 75.5;

    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 260;

    humGain = ctx.createGain();
    humGain.gain.value = 0;

    humOscA.connect(humFilter);
    humOscB.connect(humFilter);
    humFilter.connect(humGain).connect(ctx.destination);
    humOscA.start();
    humOscB.start();
  }

  function spawnNoise(
    duration: number,
    filterType: BiquadFilterType,
    startFreq: number,
    endFreq: number,
    q: number,
    peakGain: number,
    bypassMasterFilter = false,
  ): void {
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, now);
    filter.frequency.setValueAtTime(Math.max(20, startFreq), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peakGain, now + Math.min(0.012, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    source.connect(filter).connect(gain);
    gain.connect(bypassMasterFilter ? masterGain : masterFilter);
    source.start(now, Math.random() * 0.8);
    source.stop(now + duration + 0.02);
  }

  function playWhoosh(kind: 'punch' | 'kick', comboStep: number): void {
    if (kind === 'kick') {
      spawnNoise(0.22, 'bandpass', 520, 140, 1.4, 0.42);
      return;
    }
    const pitchScale = 1 + comboStep * 0.09;
    const duration = comboStep >= 4 ? 0.19 : 0.13;
    spawnNoise(
      duration,
      'bandpass',
      920 * pitchScale,
      280 * pitchScale,
      1.7,
      comboStep >= 4 ? 0.38 : 0.28,
    );
  }

  function playImpact(kind: AttackKind | 'body', counter = false): void {
    const now = ctx.currentTime;
    const heavy = kind === 'kick' || kind === 'finisher' || counter;
    const dur = heavy ? 0.22 : 0.15;

    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(heavy ? 155 : 125, now);
    sub.frequency.exponentialRampToValueAtTime(heavy ? 36 : 45, now + dur);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(heavy ? 0.72 : 0.5, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    sub.connect(subGain).connect(masterFilter);
    sub.start(now);
    sub.stop(now + dur + 0.02);

    spawnNoise(
      heavy ? 0.11 : 0.08,
      'bandpass',
      heavy ? 1800 : 1350,
      380,
      1.2,
      heavy ? 0.48 : 0.34,
    );
  }

  function playParry(): void {
    const now = ctx.currentTime;
    const partials: [number, number, number][] = [
      [1180, 0.28, 0.32],
      [1810, 0.22, 0.26],
      [2740, 0.15, 0.19],
    ];

    for (const [freq, amp, decay] of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.96, now + decay);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(amp, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + decay);

      osc.connect(gain).connect(masterGain);
      osc.start(now);
      osc.stop(now + decay + 0.02);
    }

    spawnNoise(0.055, 'highpass', 2400, 900, 1.1, 0.35, true);
  }

  function playGunshot(): void {
    const now = ctx.currentTime;
    spawnNoise(0.09, 'highpass', 1600, 420, 0.9, 0.52);
    spawnNoise(0.24, 'lowpass', 950, 140, 0.7, 0.36);

    const punch = ctx.createOscillator();
    punch.type = 'triangle';
    punch.frequency.setValueAtTime(340, now);
    punch.frequency.exponentialRampToValueAtTime(68, now + 0.09);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.55, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    punch.connect(gain).connect(masterFilter);
    punch.start(now);
    punch.stop(now + 0.11);
  }

  function playWhiz(): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1680, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.14);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.14);

    osc.connect(gain).connect(masterFilter);
    osc.start(now);
    osc.stop(now + 0.15);

    spawnNoise(0.13, 'bandpass', 2200, 620, 3.2, 0.18);
  }

  function playBulletDrop(): void {
    const now = ctx.currentTime;
    const delays = [0, 0.045, 0.095];
    for (let i = 0; i < delays.length; i += 1) {
      const start = now + (delays[i] ?? 0);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(2900 + i * 430, start);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.09, start);
      gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.075);

      osc.connect(gain).connect(masterFilter);
      osc.start(start);
      osc.stop(start + 0.085);
    }
  }

  function playSonicBoom(strength = 1): void {
    const now = ctx.currentTime;
    const dur = 0.85;
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(98, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.min(0.85, 0.55 * strength), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    sub.connect(gain).connect(masterFilter);
    sub.start(now);
    sub.stop(now + dur + 0.03);

    spawnNoise(0.55, 'lowpass', 720, 75, 0.9, Math.min(0.6, 0.42 * strength));
  }

  function setBulletTime(active: boolean): void {
    if (active === wasBulletTime) {
      return;
    }
    wasBulletTime = active;
    const now = ctx.currentTime;
    masterFilter.frequency.cancelScheduledValues(now);
    masterFilter.frequency.setValueAtTime(
      Math.max(80, masterFilter.frequency.value),
      now,
    );

    if (active) {
      masterFilter.frequency.exponentialRampToValueAtTime(680, now + 0.32);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(60, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 1.05);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.72, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
      osc.connect(gain).connect(masterGain);
      osc.start(now);
      osc.stop(now + 1.08);

      spawnNoise(0.9, 'lowpass', 240, 42, 0.8, 0.28, true);
    } else {
      masterFilter.frequency.exponentialRampToValueAtTime(20000, now + 0.28);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(34, now);
      osc.frequency.exponentialRampToValueAtTime(112, now + 0.26);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.38, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain).connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.3);
    }
  }

  function setFreezeHum(active: boolean, frozenCount: number, paused: boolean): void {
    if (!active && !humOscA) {
      return;
    }
    ensureHumNodes();
    if (!humGain || !humOscA || !humOscB) return;
    const now = ctx.currentTime;
    const targetGain = active && !paused ? Math.min(0.34, 0.14 + frozenCount * 0.035) : 0;
    humGain.gain.setTargetAtTime(targetGain, now, 0.05);
    humOscB.frequency.setTargetAtTime(75.5 + Math.min(8, frozenCount * 0.8), now, 0.08);
  }

  function setFlightWind(speed: number, flying: boolean, paused: boolean): void {
    if ((!flying || speed < 4) && !windSource) {
      return;
    }
    ensureWindNodes();
    if (!windGain || !windFilter) return;
    const now = ctx.currentTime;
    const factor =
      flying && !paused ? Math.min(1, Math.max(0, (speed - 4) / FLIGHT.superSpeed)) : 0;
    windGain.gain.setTargetAtTime(factor * 0.26, now, 0.06);
    windFilter.frequency.setTargetAtTime(200 + factor * 1350, now, 0.06);
  }

  function playTelegraph(): void {
    spawnNoise(0.12, 'bandpass', 500, 3200, 2.2, 0.18);
  }

  function playSlam(strength: number): void {
    const now = ctx.currentTime;
    const peak = Math.min(1, Math.max(0, strength)) * 0.9;
    const dur = 0.35;
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(45, now);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(Math.max(0.001, peak), now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    sub.connect(subGain).connect(masterFilter);
    sub.start(now);
    sub.stop(now + dur + 0.02);

    spawnNoise(0.22, 'lowpass', 1400, 120, 0.9, Math.max(0.001, peak));
  }

  function playGlitch(): void {
    const now = ctx.currentTime;
    const duration = 0.6;
    const steps = 12;
    const stepsPerChirp = 4;
    const stepLen = duration / steps;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    for (let i = 0; i < steps; i += 1) {
      const t = (i % stepsPerChirp) / (stepsPerChirp - 1);
      const freq = 300 * (1800 / 300) ** t;
      osc.frequency.setValueAtTime(freq, now + i * stepLen);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.setValueAtTime(0.12, now + duration - 0.03);
    gain.gain.linearRampToValueAtTime(0, now + duration);
    osc.connect(gain).connect(masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function setCodeVision(active: boolean, paused: boolean): void {
    if (!active && !codeVisionOscA) {
      return;
    }
    ensureCodeVisionNodes();
    if (!codeVisionGain) return;
    const now = ctx.currentTime;
    const target = active && !paused ? CODE_VISION.humGain : 0;
    if (target === codeVisionTarget) return;
    codeVisionTarget = target;
    codeVisionGain.gain.cancelScheduledValues(now);
    codeVisionGain.gain.setValueAtTime(codeVisionGain.gain.value, now);
    codeVisionGain.gain.linearRampToValueAtTime(target, now + 0.4);
  }

  function onGameEvent(event: GameEvent): void {
    switch (event.type) {
      case 'launch':
        spawnNoise(0.28, 'bandpass', 260, 740, 1.1, 0.32);
        break;
      case 'boom':
        playSonicBoom(1);
        break;
      case 'impact':
        playSonicBoom(Math.min(1.5, 0.7 + event.strength * 0.4));
        break;
      case 'land':
        if (event.strength > 0.15) {
          spawnNoise(0.11, 'lowpass', 320, 80, 0.8, 0.22 * event.strength);
        }
        break;
    }
  }

  return {
    resume: () => ctx.resume(),
    playWhoosh,
    playImpact,
    playParry,
    playGunshot,
    playWhiz,
    playBulletDrop,
    setBulletTime,
    setFreezeHum,
    setFlightWind,
    playTelegraph,
    playSlam,
    playGlitch,
    setCodeVision,
    onGameEvent,
  };
}
