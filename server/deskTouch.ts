/**
 * A screen's page under a finger (serveDeskView, server/desks.ts). The
 * element takes a pointer as a mouse; on a phone that makes every touch a
 * press and leaves no way to zoom or scroll. This sits in front of it, for
 * touches alone — a mouse or a trackpad still goes straight through:
 *
 *   tap                  a click where it landed
 *   one finger, moved    a drag (or held a moment first, then moved)
 *   two fingers, pinched zoom in on the picture, and move about in it
 *   two fingers, moved   scroll the screen — or, zoomed in, move about
 *
 * and gives the phone's own keyboard a way in: ruriType(text) and
 * ruriKey(name) send what the phone typed, as the element's keys would.
 * Plain JavaScript in a string: it runs in the page, not here.
 */
export const DESK_TOUCH_SCRIPT = `(() => {
  const desk = document.querySelector("phaethon-desk");
  if (!desk) return;
  const canvas = () => desk.shadowRoot && desk.shadowRoot.querySelector("canvas");
  const TAP_MOVE = 8, HOLD_MS = 160, MAX_ZOOM = 5, NOTCH = 2.2;
  const touches = new Map();
  let mode = "idle", timer = 0, start = null;
  let scale = 1, tx = 0, ty = 0, gesture = null;

  const send = (type, x, y, buttons) => {
    const c = canvas();
    if (!c) return;
    c.dispatchEvent(new PointerEvent(type, {
      pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons,
      clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true,
    }));
  };
  const press = () => { mode = "drag"; clearTimeout(timer); send("pointerdown", start.x, start.y, 1); };

  // the picture alone is zoomed, inside its own stage: the bar over it,
  // with Take over and Hand back, stays where it is
  // where the picture is drawn when not zoomed: its stage, and its place in it
  const box = () => {
    const c = canvas();
    const stage = c.parentElement.getBoundingClientRect();
    return { left: stage.left + c.offsetLeft, top: stage.top + c.offsetTop, width: c.offsetWidth, height: c.offsetHeight };
  };
  const place = (animate) => {
    const c = canvas();
    if (!c) return;
    const b = box();
    tx = Math.min(0, Math.max(b.width - b.width * scale, tx));
    ty = Math.min(0, Math.max(b.height - b.height * scale, ty));
    c.style.transition = animate ? "transform .24s cubic-bezier(.2,.8,.2,1)" : "none";
    c.style.transformOrigin = "0 0";
    c.style.transform = scale === 1 ? "" : "translate(" + tx + "px," + ty + "px) scale(" + scale + ")";
  };
  const pair = () => {
    const [a, b] = [...touches.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
  };

  const onCanvas = (e) => e.pointerType === "touch" && e.composedPath()[0] === canvas();
  const stop = (e) => { e.stopImmediatePropagation(); e.preventDefault(); };

  addEventListener("pointerdown", (e) => {
    if (!onCanvas(e)) return;
    stop(e);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 1) {
      mode = "pending";
      start = { x: e.clientX, y: e.clientY };
      timer = setTimeout(() => { if (mode === "pending") press(); }, HOLD_MS);
    } else if (touches.size === 2) {
      clearTimeout(timer);
      if (mode === "drag") send("pointerup", start.x, start.y, 0);
      mode = "gesture";
      const p = pair();
      gesture = { ...p, scale, kind: null, wheel: { x: 0, y: 0 } };
    }
  }, true);

  addEventListener("pointermove", (e) => {
    if (!touches.has(e.pointerId)) return;
    stop(e);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (mode === "pending" && Math.hypot(e.clientX - start.x, e.clientY - start.y) > TAP_MOVE) press();
    if (mode === "drag") { send("pointermove", e.clientX, e.clientY, 1); start = { x: e.clientX, y: e.clientY }; return; }
    if (mode !== "gesture" || touches.size < 2) return;
    const p = pair();
    if (!gesture.kind) {
      if (Math.abs(p.d - gesture.d) > 14) gesture.kind = "pinch";
      else if (Math.hypot(p.x - gesture.x, p.y - gesture.y) > 10) gesture.kind = scale > 1 ? "pan" : "scroll";
      else return;
    }
    if (gesture.kind === "scroll") {
      gesture.wheel.x += (gesture.x - p.x) * NOTCH;
      gesture.wheel.y += (gesture.y - p.y) * NOTCH;
      const c = canvas();
      if (c && (Math.abs(gesture.wheel.y) >= 1 || Math.abs(gesture.wheel.x) >= 1)) {
        c.dispatchEvent(new WheelEvent("wheel", {
          deltaX: gesture.wheel.x, deltaY: gesture.wheel.y, deltaMode: 0,
          clientX: p.x, clientY: p.y, bubbles: true, cancelable: true, composed: true,
        }));
        gesture.wheel = { x: 0, y: 0 };
      }
    } else {
      const next = gesture.kind === "pinch" ? Math.min(MAX_ZOOM, Math.max(1, gesture.scale * p.d / gesture.d)) : scale;
      // the point under the fingers stays under them, wherever they go
      const b = box();
      tx = p.x - b.left - ((gesture.x - b.left - tx) / scale) * next;
      ty = p.y - b.top - ((gesture.y - b.top - ty) / scale) * next;
      scale = next;
      place(false);
    }
    gesture.x = p.x;
    gesture.y = p.y;
    if (gesture.kind === "pinch") { gesture.d = p.d; gesture.scale = scale; }
  }, true);

  const lift = (e) => {
    if (!touches.has(e.pointerId)) return;
    stop(e);
    touches.delete(e.pointerId);
    if (mode === "pending") {
      clearTimeout(timer);
      send("pointerdown", start.x, start.y, 1);
      send("pointerup", start.x, start.y, 0);
    } else if (mode === "drag") {
      send("pointerup", e.clientX, e.clientY, 0);
    } else if (mode === "gesture" && scale < 1.08 && scale !== 1) {
      scale = 1; tx = 0; ty = 0; place(true);
    }
    // a finger left over from two does nothing until it is lifted too
    mode = touches.size === 0 ? "idle" : "spent";
  };
  addEventListener("pointerup", lift, true);
  addEventListener("pointercancel", lift, true);
  addEventListener("resize", () => place(false));

  const key = (name) => {
    const c = canvas();
    if (c) c.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, composed: true }));
  };
  window.ruriKey = key;
  window.ruriType = (text) => {
    for (const ch of text) {
      if (ch === "\\n") key("Enter");
      else if (ch.length === 1) key(ch);
      else {
        // a character the keys can't spell (an emoji) goes as a paste
        const c = canvas();
        if (!c) continue;
        const data = new DataTransfer();
        data.setData("text/plain", ch);
        c.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true, composed: true }));
      }
    }
  };
})();`;

