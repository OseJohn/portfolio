/* =============================================================================
   SITE CONFIG — behaviour you may want to tweak, without touching main.js
   =============================================================================
   Every option is optional: delete one and main.js falls back to its default.
   ========================================================================== */
window.PORTFOLIO_CONFIG = {
  /* ── Contact form API ────────────────────────────────────────────────────
     apiBaseUrl:
       ""  → same server that serves this site (recommended: the Rust backend
             serves the frontend, so this just works in dev and production).
       "https://api.yourdomain.com" → if you host the API separately.
     devApiBaseUrl: used automatically when you open the site from another
       local dev server (e.g. VS Code Live Server on :5500) or from a file.  */
  apiBaseUrl: "",
  devApiBaseUrl: "http://localhost:8080",
  contactEndpoint: "/api/contact",
  requestTimeoutMs: 15000,

  /* ── Hero typing effect ("I build ...") ─────────────────────────────────── */
  typingWords: [
    "web applications.",
    "blazing-fast Rust APIs.",
    "delightful interfaces.",
    "scalable systems.",
  ],
  typingSpeed: 65,      // ms per typed character
  deletingSpeed: 35,    // ms per deleted character
  typingPause: 1900,    // ms to hold a finished word

  /* ── Splash screen ──────────────────────────────────────────────────────── */
  splash: {
    enabled: true,
    minDuration: 2600,    // ms on the first visit
    repeatDuration: 900,  // ms on later page loads in the same browser tab
    maxDuration: 6000,    // hard cap, even if images/fonts are still loading
    statuses: ["Initializing", "Loading assets", "Compiling experience", "Rendering creativity", "Ready"],
  },

  /* ── Hero particle network ──────────────────────────────────────────────
     The most CPU-hungry effect on the page — these defaults keep it light. */
  particles: {
    enabled: true,
    density: 0.00006,   // particles per px² of hero area
    maxParticles: 70,   // cost grows with the SQUARE of this number
    linkDistance: 140,  // px — max distance for a connecting line
    mouseRadius: 160,   // px — how far the cursor pushes/links particles
    fps: 30,            // redraws per second (60 = smoother, 2× the CPU)
    maxDpr: 1.5,        // canvas sharpness cap on high-DPI screens (saves RAM)
    minWidth: 640,      // px — no particles on screens narrower than this
  },

  /* ── Testimonials carousel ──────────────────────────────────────────────── */
  carousel: {
    autoplayDelay: 6500, // ms between slides (0 disables autoplay)
  },

  /* ── Misc ───────────────────────────────────────────────────────────────── */
  customCursor: true,    // glowing cursor on mouse devices
};
