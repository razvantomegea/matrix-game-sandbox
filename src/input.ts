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

export interface InputOptions {
  getMode: () => Mode;
  isLocked?: () => boolean;
  onToggleBulletTime?: () => void;
  onToggleHelp?: () => void;
}

export interface InputController {
  onKeyDown(e: KeyEventLike, nowMs?: number): void;
  onKeyUp(e: { code: string }): void;
  onMouseMove(e: MouseMoveLike): void;
  resetHeld(): void;
  consumeIntent(): Intent;
  attach(win: Window, doc: Document): () => void;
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

  function resetHeld(): void {
    held.clear();
    jumpQueued = false;
    doubleTapQueued = false;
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
    };

    jumpQueued = false;
    doubleTapQueued = false;
    yawDeltaAcc = 0;
    pitchDeltaAcc = 0;

    return intent;
  }

  function attach(win: Window, doc: Document): () => void {
    const handleKeyDown = (e: KeyboardEvent): void => {
      onKeyDown(e, performance.now());
    };
    const handleKeyUp = (e: KeyboardEvent): void => {
      onKeyUp(e);
    };
    const handleMouseMove = (e: MouseEvent): void => {
      onMouseMove(e);
    };
    const handleBlur = (): void => {
      resetHeld();
    };

    win.addEventListener('keydown', handleKeyDown);
    win.addEventListener('keyup', handleKeyUp);
    doc.addEventListener('mousemove', handleMouseMove);
    win.addEventListener('blur', handleBlur);

    return () => {
      win.removeEventListener('keydown', handleKeyDown);
      win.removeEventListener('keyup', handleKeyUp);
      doc.removeEventListener('mousemove', handleMouseMove);
      win.removeEventListener('blur', handleBlur);
    };
  }

  return {
    onKeyDown,
    onKeyUp,
    onMouseMove,
    resetHeld,
    consumeIntent,
    attach,
  };
}
