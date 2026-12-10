// Poppins, caveira's face, served from this machine: Latin only, other
// scripts fall back to the system font
import "@fontsource/poppins/latin-400.css";
import "@fontsource/poppins/latin-400-italic.css";
import "@fontsource/poppins/latin-500.css";
import "@fontsource/poppins/latin-600.css";
import "@fontsource/poppins/latin-700.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { installCopy } from "./copy";
import { installScrollGate } from "./lib/scrollGate";
import { installPressGuard } from "./press";
import { initTheme, startThemeClock } from "./theme";
import "./styles.css";
import "./look.css";

initTheme();
// and keep it in step, for a schedule that turns the page while you work
startThemeClock();
if (navigator.userAgent.includes("Electron")) document.body.classList.add("desktop");
// a Linux desktop keeps its own title bar, so there are no traffic lights to clear
if (navigator.userAgent.includes("Linux")) document.body.classList.add("linux");
// a press that starts on a button ends on it, however far the button moves
installPressGuard();
// a capped box in the chat scrolls once you are in it, not as a flick goes past
installScrollGate();
// copying a reply puts the markdown back, numbers and all
installCopy();

// A file dropped outside a drop zone must never navigate the window to the
// file (which would blank the whole app); targeted handlers run first and
// this only eats what they didn't take.
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());

// The typeface is a web font, and a page drawn before it arrives is drawn
// in a fallback and then redrawn — the flash at launch. The file is served
// from this machine, so waiting for it costs milliseconds; the wait is
// capped so a font that never comes cannot keep the window blank.
const FONT_WAIT_MS = 1500;
void Promise.race([
  document.fonts.load('1em "Poppins"').catch(() => []),
  new Promise((resolve) => setTimeout(resolve, FONT_WAIT_MS)),
]).then(() => {
  createRoot(document.getElementById("root")!).render(<App />);
});
