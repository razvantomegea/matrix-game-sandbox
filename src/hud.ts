import { get2dContext } from './canvas';

export type CrosshairState = 'idle' | 'hit' | 'parry' | 'guard' | 'palm';

export interface Hud {
  setFocus(value: number): void;
  setHealth(value: number): void;
  setCrosshairState(state: CrosshairState): void;
  toggleControls(): void;
  setVignette(opacity: number): void;
  drawSpeedLines(intensity: number): void;
  showStartScreen(visible: boolean): void;
  showMessage(text: string): void;
  setStats(text: string): void;
}

export function requireElement<T extends Element>(
  id: string,
  elementClass: abstract new (...args: never[]) => T,
): T {
  const element = document.getElementById(id);
  if (!(element instanceof elementClass)) {
    throw new Error(`Missing or invalid #${id} in index.html`);
  }
  return element;
}

function createDigitalRain(canvas: HTMLCanvasElement): {
  setRunning(running: boolean): void;
} {
  const ctx = get2dContext(canvas);
  const fontSize = 16;
  let drops: number[] = [];
  let frameId: number | null = null;

  const resize = (): void => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    drops = new Array(Math.ceil(canvas.width / fontSize)).fill(0);
  };
  resize();
  window.addEventListener('resize', resize);

  const glyphs = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿ0123456789';
  const draw = (): void => {
    ctx.fillStyle = 'rgba(2, 6, 4, 0.08)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#39ff88';
    ctx.font = `${fontSize}px monospace`;
    for (let i = 0; i < drops.length; i += 1) {
      const glyph = glyphs.charAt(Math.floor(Math.random() * glyphs.length));
      const y = drops[i] ?? 0;
      ctx.fillText(glyph, i * fontSize, y * fontSize);
      drops[i] = y * fontSize > canvas.height && Math.random() > 0.975 ? 0 : y + 1;
    }
    frameId = requestAnimationFrame(draw);
  };

  return {
    setRunning(running) {
      if (running && frameId === null) {
        draw();
      } else if (!running && frameId !== null) {
        cancelAnimationFrame(frameId);
        frameId = null;
      }
    },
  };
}

export function createHud(): Hud {
  const focusBar = requireElement('focus-bar', HTMLProgressElement);
  const healthBar = requireElement('health-bar', HTMLProgressElement);
  const crosshair = requireElement('crosshair', HTMLElement);
  const controls = requireElement('controls', HTMLElement);
  const vignette = requireElement('vignette', HTMLElement);
  const speedLines = requireElement('speed-lines', HTMLCanvasElement);
  const startScreen = requireElement('start-screen', HTMLElement);
  const hud = requireElement('hud', HTMLElement);
  const message = requireElement('start-message', HTMLElement);
  const stats = requireElement('stats', HTMLOutputElement);
  const rainCanvas = requireElement('rain-canvas', HTMLCanvasElement);
  const rain = createDigitalRain(rainCanvas);
  const speedCtx = get2dContext(speedLines);
  let lastCrosshairState: CrosshairState = 'idle';

  const resizeSpeedLines = (): void => {
    speedLines.width = window.innerWidth;
    speedLines.height = window.innerHeight;
  };
  resizeSpeedLines();
  window.addEventListener('resize', resizeSpeedLines);

  return {
    setFocus(value) {
      focusBar.value = value;
    },
    setHealth(value) {
      healthBar.value = Math.max(0, Math.min(1, value));
    },
    setCrosshairState(state) {
      if (state !== lastCrosshairState) {
        lastCrosshairState = state;
        crosshair.dataset.state = state;
      }
    },
    toggleControls() {
      controls.hidden = !controls.hidden;
    },
    setVignette(opacity) {
      vignette.style.opacity = String(opacity);
    },
    drawSpeedLines(intensity) {
      speedCtx.clearRect(0, 0, speedLines.width, speedLines.height);
      if (intensity <= 0.01) {
        return;
      }
      const cx = speedLines.width / 2;
      const cy = speedLines.height / 2;
      const count = Math.floor(60 * intensity);
      speedCtx.strokeStyle = `rgba(184, 255, 214, ${0.5 * intensity})`;
      speedCtx.lineWidth = 1.5;
      for (let i = 0; i < count; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        const inner = 0.35 + Math.random() * 0.3;
        const outer = inner + 0.15 + Math.random() * 0.25;
        const reach = Math.hypot(cx, cy);
        speedCtx.beginPath();
        speedCtx.moveTo(
          cx + Math.cos(angle) * reach * inner,
          cy + Math.sin(angle) * reach * inner,
        );
        speedCtx.lineTo(
          cx + Math.cos(angle) * reach * outer,
          cy + Math.sin(angle) * reach * outer,
        );
        speedCtx.stroke();
      }
    },
    showStartScreen(visible) {
      startScreen.hidden = !visible;
      hud.hidden = visible;
      rain.setRunning(visible);
    },
    showMessage(text) {
      message.textContent = text;
    },
    setStats(text) {
      stats.hidden = text.length === 0;
      stats.textContent = text;
    },
  };
}
