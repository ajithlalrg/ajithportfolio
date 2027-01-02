/**
 * The controls: keyboard, mouse, gamepad and the touch buttons of the page, all turned into the same few values.
 * Whatever was touched last decides which prompts the HUD shows.
 */
import type { Action, InputApi, ModuleFactory } from "./types";
import { BINDINGS, COUNT, DIRS, KEY_ACTIONS, PLAY_ONLY, SLOT, curve, easeSteer, isGameKey, keyId, mapPad, padFrame, repeats } from "./input/maps";
import { clamp } from "./util";

/** Radians of view for one pixel of mouse travel, and of a finger's. */
const MOUSE_LOOK = 0.0024;
const TOUCH_LOOK = 0.0052;
/** Radians a second with the right stick hard over. */
const PAD_LOOK_X = 3.1;
const PAD_LOOK_Y = 1.9;
/** The browser swallows the Escape that frees the mouse, and some send it as well: within this long the two count as one. */
const ESCAPE_ECHO = 150;

type TouchHold = "gas" | "brake" | "handbrake" | "boost" | "sprint";
type Device = InputApi["device"];

const factory: ModuleFactory = (g) => {
  const canvas = g.canvas;
  const root: Element = canvas.closest(".dl-game") ?? canvas.parentElement ?? canvas;

  /* Keys that are down, by name, and for every action how many keys hold it. */
  const keys = new Set<string>();
  const keyHeld = new Uint8Array(COUNT);
  const touchHeld = new Uint8Array(COUNT);
  /** pressed since the last frame, and in this frame */
  const queued = new Uint8Array(COUNT);
  const now = new Uint8Array(COUNT);
  /** a direction tapped and let go between two frames still counts once */
  const tapped = new Uint8Array(DIRS.length);
  /** how long each direction has been held, or -1 */
  const dirFor = new Float32Array(DIRS.length).fill(-1);
  /** directions that were already down when a menu opened or closed: they wait for a fresh press */
  const stale = new Uint8Array(DIRS.length);

  /** 1 at the places of the four directions: those press through the repeat timers, not on their own */
  const isDir = new Uint8Array(COUNT);
  for (const a of DIRS) isDir[SLOT[a]] = 1;

  const pad = padFrame();
  const padWas = new Uint8Array(COUNT);
  let padHad = false;
  let wasFoot = true;
  const padButtons = new Float32Array(17);
  const padAxes = new Float32Array(4);
  let padIndex = -1;
  let padSeek = 0;
  let padClickWas = false;
  let sprintLatch = false;
  let lastRumble = 0;

  let mouseX = 0;
  let mouseY = 0;
  let mouseFire = false;
  let dragging = false;
  let locked = false;
  let lockErrors = 0;
  let everLocked = false;
  /** until this moment a refused hold of the mouse is not held against the browser (the game asked without being clicked) */
  let forgive = 0;
  let lastClick = -1e9;
  /** the game let go of the mouse itself (a menu opened) and takes it back when the menu closes */
  let relock = false;
  let selfExit = false;
  let lockLostAt = -1e9;
  let escapeAt = -1e9;
  let lastTouch = -1e9;

  let stickX = 0;
  let stickY = 0;
  let touchLookX = 0;
  let touchLookY = 0;
  const touchHolds: Record<TouchHold, boolean> = { gas: false, brake: false, handbrake: false, boost: false, sprint: false };

  let steer = 0;
  let wasMenu = false;
  let slotQueued = 0;
  let wheelAt = -1e9;
  let unlocked = false;

  const see = (device: Device) => {
    if (api.device === device) return;
    api.device = device;
    g.ui.set({ device });
  };
  /** Browsers only let sound start from a key or a tap: the first one is passed on. */
  const gesture = () => {
    if (unlocked || !g.audio) return;
    unlocked = true;
    try {
      g.audio.unlock();
    } catch (err) {
      g.warn("audio.unlock", err);
    }
  };

  const releaseAll = () => {
    keys.clear();
    keyHeld.fill(0);
    touchHeld.fill(0);
    tapped.fill(0);
    dirFor.fill(-1);
    stale.fill(0);
    mouseFire = false;
    dragging = false;
    sprintLatch = false;
    stickX = stickY = 0;
    touchLookX = touchLookY = mouseX = mouseY = 0;
    touchHolds.gas = touchHolds.brake = touchHolds.handbrake = touchHolds.boost = touchHolds.sprint = false;
    steer = 0;
  };

  /* --------------------------------------------------------------- keyboard */

  const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
  const clickable = (t: EventTarget | null) => t instanceof Element && t.closest("button, a[href], summary, label, [role='button'], [role='slider']") !== null;

  const onKeyDown = (e: KeyboardEvent) => {
    // shortcuts of the browser and the system are never the game's: and while Cmd is down, other keys never report being let go
    if (e.metaKey || e.ctrlKey || e.altKey) {
      if (keys.size) releaseAll();
      return;
    }
    const id = keyId(e.code, e.key);
    if (!isGameKey(id) || (typing(e.target) && id !== "Escape")) return;
    // the page must not scroll or move focus under the game; Enter is left alone so that a focused button still works
    if (id !== "Enter" && id !== "NumpadEnter") e.preventDefault();
    if (e.repeat || keys.has(id)) return;
    see("keyboard");
    gesture();
    if (id === "Escape") {
      if (performance.now() - lockLostAt < ESCAPE_ECHO) return;
      escapeAt = performance.now();
    }
    keys.add(id);
    const actions = KEY_ACTIONS[id];
    if (!actions) return;
    for (const a of actions) {
      const slot = SLOT[a];
      keyHeld[slot]++;
      const dir = DIRS.indexOf(a);
      if (dir >= 0) tapped[dir] = 1;
      else queued[slot] = 1;
    }
    if (id === "Digit1" || id === "Numpad1") slotQueued = 1;
    else if (id === "Digit2" || id === "Numpad2") slotQueued = 2;
    else if (id === "Digit3" || id === "Numpad3") slotQueued = 3;
    else if (id === "Digit4" || id === "Numpad4") slotQueued = 4;
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === "Meta") {
      releaseAll();
      return;
    }
    const id = keyId(e.code, e.key);
    if (!keys.delete(id)) return;
    const actions = KEY_ACTIONS[id];
    if (actions) for (const a of actions) if (keyHeld[SLOT[a]] > 0) keyHeld[SLOT[a]]--;
  };

  /* ------------------------------------------------------------------ mouse */

  const fromTouch = () => performance.now() - lastTouch < 800;
  const wantsCursor = () => api.menu || g.paused || g.ui.get().card !== null || g.ui.get().fail !== null;
  const lockFailed = () => {
    if (performance.now() > forgive) lockErrors++;
  };
  /** Asks to hold the mouse. unasked: nobody clicked the game just now, so a refusal means nothing. */
  const lock = (unasked = false) => {
    // a browser that has refused from the start is not asked again: there the button drags and fires
    if (!canvas.requestPointerLock || (lockErrors >= 2 && !everLocked)) return false;
    if (unasked) forgive = performance.now() + 600;
    try {
      // newer browsers answer with a promise, older ones with an event: both ends are listened to
      void Promise.resolve(canvas.requestPointerLock() as unknown).catch(lockFailed);
      return true;
    } catch {
      lockFailed();
      return false;
    }
  };
  const onAnyClick = () => {
    lastClick = performance.now();
  };
  const onMouseDown = (e: MouseEvent) => {
    if (fromTouch() || wantsCursor()) return;
    const t = e.target;
    if (t !== canvas && (!(t instanceof Node) || !root.contains(t) || clickable(t))) return;
    see("keyboard");
    gesture();
    // a button clicked earlier must not keep the keyboard: Space would press it again
    const focus = document.activeElement;
    if (focus instanceof HTMLElement && focus !== document.body && clickable(focus)) focus.blur();
    if (e.button !== 0) {
      dragging = true;
      return;
    }
    if (locked) {
      mouseFire = true;
      queued[SLOT.fire] = 1;
      return;
    }
    dragging = true;
    // the click that takes hold of the mouse is not a shot; where the mouse cannot be held, the button fires and drags at once
    if (!lock()) {
      mouseFire = true;
      queued[SLOT.fire] = 1;
    }
  };
  /** The wheel turns through the tools: one notch, one tool, however fast it spins. */
  const onWheel = (e: WheelEvent) => {
    if (wantsCursor() || e.ctrlKey || Math.abs(e.deltaY) < 1 || performance.now() - wheelAt < 140) return;
    const t = e.target;
    if (t !== canvas && (!(t instanceof Node) || !root.contains(t))) return;
    wheelAt = performance.now();
    queued[SLOT.weapon] = 1;
    slotQueued = e.deltaY > 0 ? 0 : -1;
  };
  const onMouseMove = (e: MouseEvent) => {
    if ((!locked && !dragging) || fromTouch()) return;
    // some browsers report one huge jump when the mouse is taken: no real hand moves this far between two events
    mouseX += clamp(e.movementX || 0, -300, 300);
    mouseY += clamp(e.movementY || 0, -300, 300);
  };
  const onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) mouseFire = false;
    if (e.buttons === 0) dragging = false;
  };
  const onLockChange = () => {
    const had = locked;
    locked = document.pointerLockElement === canvas;
    if (locked) {
      everLocked = true;
      relock = false;
      dragging = false;
      return;
    }
    mouseFire = false;
    if (!had) return;
    if (selfExit) {
      selfExit = false;
      return;
    }
    // the player pressed Escape, which the browser kept for itself: it still means what Escape means
    if (!wantsCursor() && performance.now() - escapeAt > ESCAPE_ECHO) {
      lockLostAt = performance.now();
      for (const a of KEY_ACTIONS.Escape) queued[SLOT[a]] = 1;
    }
  };
  const onLockError = () => lockFailed();
  const onContextMenu = (e: Event) => e.preventDefault();
  const onTouchStart = () => {
    lastTouch = performance.now();
  };
  const onBlur = () => releaseAll();
  const onHide = () => {
    if (document.hidden) releaseAll();
  };

  /* ---------------------------------------------------------------- gamepad */

  let padCount = 0;
  const onPadChange = () => {
    padSeek = 0;
    padCount = -1;
  };
  /** Reads the pad that is in use into "pad". False when there is none. */
  const readPad = (onFoot: boolean, menu: boolean, dt: number): boolean => {
    // asking the browser for its pads makes a new list every time: without a pad it is asked only now and then
    if (padCount === 0) {
      padSeek -= dt;
      if (padSeek > 0) return false;
      padSeek = 1.5;
    }
    let pads: (Gamepad | null)[];
    try {
      pads = navigator.getGamepads ? navigator.getGamepads() : [];
    } catch {
      pads = [];
    }
    padCount = 0;
    let found: Gamepad | null = null;
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (!p || !p.connected || p.buttons.length < 10) continue;
      padCount++;
      // the one already in hand stays; failing that, the first laid out in the standard way, then any
      if (p.index === padIndex || !found || (found.index !== padIndex && found.mapping !== "standard" && p.mapping === "standard")) found = p;
    }
    if (!found) {
      padIndex = -1;
      return false;
    }
    padIndex = found.index;
    for (let i = 0; i < 17; i++) padButtons[i] = found.buttons[i]?.value ?? 0;
    for (let i = 0; i < 4; i++) padAxes[i] = found.axes[i] ?? 0;
    mapPad(padButtons, padAxes, onFoot, menu, pad);
    return true;
  };

  const api: InputApi = {
    moveX: 0,
    moveY: 0,
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    boost: false,
    sprint: false,
    lookX: 0,
    lookY: 0,
    device: matchMedia("(hover: none) and (pointer: coarse)").matches ? "touch" : "keyboard",
    menu: false,
    bindings: BINDINGS,
    weaponSlot: 0,
    pressed: (a: Action) => now[SLOT[a]] === 1 && !(api.menu && PLAY_ONLY[SLOT[a]] === 1),
    held(a: Action) {
      const slot = SLOT[a];
      if (api.menu && PLAY_ONLY[slot] === 1) return false;
      return keyHeld[slot] > 0 || touchHeld[slot] === 1 || (padIndex >= 0 && pad.held[slot] === 1) || (a === "fire" && mouseFire);
    },
    rumble(strong, weak, ms) {
      if (!g.save.data.settings.vibration || ms <= 0) return;
      const t = performance.now();
      if (t - lastRumble < 40) return;
      lastRumble = t;
      try {
        if (api.device === "gamepad" && padIndex >= 0) {
          const p = navigator.getGamepads()[padIndex];
          const motor = p?.vibrationActuator as GamepadHapticActuator | undefined;
          if (motor && typeof motor.playEffect === "function") {
            void motor.playEffect("dual-rumble", { duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1) }).catch(() => {});
          }
        } else if (api.device === "touch" && typeof navigator.vibrate === "function") {
          // a phone has one motor: the stronger of the two sets how long it buzzes
          const most = Math.max(strong, weak);
          if (most > 0.25) navigator.vibrate(Math.round(Math.min(ms, 400) * clamp(most, 0, 1)));
        }
      } catch {
        // no motor, no matter
      }
    },
    touch: {
      stick(x, y) {
        stickX = clamp(x, -1, 1);
        stickY = clamp(y, -1, 1);
        if (x !== 0 || y !== 0) see("touch");
      },
      look(dx, dy) {
        touchLookX += dx;
        touchLookY += dy;
        see("touch");
      },
      button(name, down) {
        if (down) {
          see("touch");
          gesture();
        }
        if (name === "gas" || name === "brake" || name === "handbrake" || name === "boost" || name === "sprint") {
          touchHolds[name] = down;
          return;
        }
        const slot = SLOT[name];
        if (slot === undefined) return;
        if (down && touchHeld[slot] === 0) {
          const dir = DIRS.indexOf(name);
          if (dir >= 0) tapped[dir] = 1;
          else queued[slot] = 1;
        }
        touchHeld[slot] = down ? 1 : 0;
      },
    },

    update() {
      const dt = Math.min(0.1, g.realDt > 0 ? g.realDt : 1 / 60);
      const menu = api.menu;
      const foot = g.player ? g.player.mode === "foot" : true;

      if (menu !== wasMenu) {
        wasMenu = menu;
        sprintLatch = false;
        steer = 0;
        // whatever is held across the change has had its say: nothing scrolls a menu that has only just opened
        padWas.fill(1);
        for (let d = 0; d < DIRS.length; d++) {
          stale[d] = dirFor[d] >= 0 ? 1 : 0;
          dirFor[d] = -1;
        }
        if (!menu) {
          const focus = document.activeElement;
          if (focus instanceof HTMLElement && focus !== document.body && root.contains(focus) && clickable(focus)) focus.blur();
          // a menu closed with a click (Start, Resume): the same click may as well take hold of the mouse
          if (api.device === "keyboard" && !locked && !relock && performance.now() - lastClick < 900) relock = true;
        }
      }
      if (foot !== wasFoot) {
        wasFoot = foot;
        // the trigger that was the accelerator is not a shot the moment the player steps out
        padWas[SLOT.fire] = 1;
      }
      // menus, cards and the fail panel need the pointer back; the game takes it again when they close
      const cursor = wantsCursor();
      if (locked && cursor) {
        selfExit = true;
        relock = true;
        document.exitPointerLock();
      } else if (relock && !cursor && !locked) {
        relock = false;
        if (api.device === "keyboard") lock(true);
      }

      /* presses: keys and touch were queued by their events, the pad is compared with its last reading */
      for (let i = 0; i < COUNT; i++) {
        now[i] = queued[i];
        queued[i] = 0;
      }
      api.weaponSlot = slotQueued;
      slotQueued = 0;

      const hasPad = readPad(foot, menu, dt);
      if (hasPad) {
        if (pad.active) see("gamepad");
        padHad = true;
        for (let i = 0; i < COUNT; i++) {
          const held = pad.held[i];
          if (held && !padWas[i] && !isDir[i]) now[i] = 1;
          padWas[i] = held;
        }
        // clicking the left stick starts a sprint that lasts until the stick comes back to the middle
        if (pad.click && !padClickWas) sprintLatch = !sprintLatch;
        padClickWas = pad.click;
        if (Math.hypot(pad.moveX, pad.moveY) < 0.25) sprintLatch = false;
      } else if (padHad) {
        padHad = false;
        padClickWas = false;
        padWas.fill(0);
        sprintLatch = false;
      }

      /* directions: once when pressed, then again and again while held */
      for (let d = 0; d < DIRS.length; d++) {
        const slot = SLOT[DIRS[d]];
        const held = keyHeld[slot] > 0 || touchHeld[slot] === 1 || (hasPad && pad.held[slot] === 1);
        const tap = tapped[d] === 1;
        tapped[d] = 0;
        if (!held && !tap) {
          dirFor[d] = -1;
          stale[d] = 0;
          continue;
        }
        if (stale[d]) {
          // a fresh tap on a key that was held before the change is a new press
          if (!tap) continue;
          stale[d] = 0;
        }
        if (dirFor[d] < 0 || tap) {
          now[slot] = 1;
          dirFor[d] = held ? 0 : -1;
        } else {
          if (repeats(dirFor[d], dirFor[d] + dt)) now[slot] = 1;
          dirFor[d] += dt;
        }
      }

      /* the look: what the mouse and the finger moved since the last frame, and what the stick asks for now */
      let lookX = mouseX * MOUSE_LOOK + touchLookX * TOUCH_LOOK;
      let lookY = -(mouseY * MOUSE_LOOK + touchLookY * TOUCH_LOOK);
      mouseX = mouseY = touchLookX = touchLookY = 0;
      if (hasPad) {
        lookX += pad.lookX * PAD_LOOK_X * dt;
        lookY += pad.lookY * PAD_LOOK_Y * dt;
      }
      if (g.save.data.settings.invertY) lookY = -lookY;

      if (menu) {
        api.moveX = api.moveY = api.throttle = api.brake = api.steer = api.lookX = api.lookY = 0;
        api.handbrake = api.boost = api.sprint = false;
        return;
      }

      const kx = (keyHeld[SLOT.right] > 0 ? 1 : 0) - (keyHeld[SLOT.left] > 0 ? 1 : 0);
      const ky = (keyHeld[SLOT.up] > 0 ? 1 : 0) - (keyHeld[SLOT.down] > 0 ? 1 : 0);
      // a car's wheel does not jump from lock to lock: the keys lean on it
      steer = easeSteer(steer, -kx, dt);

      let mx = kx + stickX;
      let my = ky + stickY;
      let st = steer - curve(stickX, 1.4);
      let gas = ky > 0 || touchHolds.gas ? 1 : 0;
      let brake = ky < 0 || touchHolds.brake ? 1 : 0;
      let handbrake = keys.has("Space") || touchHolds.handbrake;
      const fast = keys.has("ShiftLeft") || keys.has("ShiftRight");
      let boost = fast || touchHolds.boost;
      let sprint = fast || touchHolds.sprint;
      if (hasPad) {
        mx += pad.moveX;
        my += pad.moveY;
        st += pad.steer;
        gas = Math.max(gas, pad.throttle);
        brake = Math.max(brake, pad.brake);
        handbrake = handbrake || pad.handbrake;
        boost = boost || pad.shoulder;
        sprint = sprint || pad.shoulder || sprintLatch;
      }
      // two keys at once must not be faster than one
      const len = Math.hypot(mx, my);
      if (len > 1) {
        mx /= len;
        my /= len;
      }
      api.moveX = mx;
      api.moveY = my;
      api.steer = clamp(st, -1, 1);
      api.throttle = gas;
      api.brake = brake;
      api.handbrake = handbrake;
      api.boost = boost;
      api.sprint = sprint;
      api.lookX = lookX;
      api.lookY = lookY;
    },

    dispose() {
      removeEventListener("keydown", onKeyDown);
      removeEventListener("keyup", onKeyUp);
      removeEventListener("mousedown", onAnyClick, true);
      removeEventListener("mousedown", onMouseDown);
      removeEventListener("mousemove", onMouseMove);
      removeEventListener("wheel", onWheel);
      removeEventListener("mouseup", onMouseUp);
      removeEventListener("blur", onBlur);
      removeEventListener("touchstart", onTouchStart, true);
      removeEventListener("gamepadconnected", onPadChange);
      removeEventListener("gamepaddisconnected", onPadChange);
      document.removeEventListener("visibilitychange", onHide);
      document.removeEventListener("pointerlockchange", onLockChange);
      document.removeEventListener("pointerlockerror", onLockError);
      canvas.removeEventListener("contextmenu", onContextMenu);
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      releaseAll();
    },
  };

  addEventListener("keydown", onKeyDown);
  addEventListener("keyup", onKeyUp);
  addEventListener("mousedown", onAnyClick, true);
  addEventListener("mousedown", onMouseDown);
  addEventListener("mousemove", onMouseMove);
  addEventListener("wheel", onWheel, { passive: true });
  addEventListener("mouseup", onMouseUp);
  addEventListener("blur", onBlur);
  addEventListener("touchstart", onTouchStart, { passive: true, capture: true });
  addEventListener("gamepadconnected", onPadChange);
  addEventListener("gamepaddisconnected", onPadChange);
  document.addEventListener("visibilitychange", onHide);
  document.addEventListener("pointerlockchange", onLockChange);
  document.addEventListener("pointerlockerror", onLockError);
  canvas.addEventListener("contextmenu", onContextMenu);
  if (api.device !== g.ui.get().device) g.ui.set({ device: api.device });

  return { input: api };
};

export default factory;
