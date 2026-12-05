/* =============================================================================
   PORTFOLIO — main.js  (vanilla JavaScript, no dependencies)
   =============================================================================
   Content settings live in config.js. This file wires up the interactivity.
   Each feature is a self-contained init function; they're all started at the
   bottom of the file (see "BOOT"). To disable a feature, comment out its
   line there.

   TABLE OF CONTENTS
     00  Config & helpers
     01  Theme toggle (dark / light, circular reveal via View Transitions)
     02  Splash screen
     03  Text scramble effect
     04  Custom cursor
     05  Scroll effects (progress bar, header, back-to-top, timeline line)
     06  Navigation (mobile menu + scrollspy)
     07  Hero particle network (canvas)
     08  Hero typing effect
     09  Scroll reveal (+ pausing off-screen animations)
     10  Animated counters
     11  Skill bars
     12  3D tilt
     13  Magnetic buttons
     14  Spotlight cards
     15  Marquee
     16  Experience tabs
     17  Projects filter & modal
     18  Testimonials carousel
     19  Toast notifications
     20  Contact form (talks to the Rust API)
     21  Footer year & console greeting
     22  BOOT
   ========================================================================== */
(() => {
  "use strict";

  /* 00 ── CONFIG & HELPERS ─────────────────────────────────────────────── */
  const USER = window.PORTFOLIO_CONFIG || {};
  const CONFIG = {
    apiBaseUrl: "",
    devApiBaseUrl: "http://localhost:8080",
    contactEndpoint: "/api/contact",
    requestTimeoutMs: 15000,
    typingWords: ["web applications."],
    typingSpeed: 65,
    deletingSpeed: 35,
    typingPause: 1900,
    customCursor: true,
    ...USER,
    // nested groups are merged key-by-key so partial overrides work
    splash: { enabled: true, minDuration: 2600, repeatDuration: 900, maxDuration: 6000, statuses: ["Initializing", "Ready"], ...USER.splash },
    particles: { enabled: true, density: 0.00006, maxParticles: 70, linkDistance: 140, mouseRadius: 160, fps: 30, maxDpr: 1.5, minWidth: 640, ...USER.particles },
    carousel: { autoplayDelay: 6500, ...USER.carousel },
  };

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));
  const root = document.documentElement;
  const body = document.body;

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const prefersReducedMotion = () => reducedMotionQuery.matches;
  const hasFinePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

  const clamp = (v, min, max) => Math.min(Math.max(v, min), max);
  const lerp = (a, b, t) => a + (b - a) * t;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  /** localStorage / sessionStorage that never throws (private mode, blocked cookies...) */
  const store = {
    get(key, area = "local") {
      try { return window[`${area}Storage`].getItem(key); } catch { return null; }
    },
    set(key, value, area = "local") {
      try { window[`${area}Storage`].setItem(key, value); } catch { /* ignore */ }
    },
  };

  /** Resolves once the splash has finished and the page is "ready". */
  let markReady;
  const pageReady = new Promise((resolve) => { markReady = resolve; });

  /** Run an init function without letting one failure break the others. */
  const safe = (name, fn) => {
    try { fn(); } catch (err) { console.error(`[portfolio] ${name} failed:`, err); }
  };

  /** Converts "#22d3ee" → "34, 211, 238" for use inside rgba(). */
  const hexToRgb = (hex) => {
    const h = hex.replace("#", "").trim();
    const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
    const n = parseInt(full, 16);
    return Number.isNaN(n) ? "34, 211, 238" : `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
  };


  /* 01 ── THEME TOGGLE ─────────────────────────────────────────────────────
     The initial theme is applied by an inline script in <head> (no flash).
     Switching picks the smoothest method the browser supports:
       • View Transitions → circular reveal from the toggle (CSS: styles.css,
         "Theme switch" block in section 06)
       • older browsers   → all colours cross-fade together
       • reduced motion   → instant
     The choice is saved; until the visitor picks one, the OS theme is followed. */
  function initTheme() {
    const button = $("#theme-toggle");
    const metaTheme = $('meta[name="theme-color"]');
    let switching = false; // ignore clicks until the current switch has finished

    const current = () => root.getAttribute("data-theme") || "dark";

    const apply = (theme) => {
      root.setAttribute("data-theme", theme);
      metaTheme?.setAttribute("content", theme === "light" ? "#f5f7fc" : "#05060f");
      button?.setAttribute("aria-label", theme === "light" ? "Switch to dark theme" : "Switch to light theme");
      document.dispatchEvent(new CustomEvent("themechange", { detail: theme }));
    };

    /** Animates to `theme`, revealing it in a circle that grows from (x, y). */
    const switchTheme = (theme, { x, y }) => {
      if (switching || theme === current()) return;

      if (prefersReducedMotion() || document.hidden) return apply(theme);

      if (!document.startViewTransition) {
        switching = true;
        root.classList.add("theme-fading");
        apply(theme);
        setTimeout(() => {
          root.classList.remove("theme-fading");
          switching = false;
        }, 450);
        return;
      }

      // Circle centre + the radius needed to reach the farthest screen corner
      const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      root.style.setProperty("--theme-x", `${x}px`);
      root.style.setProperty("--theme-y", `${y}px`);
      root.style.setProperty("--theme-r", `${Math.ceil(radius)}px`);

      switching = true;
      root.classList.add("theme-switching"); // new theme paints in final colours, no half-fades
      const transition = document.startViewTransition(() => apply(theme));
      transition.finished.finally(() => {
        root.classList.remove("theme-switching");
        switching = false;
      });
    };

    const centreOf = (el) => {
      const rect = el.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    };

    apply(current());

    button?.addEventListener("click", () => {
      if (switching) return;
      const next = current() === "light" ? "dark" : "light";
      store.set("theme", next);
      switchTheme(next, centreOf(button));
    });

    // Follow the OS theme until the visitor picks one (reveal from the top centre)
    window.matchMedia("(prefers-color-scheme: light)").addEventListener?.("change", (e) => {
      if (!store.get("theme")) switchTheme(e.matches ? "light" : "dark", { x: innerWidth / 2, y: 0 });
    });
  }


  /* 02 ── SPLASH SCREEN ────────────────────────────────────────────────────
     Progress is time-based but held at 90% until the window "load" event
     (fonts, images, CSS) so it reflects real loading. Any key or the skip
     button ends it early. A shorter version plays on repeat visits.       */
  async function initSplash() {
    const splash = $("#splash");
    if (!splash || !CONFIG.splash.enabled) {
      splash?.remove();
      return;
    }

    const cfg = CONFIG.splash;
    const bar = $("[data-splash-bar]", splash);
    const percent = $("[data-splash-percent]", splash);
    const status = $("[data-splash-status]", splash);
    const skipButton = $("[data-splash-skip]", splash);

    body.classList.add("is-loading");

    const isRepeatVisit = store.get("splash-seen", "session") === "1";
    store.set("splash-seen", "1", "session");
    const duration = prefersReducedMotion() ? 300 : isRepeatVisit ? cfg.repeatDuration : cfg.minDuration;

    let loaded = document.readyState === "complete";
    window.addEventListener("load", () => { loaded = true; }, { once: true });

    let skipped = false;
    const skip = () => { skipped = true; };
    skipButton?.addEventListener("click", skip);
    window.addEventListener("keydown", skip);

    // Animate progress 0 → 100 %
    await new Promise((resolve) => {
      const start = performance.now();
      let progress = 0;
      let statusIndex = -1;

      const tick = (now) => {
        const elapsed = now - start;
        let target = clamp(elapsed / duration, 0, 1);
        if (!loaded && elapsed < cfg.maxDuration) target = Math.min(target, 0.9);
        if (skipped || elapsed >= cfg.maxDuration) target = 1;

        progress = skipped ? 1 : lerp(progress, target, 0.14);
        if (target === 1 && progress > 0.995) progress = 1;

        bar.style.transform = `scaleX(${progress})`;
        percent.textContent = String(Math.round(progress * 100)).padStart(3, "0");

        const nextIndex = Math.min(cfg.statuses.length - 1, Math.floor(progress * (cfg.statuses.length - 1)));
        if (nextIndex !== statusIndex) {
          statusIndex = nextIndex;
          scrambleText(status, cfg.statuses[nextIndex], { duration: 450 });
        }

        if (progress >= 1) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

    window.removeEventListener("keydown", skip);
    if (!skipped) await wait(280);

    // Exit: content blurs out, panels slide apart (see CSS .splash.is-done)
    splash.classList.add("is-done");
    body.classList.remove("is-loading");
    await wait(prefersReducedMotion() ? 20 : 620);
    revealPage();
    await wait(prefersReducedMotion() ? 20 : 900);
    splash.remove();
  }

  /** Starts the hero intro + everything that waits for the splash. */
  function revealPage() {
    if (body.classList.contains("is-ready")) return;
    body.classList.add("is-ready");
    markReady();

    // One-off glitch on the hero name for extra flair
    const name = $(".hero__name .glitch");
    if (name && !prefersReducedMotion()) {
      setTimeout(() => name.classList.add("is-glitching"), 700);
      setTimeout(() => name.classList.remove("is-glitching"), 1500);
    }
  }


  /* 03 ── TEXT SCRAMBLE ────────────────────────────────────────────────────
     Characters flicker through random glyphs before settling on the final
     text. Used by the splash status line and every [data-scramble] title. */
  const GLYPHS = "!<>-_\\/[]{}=+*^?#01ABCDEF";
  const escapeHtml = (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c] || c);

  function scrambleText(el, finalText, { duration = 700 } = {}) {
    if (!el) return Promise.resolve();
    if (prefersReducedMotion()) {
      el.textContent = finalText;
      return Promise.resolve();
    }

    const runId = (el._scrambleRun = (el._scrambleRun || 0) + 1);
    const from = el.textContent;
    const frames = Math.max(12, Math.round(duration / 16));
    const length = Math.max(from.length, finalText.length);
    const queue = Array.from({ length }, (_, i) => {
      const start = Math.floor(Math.random() * frames * 0.4);
      return { from: from[i] || "", to: finalText[i] || "", start, end: start + Math.floor(Math.random() * frames * 0.6) + 4, glyph: "" };
    });

    el.setAttribute("aria-label", finalText); // screen readers get the clean text

    return new Promise((resolve) => {
      let frame = 0;
      const update = () => {
        if (el._scrambleRun !== runId) return resolve(); // a newer run took over
        let output = "";
        let done = 0;
        for (const q of queue) {
          if (frame >= q.end || q.to === " ") {
            done++;
            output += escapeHtml(q.to);
          } else if (frame >= q.start) {
            if (!q.glyph || Math.random() < 0.3) q.glyph = GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
            output += `<span class="scramble-char">${escapeHtml(q.glyph)}</span>`;
          } else {
            output += escapeHtml(q.from);
          }
        }
        el.innerHTML = output;
        if (done === queue.length) {
          el.textContent = finalText;
          el.removeAttribute("aria-label");
          resolve();
        } else {
          frame++;
          requestAnimationFrame(update);
        }
      };
      update();
    });
  }


  /* 04 ── CUSTOM CURSOR ────────────────────────────────────────────────────
     A dot that tracks the mouse exactly and a ring that follows smoothly.
     Mouse devices only; disabled for touch and reduced-motion users.      */
  function initCursor() {
    if (!CONFIG.customCursor || !hasFinePointer || prefersReducedMotion()) return;
    const dot = $(".cursor-dot");
    const ring = $(".cursor-ring");
    if (!dot || !ring) return;

    root.classList.add("has-cursor");
    let mouseX = -100, mouseY = -100, ringX = -100, ringY = -100;
    let shown = false;

    const setHidden = (hidden) => {
      dot.classList.toggle("is-hidden", hidden);
      ring.classList.toggle("is-hidden", hidden);
    };
    setHidden(true);

    // The ring eases toward the mouse. The loop sleeps once it has caught up
    // and wakes on the next mouse move — no work while the mouse is still.
    let looping = false;
    const loop = () => {
      ringX = lerp(ringX, mouseX, 0.18);
      ringY = lerp(ringY, mouseY, 0.18);
      ring.style.transform = `translate3d(${ringX}px, ${ringY}px, 0)`;
      if (Math.abs(mouseX - ringX) < 0.1 && Math.abs(mouseY - ringY) < 0.1) {
        looping = false;
        return;
      }
      requestAnimationFrame(loop);
    };

    window.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      mouseX = e.clientX;
      mouseY = e.clientY;
      dot.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0)`;
      if (!shown) {
        shown = true;
        ringX = mouseX;
        ringY = mouseY;
        setHidden(false);
      }
      if (!looping) {
        looping = true;
        requestAnimationFrame(loop);
      }
    }, { passive: true });

    document.addEventListener("mouseleave", () => { shown = false; setHidden(true); });
    window.addEventListener("pointerdown", () => ring.classList.add("is-down"));
    window.addEventListener("pointerup", () => ring.classList.remove("is-down"));

    // Grow over interactive elements; hide over text fields (native caret is clearer)
    const interactive = "a, button, [role='tab'], [data-tilt], label, select";
    document.addEventListener("pointerover", (e) => {
      const isField = !!e.target.closest?.("input, textarea");
      ring.classList.toggle("is-hover", !isField && !!e.target.closest?.(interactive));
      if (shown) setHidden(isField);
    });
  }


  /* 05 ── SCROLL EFFECTS ───────────────────────────────────────────────────
     One rAF-throttled scroll handler drives: top progress bar, glassy /
     auto-hiding header, back-to-top ring and the timeline progress line. */
  let timelines = null; // looked up once, not on every scroll frame
  function updateTimelines() {
    timelines ||= $$(".timeline");
    timelines.forEach((timeline) => {
      if (timeline.offsetParent === null) return; // inside a hidden tab
      const rect = timeline.getBoundingClientRect();
      const progress = clamp((innerHeight * 0.65 - rect.top) / rect.height, 0, 1);
      timeline.style.setProperty("--progress", progress.toFixed(3));
    });
  }

  function initScrollEffects() {
    const header = $("#site-header");
    const progressBar = $(".scroll-progress");
    const backToTop = $(".back-to-top");
    let lastY = window.scrollY;
    let ticking = false;

    const update = () => {
      ticking = false;
      const y = window.scrollY;
      const max = root.scrollHeight - innerHeight;
      const progress = max > 0 ? clamp(y / max, 0, 1).toFixed(4) : 0;

      progressBar?.style.setProperty("--progress", progress);
      backToTop?.style.setProperty("--progress", progress);
      backToTop?.classList.toggle("is-visible", y > 600);

      if (header) {
        header.classList.toggle("is-scrolled", y > 20);
        const menuOpen = body.classList.contains("menu-open");
        if (!menuOpen && y > lastY + 6 && y > 400) header.classList.add("is-hidden");
        else if (y < lastY - 6 || y < 400 || menuOpen) header.classList.remove("is-hidden");
      }
      if (Math.abs(y - lastY) > 6) lastY = y;

      updateTimelines();
    };

    const requestUpdate = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    };
    window.addEventListener("scroll", requestUpdate, { passive: true });
    window.addEventListener("resize", requestUpdate);
    // Keyboard users tabbing into a hidden header bring it back
    header?.addEventListener("focusin", () => header.classList.remove("is-hidden"));
    update();
  }


  /* 06 ── NAVIGATION ───────────────────────────────────────────────────────
     Mobile menu open/close (button, links, Escape) + scrollspy that
     highlights the link of the section currently on screen.              */
  function initNavigation() {
    const toggle = $("#menu-toggle");
    const menu = $("#mobile-menu");

    const setMenu = (open) => {
      if (!menu || !toggle) return;
      menu.classList.toggle("is-open", open);
      menu.setAttribute("aria-hidden", String(!open));
      menu.inert = !open;
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
      body.classList.toggle("menu-open", open);
      if (open) $("#site-header")?.classList.remove("is-hidden");
    };

    toggle?.addEventListener("click", () => setMenu(!menu.classList.contains("is-open")));
    $$("a", menu).forEach((link) => link.addEventListener("click", () => setMenu(false)));
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && menu?.classList.contains("is-open")) {
        setMenu(false);
        toggle.focus();
      }
    });
    // Close automatically when resizing up to desktop
    window.matchMedia("(min-width: 1024px)").addEventListener?.("change", (e) => e.matches && setMenu(false));

    // Scrollspy
    const links = $$("[data-nav-link]");
    const setActive = (id) => {
      links.forEach((link) => {
        const active = link.getAttribute("href") === `#${id}`;
        link.classList.toggle("is-active", active);
        if (active) link.setAttribute("aria-current", "true");
        else link.removeAttribute("aria-current");
      });
    };
    const spy = new IntersectionObserver(
      (entries) => entries.forEach((entry) => entry.isIntersecting && setActive(entry.target.id)),
      { rootMargin: "-45% 0px -50% 0px" } // a thin band across the middle of the viewport
    );
    $$("main section[id]").forEach((section) => spy.observe(section));
  }


  /* 07 ── HERO PARTICLE NETWORK ────────────────────────────────────────────
     Drifting particles connected by lines; the cursor gently pushes them
     away and links nearby ones to itself.
     Kept light on purpose:
       - redraws at CONFIG.particles.fps (30) instead of every screen frame
       - canvas resolution capped at maxDpr (a 4K canvas is ~50 MB of RAM)
       - lines are grouped by opacity → ~6 draw calls per frame, not hundreds
       - distances are compared squared (no square roots in the hot loop)
       - stops when the hero is off-screen or the tab is hidden
       - skipped on small screens and data-saver / low-memory devices
       - draws one still frame for reduced-motion users                   */
  function initParticles() {
    const canvas = $("#hero-canvas");
    const cfg = CONFIG.particles;
    if (!canvas || !cfg.enabled) return;

    const lowEnd = navigator.connection?.saveData || (navigator.deviceMemory && navigator.deviceMemory <= 2);
    if (innerWidth < cfg.minWidth || lowEnd) return; // the aurora background still shows

    const ctx = canvas.getContext("2d");
    const hero = canvas.parentElement;
    const mouse = { x: -9999, y: -9999 };
    const BUCKETS = 5; // opacity levels for batched line drawing
    const buckets = Array.from({ length: BUCKETS }, () => []); // reused every frame (no garbage)
    const frameInterval = 1000 / cfg.fps;
    let width = 0, height = 0, particles = [];
    let onScreen = true, rafId = 0, lastFrame = 0;
    let colors = readColors();

    function readColors() {
      const styles = getComputedStyle(root);
      return {
        dot: hexToRgb(styles.getPropertyValue("--accent")),
        line: hexToRgb(styles.getPropertyValue("--accent-2")),
      };
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, cfg.maxDpr);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = Math.min(cfg.maxParticles, Math.floor(width * height * cfg.density));
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 21, // px per second
        vy: (Math.random() - 0.5) * 21,
        r: Math.random() * 1.6 + 0.6,
      }));
    }

    /** Draws one frame. dt = seconds since the last frame (0 = don't move). */
    function draw(dt) {
      ctx.clearRect(0, 0, width, height);
      const linkDist = cfg.linkDistance;
      const link2 = linkDist * linkDist;
      const mouseR = cfg.mouseRadius;
      const mouseR2 = mouseR * mouseR;
      const mouseLink2 = mouseR2 * 1.69; // (1.3 × radius)²

      // Move particles and draw every dot as ONE path
      ctx.beginPath();
      for (const p of particles) {
        if (dt) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.x < 0 || p.x > width) p.vx *= -1;
          if (p.y < 0 || p.y > height) p.vy *= -1;

          // Soft repulsion from the cursor
          const dx = p.x - mouse.x;
          const dy = p.y - mouse.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < mouseR2 && d2 > 0) {
            const d = Math.sqrt(d2);
            const push = (1 - d / mouseR) * 72 * dt;
            p.x += (dx / d) * push;
            p.y += (dy / d) * push;
          }
        }
        ctx.moveTo(p.x + p.r, p.y);
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      }
      ctx.fillStyle = `rgba(${colors.dot}, 0.75)`;
      ctx.fill();

      // Sort neighbour links into opacity buckets...
      for (const bucket of buckets) bucket.length = 0;
      for (let i = 0; i < particles.length; i++) {
        const a = particles[i];
        for (let j = i + 1; j < particles.length; j++) {
          const b = particles[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < link2) {
            const strength = 1 - Math.sqrt(d2) / linkDist; // 1 = touching, 0 = at the limit
            buckets[Math.min(BUCKETS - 1, (strength * BUCKETS) | 0)].push(a.x, a.y, b.x, b.y);
          }
        }
      }
      // ...then stroke each bucket once
      ctx.lineWidth = 0.7;
      buckets.forEach((seg, level) => {
        if (!seg.length) return;
        ctx.strokeStyle = `rgba(${colors.line}, ${(((level + 1) / BUCKETS) * 0.35).toFixed(3)})`;
        ctx.beginPath();
        for (let k = 0; k < seg.length; k += 4) {
          ctx.moveTo(seg[k], seg[k + 1]);
          ctx.lineTo(seg[k + 2], seg[k + 3]);
        }
        ctx.stroke();
      });

      // Lines to the cursor
      if (mouse.x > -9999) {
        ctx.strokeStyle = `rgba(${colors.dot}, 0.28)`;
        ctx.beginPath();
        for (const p of particles) {
          const dx = p.x - mouse.x;
          const dy = p.y - mouse.y;
          if (dx * dx + dy * dy < mouseLink2) {
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(mouse.x, mouse.y);
          }
        }
        ctx.stroke();
      }
    }

    const loop = (now) => {
      rafId = requestAnimationFrame(loop);
      const elapsed = now - lastFrame;
      if (elapsed < frameInterval - 1) return; // frame cap
      lastFrame = now;
      draw(Math.min(elapsed, 100) / 1000); // clamp big gaps (e.g. after a tab switch)
    };
    const start = () => {
      cancelAnimationFrame(rafId);
      if (prefersReducedMotion()) return draw(0);
      if (onScreen && !document.hidden) {
        lastFrame = performance.now();
        rafId = requestAnimationFrame(loop);
      }
    };
    const stop = () => cancelAnimationFrame(rafId);

    hero.addEventListener("pointermove", (e) => {
      const rect = canvas.getBoundingClientRect();
      mouse.x = e.clientX - rect.left;
      mouse.y = e.clientY - rect.top;
    }, { passive: true });
    hero.addEventListener("pointerleave", () => { mouse.x = mouse.y = -9999; });

    new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      onScreen ? start() : stop();
    }).observe(canvas);
    document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
    document.addEventListener("themechange", () => {
      colors = readColors();
      if (prefersReducedMotion()) draw(0);
    });

    let resizeTimer;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { resize(); draw(0); start(); }, 150);
    });

    resize();
    draw(0);
    start();
  }


  /* 08 ── HERO TYPING EFFECT ───────────────────────────────────────────────
     Cycles through CONFIG.typingWords. Screen readers get the full list
     once via a visually-hidden span instead of every keystroke.          */
  function initTyping() {
    const el = $("[data-typed]");
    const words = CONFIG.typingWords;
    if (!el || !words?.length) return;

    el.setAttribute("aria-hidden", "true");
    el.removeAttribute("aria-live");
    const srText = document.createElement("span");
    srText.className = "sr-only";
    srText.textContent = words.join(", ");
    el.after(srText);

    if (prefersReducedMotion()) {
      el.textContent = words[0];
      return;
    }

    let wordIndex = 0;
    let charIndex = 0;
    let deleting = false;

    const hero = $("#home");
    const tick = () => {
      // Hero scrolled away → check again shortly instead of typing unseen
      if (hero?.classList.contains("is-offscreen")) return setTimeout(tick, 600);
      const word = words[wordIndex];
      charIndex += deleting ? -1 : 1;
      el.textContent = word.slice(0, charIndex);

      let delay = deleting ? CONFIG.deletingSpeed : CONFIG.typingSpeed + Math.random() * 45;
      if (!deleting && charIndex === word.length) {
        deleting = true;
        delay = CONFIG.typingPause;
      } else if (deleting && charIndex === 0) {
        deleting = false;
        wordIndex = (wordIndex + 1) % words.length;
        delay = 380;
      }
      setTimeout(tick, delay);
    };
    pageReady.then(() => setTimeout(tick, 900));
  }


  /* 09 ── SCROLL REVEAL ────────────────────────────────────────────────────
     Elements with [data-reveal] fade/slide in when scrolled into view.
     Afterwards the attribute is removed so hover transitions aren't
     slowed down by the stagger delay. Titles with [data-scramble] get the
     scramble effect as they appear.                                       */
  function initReveal() {
    const elements = $$("[data-reveal]");
    const finish = (el) => {
      el.classList.add("is-visible");
      el.removeAttribute("data-reveal");
    };

    if (!("IntersectionObserver" in window) || prefersReducedMotion()) {
      elements.forEach(finish);
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const el = entry.target;
        observer.unobserve(el);
        el.classList.add("is-visible");

        const titles = el.matches("[data-scramble]") ? [el] : $$("[data-scramble]", el);
        titles.forEach((title) => scrambleText(title, title.textContent, { duration: 900 }));

        const stagger = parseFloat(el.style.getPropertyValue("--d")) || 0;
        setTimeout(() => finish(el), 1000 + stagger * 90);
      });
    }, { threshold: 0.15, rootMargin: "0px 0px -60px 0px" });

    elements.forEach((el) => observer.observe(el));
  }


  /** Adds .is-offscreen to sections outside the viewport; CSS then pauses their
      looping animations (orbits, marquee, aurora, carets...). */
  function initOffscreenPause() {
    if (!("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.target.classList.toggle("is-offscreen", !e.isIntersecting)),
      { rootMargin: "100px 0px" }
    );
    $$("main > section, .site-footer").forEach((el) => observer.observe(el));
  }


  /* 10 ── ANIMATED COUNTERS ────────────────────────────────────────────────
     <span data-count="60">0</span> counts up when it scrolls into view.  */
  function initCounters() {
    const counters = $$("[data-count]");
    const format = new Intl.NumberFormat();

    const run = (el) => {
      const target = Number(el.dataset.count) || 0;
      if (prefersReducedMotion()) {
        el.textContent = format.format(target);
        return;
      }
      const duration = 1800;
      const start = performance.now();
      const step = (now) => {
        const t = clamp((now - start) / duration, 0, 1);
        const eased = 1 - Math.pow(1 - t, 4); // easeOutQuart
        el.textContent = format.format(Math.round(target * eased));
        if (t < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        observer.unobserve(entry.target);
        run(entry.target);
      });
    }, { threshold: 0.6 });
    counters.forEach((el) => observer.observe(el));
  }


  /* 11 ── SKILL BARS ───────────────────────────────────────────────────────
     <li class="skill" data-level="90"> fills its bar to 90% when visible. */
  function initSkillBars() {
    const skills = $$(".skill[data-level]");
    skills.forEach((skill) => {
      skill.style.setProperty("--level", `${clamp(Number(skill.dataset.level) || 0, 0, 100)}%`);
    });

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        observer.unobserve(entry.target);
        const index = $$(".skill", entry.target.parentElement).indexOf(entry.target);
        $(".skill__bar", entry.target).style.transitionDelay = `${index * 120}ms`;
        entry.target.classList.add("is-filled");
      });
    }, { threshold: 0.5 });
    skills.forEach((skill) => observer.observe(skill));
  }


  /* 12 ── 3D TILT ──────────────────────────────────────────────────────────
     <div data-tilt data-tilt-max="10"> tilts toward the cursor.           */
  function initTilt() {
    if (!hasFinePointer || prefersReducedMotion()) return;
    $$("[data-tilt]").forEach((el) => {
      const max = parseFloat(el.dataset.tiltMax) || 10;
      let frame = 0;
      el.addEventListener("pointermove", (e) => {
        const rect = el.getBoundingClientRect();
        const px = (e.clientX - rect.left) / rect.width - 0.5;
        const py = (e.clientY - rect.top) / rect.height - 0.5;
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          el.style.transform = `perspective(1000px) rotateX(${(-py * max).toFixed(2)}deg) rotateY(${(px * max).toFixed(2)}deg)`;
        });
      });
      el.addEventListener("pointerleave", () => {
        cancelAnimationFrame(frame);
        el.style.transform = "";
      });
    });
  }


  /* 13 ── MAGNETIC BUTTONS ─────────────────────────────────────────────────
     [data-magnetic] elements lean toward the cursor. Uses the CSS
     `translate` property so it never fights hover `transform`s.          */
  function initMagnetic() {
    if (!hasFinePointer || prefersReducedMotion()) return;
    const strength = 0.3;
    $$("[data-magnetic]").forEach((el) => {
      el.addEventListener("pointermove", (e) => {
        const rect = el.getBoundingClientRect();
        const x = (e.clientX - (rect.left + rect.width / 2)) * strength;
        const y = (e.clientY - (rect.top + rect.height / 2)) * strength;
        el.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
      });
      el.addEventListener("pointerleave", () => { el.style.translate = ""; });
    });
  }


  /* 14 ── SPOTLIGHT CARDS ──────────────────────────────────────────────────
     Feeds the cursor position into .spotlight cards as --mx / --my.      */
  function initSpotlight() {
    if (!hasFinePointer) return;
    let frame = 0, card = null, x = 0, y = 0;
    document.addEventListener("pointermove", (e) => {
      card = e.target.closest?.(".spotlight");
      if (!card) return;
      x = e.clientX;
      y = e.clientY;
      if (frame) return; // already scheduled — at most one update per frame
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!card) return;
        const rect = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${x - rect.left}px`);
        card.style.setProperty("--my", `${y - rect.top}px`);
      });
    }, { passive: true });
  }


  /* 15 ── MARQUEE ──────────────────────────────────────────────────────────
     Duplicates each [data-marquee] list once so the CSS loop is seamless. */
  function initMarquee() {
    $$("[data-marquee]").forEach((track) => {
      Array.from(track.children).forEach((item) => {
        const clone = item.cloneNode(true);
        clone.setAttribute("aria-hidden", "true");
        track.appendChild(clone);
      });
    });
  }


  /* 16 ── EXPERIENCE TABS ──────────────────────────────────────────────────
     Accessible tabs (click + arrow keys) with a sliding gradient pill.   */
  function initTabs() {
    const tabs = $$("[data-tab]");
    const indicator = $(".tabs__indicator");
    if (!tabs.length) return;

    const moveIndicator = (tab) => {
      if (!indicator) return;
      indicator.style.width = `${tab.offsetWidth}px`;
      indicator.style.transform = `translateX(${tab.offsetLeft}px)`;
    };

    const activate = (tab, focus = false) => {
      tabs.forEach((t) => {
        const active = t === tab;
        t.classList.toggle("is-active", active);
        t.setAttribute("aria-selected", String(active));
        t.tabIndex = active ? 0 : -1;
        const panel = document.getElementById(t.getAttribute("aria-controls"));
        if (panel) {
          panel.hidden = !active;
          panel.classList.toggle("is-active", active);
        }
      });
      moveIndicator(tab);
      if (focus) tab.focus();
      requestAnimationFrame(updateTimelines);
    };

    tabs.forEach((tab, i) => {
      tab.addEventListener("click", () => activate(tab));
      tab.addEventListener("keydown", (e) => {
        const keys = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 };
        if (!(e.key in keys)) return;
        e.preventDefault();
        activate(tabs[(keys[e.key] + tabs.length) % tabs.length], true);
      });
    });

    const current = () => tabs.find((t) => t.classList.contains("is-active")) || tabs[0];
    moveIndicator(current());
    // Re-measure once web fonts load and on resize (tab widths change)
    document.fonts?.ready.then(() => moveIndicator(current()));
    window.addEventListener("resize", () => moveIndicator(current()));
  }


  /* 17 ── PROJECTS FILTER & MODAL ──────────────────────────────────────────
     Filter buttons fade non-matching cards out, then matching ones in.
     A card's hidden .project__details block is cloned into the modal.    */
  function initProjects() {
    const grid = $("[data-projects]");
    if (!grid) return;
    const cards = $$(".project", grid);
    const buttons = $$(".filter");
    const empty = $("[data-projects-empty]");
    let current = "all";
    let timer;

    const matches = (card, filter) => filter === "all" || card.dataset.category.split(/\s+/).includes(filter);

    const applyFilter = (filter) => {
      if (filter === current) return;
      current = filter;
      buttons.forEach((b) => {
        const active = b.dataset.filter === filter;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", String(active));
      });

      // Phase 1: fade out cards that no longer match
      cards.forEach((card) => !matches(card, filter) && card.classList.add("is-filtering-out"));

      clearTimeout(timer);
      timer = setTimeout(() => {
        // Phase 2: swap visibility, then fade the matching cards in
        let shown = 0;
        cards.forEach((card) => {
          if (matches(card, filter)) {
            shown++;
            if (card.classList.contains("is-hidden")) {
              card.classList.add("is-filtering-out");
              card.classList.remove("is-hidden");
            }
          } else {
            card.classList.add("is-hidden");
          }
        });
        void grid.offsetWidth; // force reflow so the fade-in transition runs
        cards.forEach((card) => matches(card, filter) && card.classList.remove("is-filtering-out"));
        if (empty) empty.hidden = shown > 0;
      }, prefersReducedMotion() ? 0 : 320);
    };
    buttons.forEach((b) => b.addEventListener("click", () => applyFilter(b.dataset.filter)));

    // ---- Modal ----
    const modal = $("#project-modal");
    if (!modal) return;
    const dialog = $(".modal__dialog", modal);
    let lastFocused = null;

    const cloneInto = (target, source) => {
      target.replaceChildren(...(source ? Array.from(source.childNodes, (n) => n.cloneNode(true)) : []));
    };

    const open = (card) => {
      lastFocused = document.activeElement;
      const title = $(".project__title", card)?.textContent.trim() || "Project";
      const img = $("[data-modal-img]", modal);
      img.src = $(".project__media img", card)?.getAttribute("src") || "";
      img.alt = `Preview of ${title}`;
      $("[data-modal-title]", modal).textContent = title;
      $("[data-modal-cat]", modal).textContent = $(".project__cat", card)?.textContent || "";
      cloneInto($("[data-modal-content]", modal), $(".project__details", card));
      cloneInto($("[data-modal-tags]", modal), $(".tag-list", card));
      cloneInto($("[data-modal-links]", modal), $(".project__links", card));

      modal.inert = false;
      modal.setAttribute("aria-hidden", "false");
      modal.classList.add("is-open");
      body.classList.add("modal-open");
      dialog.scrollTop = 0;
      setTimeout(() => $(".modal__close", modal)?.focus(), 60);
    };

    const close = () => {
      if (!modal.classList.contains("is-open")) return;
      modal.classList.remove("is-open");
      modal.setAttribute("aria-hidden", "true");
      modal.inert = true;
      body.classList.remove("modal-open");
      lastFocused?.focus?.();
    };

    $$("[data-project-open]", grid).forEach((btn) => btn.addEventListener("click", () => open(btn.closest(".project"))));
    $$("[data-modal-close]", modal).forEach((el) => el.addEventListener("click", close));

    // Escape closes; Tab is trapped inside the dialog
    modal.addEventListener("keydown", (e) => {
      if (e.key === "Escape") return close();
      if (e.key !== "Tab") return;
      const focusable = $$("a[href], button:not([disabled]), [tabindex]:not([tabindex='-1'])", dialog);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }


  /* 18 ── TESTIMONIALS CAROUSEL ────────────────────────────────────────────
     Autoplay (pauses on hover/focus/off-screen), dots, arrows, keyboard
     and swipe. Dots are generated from the slides automatically.         */
  function initCarousel() {
    const carousel = $("[data-carousel]");
    if (!carousel) return;
    const track = $("[data-carousel-track]", carousel);
    const slides = Array.from(track.children);
    const dotsWrap = $("[data-carousel-dots]", carousel);
    if (slides.length < 2) {
      $(".carousel__controls", carousel)?.remove();
      return;
    }

    let index = 0;
    let timer = null;
    let paused = false;
    let onScreen = false;

    const dots = slides.map((slide, i) => {
      slide.id ||= `testimonial-${i + 1}`;
      slide.setAttribute("role", "group");
      slide.setAttribute("aria-label", `${i + 1} of ${slides.length}`);
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = "carousel__dot";
      dot.setAttribute("role", "tab");
      dot.setAttribute("aria-label", `Show testimonial ${i + 1}`);
      dot.setAttribute("aria-controls", slide.id);
      dot.addEventListener("click", () => { goTo(i); restart(); });
      dotsWrap.appendChild(dot);
      return dot;
    });

    function goTo(i) {
      index = (i + slides.length) % slides.length;
      track.style.transform = `translateX(-${index * 100}%)`;
      dots.forEach((dot, j) => {
        dot.setAttribute("aria-selected", String(j === index));
        dot.tabIndex = j === index ? 0 : -1;
      });
      slides.forEach((slide, j) => {
        slide.setAttribute("aria-hidden", String(j !== index));
        slide.inert = j !== index;
      });
    }

    function restart() {
      clearInterval(timer);
      const delay = CONFIG.carousel.autoplayDelay;
      if (!delay || prefersReducedMotion()) return;
      timer = setInterval(() => { if (!paused && onScreen && !document.hidden) goTo(index + 1); }, delay);
    }

    $("[data-carousel-prev]", carousel)?.addEventListener("click", () => { goTo(index - 1); restart(); });
    $("[data-carousel-next]", carousel)?.addEventListener("click", () => { goTo(index + 1); restart(); });

    carousel.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") { goTo(index - 1); restart(); }
      if (e.key === "ArrowRight") { goTo(index + 1); restart(); }
    });
    carousel.addEventListener("pointerenter", () => { paused = true; });
    carousel.addEventListener("pointerleave", () => { paused = false; });
    carousel.addEventListener("focusin", () => { paused = true; });
    carousel.addEventListener("focusout", () => { paused = false; });

    // Swipe on touch screens
    let startX = null;
    const viewport = $(".carousel__viewport", carousel);
    viewport.addEventListener("pointerdown", (e) => { startX = e.clientX; });
    viewport.addEventListener("pointerup", (e) => {
      if (startX === null) return;
      const delta = e.clientX - startX;
      if (Math.abs(delta) > 50) { goTo(index + (delta < 0 ? 1 : -1)); restart(); }
      startX = null;
    });

    new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; }).observe(carousel);

    goTo(0);
    restart();
  }


  /* 19 ── TOAST NOTIFICATIONS ──────────────────────────────────────────────
     toast({ type: "success" | "error" | "info", title, message, duration }) */
  const TOAST_ICONS = { success: "fa-circle-check", error: "fa-circle-exclamation", info: "fa-circle-info" };

  function toast({ type = "info", title = "", message = "", duration = 6000 } = {}) {
    const container = $(".toasts");
    if (!container) return;

    const el = document.createElement("div");
    el.className = `toast toast--${type}`;
    el.setAttribute("role", type === "error" ? "alert" : "status");

    const icon = document.createElement("i");
    icon.className = `fa-solid ${TOAST_ICONS[type] || TOAST_ICONS.info} toast__icon`;
    icon.setAttribute("aria-hidden", "true");

    const text = document.createElement("div");
    const titleEl = document.createElement("p");
    titleEl.className = "toast__title";
    titleEl.textContent = title;
    const msgEl = document.createElement("p");
    msgEl.className = "toast__msg";
    msgEl.textContent = message; // textContent: server text is never parsed as HTML
    text.append(titleEl, msgEl);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "toast__close";
    closeBtn.setAttribute("aria-label", "Dismiss notification");
    closeBtn.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';

    const timerBar = document.createElement("span");
    timerBar.className = "toast__timer";
    timerBar.style.animationDuration = `${duration}ms`;

    el.append(icon, text, closeBtn, timerBar);
    container.appendChild(el);

    let removed = false;
    const remove = () => {
      if (removed) return;
      removed = true;
      el.classList.add("is-leaving");
      el.addEventListener("animationend", (e) => e.target === el && el.remove());
      setTimeout(() => el.remove(), 600); // safety net
    };
    closeBtn.addEventListener("click", remove);
    setTimeout(remove, duration);
  }


  /* 20 ── CONTACT FORM ─────────────────────────────────────────────────────
     Client-side validation mirrors the Rust API rules (src/models.rs in the project root)
     so visitors get instant feedback; the server re-validates everything.
     Request:  POST {api}/api/contact  JSON {name,email,subject,budget,message,website}
     Response: 201 {success,message,id} | 422 {success,message,errors{field:msg}}
               | 429 {success,message} | 5xx {success,message}               */
  function resolveApiUrl() {
    let base = CONFIG.apiBaseUrl;
    if (!base) {
      const isLocalHost = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
      let devPort = "";
      try { devPort = new URL(CONFIG.devApiBaseUrl).port; } catch { /* no dev URL */ }
      if (location.protocol === "file:" || (isLocalHost && devPort && location.port !== devPort)) {
        base = CONFIG.devApiBaseUrl;
      }
    }
    return `${(base || "").replace(/\/+$/, "")}${CONFIG.contactEndpoint}`;
  }

  function initContactForm() {
    const form = $("#contact-form");
    if (!form) return;

    const MAX_MESSAGE = 5000;
    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    const button = $(".submit-btn", form);
    const label = $(".submit-btn__label", button);
    const icon = $(".submit-btn__icon", button);
    const counter = $("[data-char-count]", form);
    let resetTimer;

    // Validation rules — keep in sync with src/models.rs (project root)
    const rules = {
      name: (v) =>
        v.length < 2 ? "Please enter your name (at least 2 characters)."
        : v.length > 100 ? "Name must be 100 characters or less." : "",
      email: (v) =>
        !v ? "Please enter your email address."
        : v.length > 254 || !EMAIL_RE.test(v) ? "Please enter a valid email address." : "",
      subject: (v) => (v.length > 150 ? "Subject must be 150 characters or less." : ""),
      budget: (v) => (v.length > 50 ? "Please choose a budget from the list." : ""),
      message: (v) =>
        v.length < 10 ? "Your message should be at least 10 characters."
        : v.length > MAX_MESSAGE ? `Message must be ${MAX_MESSAGE} characters or less.` : "",
    };

    const fieldOf = (input) => input.closest(".field");
    const valueOf = (name) => (form.elements[name]?.value || "").trim();

    const setError = (name, message) => {
      const input = form.elements[name];
      if (!input) return;
      const field = fieldOf(input);
      $(".field__error", field).textContent = message || "";
      field.classList.toggle("has-error", !!message);
      field.classList.toggle("is-valid", !message && input.value.trim() !== "");
      input.setAttribute("aria-invalid", message ? "true" : "false");
    };

    const validate = (name) => {
      const message = rules[name](valueOf(name));
      setError(name, message);
      return !message;
    };

    const shake = (input) => {
      const field = fieldOf(input);
      field.classList.remove("shake");
      void field.offsetWidth; // restart the animation
      field.classList.add("shake");
    };

    // Validate on blur; once a field shows an error, re-check as the user types
    Object.keys(rules).forEach((name) => {
      const input = form.elements[name];
      if (!input) return;
      input.addEventListener("blur", () => {
        if (input.value.trim() || fieldOf(input).classList.contains("has-error")) validate(name);
      });
      input.addEventListener("input", () => {
        if (fieldOf(input).classList.contains("has-error")) validate(name);
      });
      input.addEventListener("change", () => input.tagName === "SELECT" && validate(name));
    });

    // Live character counter for the message
    const updateCount = () => {
      const length = form.elements.message.value.length;
      counter.textContent = length;
      counter.parentElement.classList.toggle("is-near", length > MAX_MESSAGE * 0.9);
    };
    form.elements.message.addEventListener("input", updateCount);

    const setButton = (state) => {
      clearTimeout(resetTimer);
      button.classList.remove("is-loading", "is-success");
      button.disabled = state === "loading";
      button.setAttribute("aria-busy", String(state === "loading"));
      if (state === "loading") {
        button.classList.add("is-loading");
        label.textContent = "Sending…";
      } else if (state === "success") {
        button.classList.add("is-success");
        label.textContent = "Message sent!";
        icon.className = "fa-solid fa-check submit-btn__icon";
        resetTimer = setTimeout(() => setButton("idle"), 4500);
      } else {
        label.textContent = "Send message";
        icon.className = "fa-solid fa-paper-plane submit-btn__icon";
      }
    };

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (button.classList.contains("is-loading")) return;

      // 1) Client-side validation
      const invalid = Object.keys(rules).filter((name) => !validate(name));
      if (invalid.length) {
        const first = form.elements[invalid[0]];
        first.focus();
        shake(first);
        toast({ type: "error", title: "Almost there", message: "Please fix the highlighted fields." });
        return;
      }

      // 2) Send to the Rust API
      const payload = {
        name: valueOf("name"),
        email: valueOf("email"),
        subject: valueOf("subject"),
        budget: valueOf("budget"),
        message: valueOf("message"),
        website: form.elements.website?.value || "", // honeypot
      };

      setButton("loading");
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), CONFIG.requestTimeoutMs);

      let response;
      let data = {};
      try {
        response = await fetch(resolveApiUrl(), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        data = await response.json().catch(() => ({}));
      } catch (err) {
        setButton("idle");
        toast({
          type: "error",
          title: "Couldn't send your message",
          message: err.name === "AbortError"
            ? "The server took too long to respond. Please try again in a moment."
            : "The server couldn't be reached. Please check your connection and try again.",
        });
        return;
      } finally {
        clearTimeout(timeout);
      }

      // 3) Handle the API response
      if (response.ok && data.success !== false) {
        setButton("success");
        toast({ type: "success", title: "Message sent!", message: data.message || "Thanks for reaching out — I'll get back to you soon." });
        form.reset();
        updateCount();
        Object.keys(rules).forEach((name) => {
          const field = fieldOf(form.elements[name]);
          field.classList.remove("is-valid", "has-error");
          form.elements[name].removeAttribute("aria-invalid");
        });
        return;
      }

      setButton("idle");
      if (response.status === 422 && data.errors) {
        Object.entries(data.errors).forEach(([name, message]) => setError(name, message));
        const first = form.elements[Object.keys(data.errors)[0]];
        if (first) { first.focus(); shake(first); }
      }
      const titles = { 422: "Please check the form", 429: "Slow down a little" };
      toast({
        type: "error",
        title: titles[response.status] || "Something went wrong",
        message: data.message || `The server responded with an error (${response.status}). Please try again later.`,
      });
    });
  }


  /* 21 ── FOOTER YEAR & CONSOLE GREETING ───────────────────────────────── */
  function initFooter() {
    $$("[data-year]").forEach((el) => { el.textContent = new Date().getFullYear(); });
  }

  function consoleGreeting() {
    console.log(
      "%c<JA/>%c Curious how this was built? Let's talk → #contact",
      "font: 700 20px 'Space Grotesk', sans-serif; color: #22d3ee;",
      "font: 14px Inter, sans-serif; color: #a78bfa;"
    );
  }


  /* 22 ── BOOT ─────────────────────────────────────────────────────────────
     Order matters only for the splash: the page "becomes ready" when it
     finishes, and reveal/counter/skill animations wait for that.         */
  safe("theme", initTheme);
  safe("cursor", initCursor);
  safe("scroll effects", initScrollEffects);
  safe("navigation", initNavigation);
  safe("offscreen pause", initOffscreenPause);
  safe("particles", initParticles);
  safe("typing", initTyping);
  safe("marquee", initMarquee);
  safe("tilt", initTilt);
  safe("magnetic", initMagnetic);
  safe("spotlight", initSpotlight);
  safe("tabs", initTabs);
  safe("projects", initProjects);
  safe("carousel", initCarousel);
  safe("contact form", initContactForm);
  safe("footer", initFooter);
  safe("console", consoleGreeting);

  pageReady.then(() => {
    safe("reveal", initReveal);
    safe("counters", initCounters);
    safe("skill bars", initSkillBars);
  });

  // The splash always resolves — even if something inside it throws.
  initSplash()
    .catch((err) => {
      console.error("[portfolio] splash failed:", err);
      $("#splash")?.remove();
      body.classList.remove("is-loading");
    })
    .finally(revealPage);
})();
