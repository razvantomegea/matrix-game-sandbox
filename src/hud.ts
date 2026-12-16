export interface Hud {
  setFocus(value: number): void;
  toggleControls(): void;
  setVignette(opacity: number): void;
  drawSpeedLines(intensity: number): void;
  showStartScreen(visible: boolean): void;
  showMessage(text: string): void;
  setStats(text: string): void;
}

function requireElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing #${id} in index.html`);
  }
  return element as T;
}

function createDigitalRain(canvas: HTMLCanvasElement): {
  setRunning(running: boolean): void;
} {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { setRunning() {} };
  }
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
  const focusBar = requireElement<HTMLProgressElement>('focus-bar');
  const controls = requireElement<HTMLElement>('controls');
  const vignette = requireElement<HTMLElement>('vignette');
  const speedLines = requireElement<HTMLCanvasElement>('speed-lines');
  const startScreen = requireElement<HTMLElement>('start-screen');
  const hud = requireElement<HTMLElement>('hud');
  const message = requireElement<HTMLElement>('start-message');
  const stats = requireElement<HTMLOutputElement>('stats');
  const rainCanvas = requireElement<HTMLCanvasElement>('rain-canvas');
  const rain = createDigitalRain(rainCanvas);
  const speedCtx = speedLines.getContext('2d');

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
    toggleControls() {
      controls.hidden = !controls.hidden;
    },
    setVignette(opacity) {
      vignette.style.opacity = String(opacity);
    },
    drawSpeedLines(intensity) {
      if (!speedCtx) {
        return;
      }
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