/**
 * A screen's page inside the phone's app (ios/Ruri/Views/ScreenView.swift),
 * which draws its own controls: the element's bar, its messages over the
 * picture and its toasts are hidden, and what they would have said goes to
 * the app instead (`webkit.messageHandlers.ruri`), as
 * `{ kind: "state", state, error? }`, `{ kind: "fps", fps }` once a second,
 * `{ kind: "held", held }` and `{ kind: "notice", message }`. The app takes
 * and hands back the desk with ruriTake() and ruriHandBack(). In any other
 * page (a window's frame) it does nothing.
 */
export const DESK_PHONE_SCRIPT = `(() => {
  const app = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.ruri;
  const desk = document.querySelector("phaethon-desk");
  if (!app || !desk) return;
  const tell = (m) => { try { app.postMessage(m); } catch (e) { /* the app went */ } };
  desk.removeAttribute("controls");
  const quiet = new CSSStyleSheet();
  quiet.replaceSync(".bar,.overlay,.toast{display:none!important}");
  desk.shadowRoot.adoptedStyleSheets = [...desk.shadowRoot.adoptedStyleSheets, quiet];
  let frames = 0;
  desk.addEventListener("phaethon-state", (e) => tell({ kind: "state", state: e.detail.state, error: e.detail.error || null, retrying: !!e.detail.attempt }));
  desk.addEventListener("phaethon-frame", () => frames++);
  desk.addEventListener("phaethon-takeover", (e) => tell({ kind: "held", held: !!e.detail.held }));
  desk.addEventListener("phaethon-notice", (e) => tell({ kind: "notice", message: String(e.detail.message || "") }));
  setInterval(() => { tell({ kind: "fps", fps: frames }); frames = 0; }, 1000);
  const ask = (p) => p.catch((e) => tell({ kind: "notice", message: String(e && e.message || e) }));
  window.ruriTake = () => ask(desk.takeOver());
  window.ruriHandBack = () => ask(desk.handBack());
})();`;
