import { INPUT } from './config';
import type { Intent, Mode } from './player';

export interface KeyEventLike {
  code: string;
  repeat: boolean;
  preventDefault?: () => void;
}

export interface MouseMoveLike {
  movementX: number;
  movementY: number;
}

export interface MouseButtonLike {
  button: number;
  preventDefault?: () => void;
}

export interface CombatInput {
  punch: boolean;
  kick: boolean;
  guard: boolean;
  stopBullets: boolean;
  debugBurst: boolean;
}

export interface InputOptions {
  getMode: () => Mode;
  isLocked?: () => boolean;
  onToggleBulletTime?: () => void;
  onToggleHelp?: () => void;
  onToggleCamera?: () => void;
  onToggleDayNight?: () => void;
  onToggleRain?: () => void;
  onToggleColorGrade?: () => void;
  onToggleCodeVision?: () => void;
  onToggleGuns?: () => void;
  onToggleHero?: () => void;
}

export interface InputController {
  onKeyDown(e: KeyEventLike, nowMs?: number): void;
  onKeyUp(e: { code: string }): void;
  onMouseMove(e: MouseMoveLike): void;
  onMouseDown(e: MouseButtonLike): void;
  onMouseUp(e: { button: number }): void;
  resetHeld(): void;
  consumeIntent(): Intent;
  consumeCombatInput(): CombatInput;
  attach(win: Window, doc: Document): void;
}

export function isDoubleTap(
  prevMs: number | null,
  nowMs: number,
  windowMs: number,
): boolean {
  return prevMs !== null && nowMs >= prevMs && nowMs - prevMs <= windowMs;
}

export function createInput(options: InputOptions): InputController {
  const held = new Set<string>();
  let lastSpaceMs: number | null = null;
  let jumpQueued = false;
  let doubleTapQueued = false;
  let stuntQueued = false;
  let punchQueued = false;
  let kickQueued = false;
  let debugBurstQueued = false;
  let rightMouseHeld = false;
  let yawDeltaAcc = 0;
  let pitchDeltaAcc = 0;

  const isActive = (): boolean => (options.isLocked ? options.isLocked() : true);

  function onKeyDown(e: KeyEventLike, nowMs = performance.now()): void {
    if (!isActive()) {
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault?.();
    }

    held.add(e.code);

    if (e.repeat) {
      return;
    }

    if (e.code === 'Space') {
      jumpQueued = true;
      const mode = options.getMode();
      if (mode === 'wallrun') {
        lastSpaceMs = null;
        doubleTapQueued = false;
      } else if (isDoubleTap(lastSpaceMs, nowMs, INPUT.doubleTapMs)) {
        doubleTapQueued = true;
        lastSpaceMs = null;
      } else {
        lastSpaceMs = nowMs;
      }
      return;
    }

    if (e.code === 'KeyQ' || e.code === 'CapsLock') {
      e.preventDefault?.();
      options.onToggleBulletTime?.();
      return;
    }

    if (e.code === 'KeyH') {
      options.onToggleHelp?.();
      return;
    }

    if (e.code === 'KeyV') {
      options.onToggleCamera?.();
      return;
    }

    if (e.code === 'KeyN') {
      options.onToggleDayNight?.();
      return;
    }

    if (e.code === 'KeyR') {
      options.onToggleRain?.();
      return;
    }

    if (e.code === 'KeyG') {
      options.onToggleColorGrade?.();
      return;
    }

    if (e.code === 'KeyX') {
      options.onToggleCodeVision?.();
      return;
    }

    if (e.code === 'KeyK') {
      options.onToggleHero?.();
      return;
    }

    if (e.code === 'KeyB') {
      options.onToggleGuns?.();
      return;
    }

    if (e.code === 'KeyC') {
      stuntQueued = true;
      return;
    }

    if (e.code === 'KeyF') {
      kickQueued = true;
      return;
    }

    if (e.code === 'KeyT') {
      debugBurstQueued = true;
    }
  }

  function onKeyUp(e: { code: string }): void {
    held.delete(e.code);
  }

  function onMouseMove(e: MouseMoveLike): void {
    if (!isActive()) {
      return;
    }
    yawDeltaAcc -= e.movementX * INPUT.mouseSens;
    pitchDeltaAcc -= e.movementY * INPUT.mouseSens;
  }

  function onMouseDown(e: MouseButtonLike): void {
    if (!isActive()) {
      return;
    }
    if (e.button === 0) {
      punchQueued = true;
    } else if (e.button === 1) {
      e.preventDefault?.();
      kickQueued = true;
    } else if (e.button === 2) {
      rightMouseHeld = true;
    }
  }

  function onMouseUp(e: { button: number }): void {
    if (e.button === 2) {
      rightMouseHeld = false;
    }
  }

  function resetHeld(): void {
    held.clear();
    jumpQueued = false;
    stuntQueued = false;
    doubleTapQueued = false;
    punchQueued = false;
    kickQueued = false;
    debugBurstQueued = false;
    rightMouseHeld = false;
    yawDeltaAcc = 0;
    pitchDeltaAcc = 0;
  }

  function consumeIntent(): Intent {
    const right = (held.has('KeyD') ? 1 : 0) - (held.has('KeyA') ? 1 : 0);
    const forward = (held.has('KeyW') ? 1 : 0) - (held.has('KeyS') ? 1 : 0);

    const intent: Intent = {
      move: { x: right, z: forward },
      yawDelta: yawDeltaAcc,
      pitchDelta: pitchDeltaAcc,
      sprint: held.has('ShiftLeft') || held.has('ShiftRight'),
      jump: jumpQueued,
      doubleTap: doubleTapQueued,
      ascend: held.has('Space'),
      descend: held.has('KeyC'),
      stunt: stuntQueued,
    };

    jumpQueued = false;
    stuntQueued = false;
    doubleTapQueued = false;
    yawDeltaAcc = 0;
    pitchDeltaAcc = 0;

    return intent;
  }

  function consumeCombatInput(): CombatInput {
    const combat: CombatInput = {
      punch: punchQueued,
      kick: kickQueued,
      guard: rightMouseHeld,
      stopBullets: held.has('KeyE'),
      debugBurst: debugBurstQueued,
    };

    punchQueued = false;
    kickQueued = false;
    debugBurstQueued = false;

    return combat;
  }

  function attach(win: Window, doc: Document): void {
    win.addEventListener('keydown', (e) => {
      onKeyDown(e, performance.now());
    });
    win.addEventListener('keyup', (e) => {
      onKeyUp(e);
    });
    doc.addEventListener('mousemove', (e) => {
      onMouseMove(e);
    });
    win.addEventListener('mousedown', (e) => {
      onMouseDown(e);
    });
    win.addEventListener('mouseup', (e) => {
      onMouseUp(e);
    });
    doc.addEventListener('contextmenu', (e) => {
      if (isActive()) {
        e.preventDefault();
      }
    });
    win.addEventListener('blur', () => {
      resetHeld();
    });
  }

  return {
    onKeyDown,
    onKeyUp,
    onMouseMove,
    onMouseDown,
    onMouseUp,
    resetHeld,
    consumeIntent,
    consumeCombatInput,
    attach,
  };
}
