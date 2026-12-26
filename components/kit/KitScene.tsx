"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { flatKey } from "./flat";

/** Names that a renderer working on the processor alone goes by. */
const SOFTWARE = "swiftshader|llvmpipe|softpipe|lavapipe|swrast|software|basic render";

/**
 * A drawing surface for the 3D models, or nothing where the browser would have to draw them on the processor alone
 * (no graphics chip, or 3D switched off). There the page shows a picture of each finished model instead.
 */
function surface() {
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("webgl2", {
      alpha: true,
      antialias: true,
      stencil: false,
      powerPreference: "high-performance",
      failIfMajorPerformanceCaveat: true,
    });
    if (!context) return null;
    // Some browsers hand out a software renderer without saying so: its name gives it away.
    const info = context.getExtension("WEBGL_debug_renderer_info"),
      name = String(context.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : context.RENDERER));
    if (new RegExp(SOFTWARE, "i").test(name)) {
      context.getExtension("WEBGL_lose_context")?.loseContext();
      return null;
    }
    return { canvas, context };
  } catch {
    return null;
  }
}

/** The same look at the renderer, written out for a worker: "hard" is a graphics chip, "soft" is the processor alone. */
const ASK = `
const soft = /${SOFTWARE}/i;
let answer = "none";
try {
  const gl = new OffscreenCanvas(1, 1).getContext("webgl2", { failIfMajorPerformanceCaveat: true });
  if (gl) {
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    answer = soft.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))) ? "soft" : "hard";
    const lose = gl.getExtension("WEBGL_lose_context");
    if (lose) lose.loseContext();
  }
} catch (e) {}
postMessage(answer);
`;

/**
 * Asks a worker what would draw the 3D, so that the page never waits for the answer: a software renderer can take
 * a second just to start. "none" means the worker could not tell, and `surface` has to find out.
 */
function ask(signal: AbortSignal) {
  return new Promise<string>((done) => {
    let worker: Worker | undefined,
      url = "";
    const end = (answer: string) => {
      clearTimeout(late);
      worker?.terminate();
      if (url) URL.revokeObjectURL(url);
      done(answer);
    };
    // No answer in four seconds: a device that slow to start would not draw the models well either.
    const late = setTimeout(() => end("soft"), 4000);
    signal.addEventListener("abort", () => end("none"), { once: true });
    try {
      url = URL.createObjectURL(new Blob([ASK], { type: "text/javascript" }));
      worker = new Worker(url);
      worker.onmessage = (e) => end(String(e.data));
      worker.onerror = () => end("none");
    } catch {
      end("none");
    }
  });
}

/**
 * Ends when the visitor has the page in front of them. Chrome may get a page ready before they have asked for it (from
 * the address bar, say). Such a page runs its code, but a worker is not started until the page is opened, so the wait
 * for its answer would run out; and a page that nobody sees has no use for the 3D yet.
 */
function opened(signal: AbortSignal) {
  return new Promise<void>((done) => {
    if (!(document as { prerendering?: boolean }).prerendering) return done();
    document.addEventListener("prerenderingchange", () => done(), { once: true, signal });
    signal.addEventListener("abort", () => done(), { once: true });
  });
}

/** Whether the screen starts at this element, or as near to its start as the page can be scrolled. */
function startsAt(el: Element) {
  const top = el.getBoundingClientRect().top;
  return Math.abs(top) < 4 || (top > 0 && scrollY + innerHeight > document.documentElement.scrollHeight - 4);
}

/**
 * Changes how the page is laid out. With the 3D models a project takes two screens of scrolling and without them
 * about one, so the page changes length. The visitor stays where they are: at the section the address names if that
 * is where they are or are going (`named`), otherwise as far through the section they are reading as they were.
 */
function relay(page: HTMLElement, change: () => void, named: HTMLElement | null) {
  const at =
    named ??
    (scrollY > 0
      ? [...page.querySelectorAll<HTMLElement>("main > section")].find((s) => s.getBoundingClientRect().bottom > 1)
      : undefined);
  const was = at?.getBoundingClientRect();
  change();
  if (!at || !was) return;
  const now = at.getBoundingClientRect();
  // Their place is where it was and as tall as it was: nothing to put right, and a glide that is under way goes on.
  if (Math.abs(now.top - was.top) < 1 && Math.abs(now.height - was.height) < 1) return;
  if (named) {
    const put = () => named.scrollIntoView({ behavior: "instant", block: "start" });
    put();
    // A glide that was under way can add one last stride on top of this. Once the browser has drawn, look again.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!startsAt(named)) put();
      }),
    );
    return;
  }
  const above = was.top > 0 ? -was.top : Math.min(1, -was.top / (was.height || 1)) * now.height;
  scrollTo({ top: scrollY + now.top + above, behavior: "instant" });
}

/** Whether this device showed pictures the last time (see `flatKey`), and the note of it. */
function recall() {
  try {
    return sessionStorage.getItem(flatKey) === "1";
  } catch {
    return false;
  }
}
function remember(flat: boolean) {
  try {
    if (flat) sessionStorage.setItem(flatKey, "1");
    else sessionStorage.removeItem(flatKey);
  } catch {
    // nowhere to keep it: the page starts tall each time
  }
}

/** The browser's own list of history entries, where it shows one (the Navigation API). */
type Entry = { key: string };
type Entries = {
  currentEntry: Entry | null;
  addEventListener(type: "currententrychange", heard: (e: { from: Entry }) => void, how?: AddEventListenerOptions): void;
};
const entries = () => (window as unknown as { navigation?: Entries }).navigation;

/** Where the visitor was on each history entry of this page when they left it: how far down a page how wide and how long. */
const places = new Map<string, { y: number; wide: number; tall: number }>();

/**
 * Puts the page where the visitor left it, when they come back to an entry of the history. Browsers do that themselves,
 * with one exception: where the entry's address names a section ("#faq"), Chrome goes to that section even if the
 * visitor had scrolled on before leaving. So this looks once the browser has had its turn, before the screen is drawn,
 * and once more a frame later, because Chrome may go to the section only then.
 */
function comeBack() {
  const key = entries()?.currentEntry?.key,
    place = key ? places.get(key) : undefined;
  if (!place) return;
  const put = () => {
    const same = place.wide === innerWidth && Math.abs(place.tall - document.documentElement.scrollHeight) < 2;
    if (same && Math.abs(scrollY - place.y) > 1) scrollTo({ top: place.y, behavior: "instant" });
  };
  requestAnimationFrame(() => {
    put();
    requestAnimationFrame(put);
  });
}

/** The plastic parts. They float over the coloured page and under its text. */
export default function KitScene() {
  const host = useRef<HTMLDivElement>(null);

  // Before the browser paints, and before it puts the page back where it was after Back: a device that showed
  // pictures last time starts with them. (On a page that is loaded afresh, the line in the page itself has done it.)
  useLayoutEffect(() => {
    if (recall()) host.current!.parentElement!.dataset.flat = "";
    comeBack();
  }, []);

  useEffect(() => {
    // `stop` ends everything this component set up; `kit` ends only the 3D, when it has to be given up.
    const stop = new AbortController(),
      kit = new AbortController(),
      page = host.current!.parentElement!,
      heard = { passive: true, signal: stop.signal } as const;
    // The page's own code has started. (If it never does, a line in the page itself closes the page up: see the home page.)
    page.dataset.kit = "";

    // A link to a section glides there: the stylesheet does that while the page is marked data-glide. When the browser
    // itself puts the page back where it was (Back, Forward, a page loaded again), that must not be a ride, so the
    // mark is set a moment after the page is up, and taken away for a moment at every step through the history.
    let glide = 0;
    const glideSoon = () => {
      clearTimeout(glide);
      delete page.dataset.glide;
      glide = window.setTimeout(() => (page.dataset.glide = ""), 400);
    };
    if (document.readyState === "complete") glideSoon();
    else addEventListener("load", glideSoon, { once: true, signal: stop.signal });

    // The section that the address names is the visitor's place only while they are at it or on their way to it. A
    // link to a section of this page glides there, which takes a moment; `bound` is when that moment is over at the
    // latest. An address can also be an old one: after Back or a reload the browser puts the page back where it was,
    // not at that section. The browser reports a step through the history and a followed link in the same way, so a
    // click on a link just before tells them apart (`clicked`).
    let bound = 0,
      clicked = -1000;
    addEventListener(
      "click",
      (e) => {
        const a = (e.target as Element).closest?.<HTMLAnchorElement>("a[href]");
        if (!a) return;
        clicked = performance.now();
        const plain = e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
        if (plain && a.hash.length > 1 && a.origin === location.origin && a.pathname === location.pathname)
          bound = clicked + 2500;
      },
      { capture: true, signal: stop.signal },
    );
    addEventListener(
      "popstate",
      () => {
        if (performance.now() - clicked < 100) return;
        bound = 0;
        glideSoon();
        // (a browser may put the page back straight after this, going by the style as it last worked it out)
        void getComputedStyle(document.documentElement).scrollBehavior;
        comeBack();
      },
      { capture: true, signal: stop.signal },
    );
    // Each time the visitor leaves an entry of the history (for a section, another page, or by Back and Forward),
    // where they were on it is noted, for `comeBack`. The page is still as they saw it when the browser says so.
    entries()?.addEventListener(
      "currententrychange",
      (e) => {
        if (e.from.key !== entries()?.currentEntry?.key)
          places.set(e.from.key, { y: scrollY, wide: innerWidth, tall: document.documentElement.scrollHeight });
      },
      { signal: stop.signal },
    );
    for (const type of ["wheel", "touchmove", "keydown"]) addEventListener(type, () => (bound = 0), heard);
    document.addEventListener("scrollend", () => (bound = 0), heard);
    const named = () => {
      if (location.hash.length < 2) return null;
      let el: HTMLElement | null = null;
      try {
        el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      } catch {
        // not an address that names anything
      }
      return el && (performance.now() < bound || startsAt(el)) ? el : null;
    };

    // What the page is to be: not known yet, the 3D models ("live") or their pictures ("flat"). A page that the line
    // in the page itself has already closed up starts as pictures. Paper has no 3D, so a page that is being printed
    // shows pictures whatever it is to be afterwards.
    let want: "" | "live" | "flat" = "flat" in page.dataset ? "flat" : "",
      printing = false;
    const show = (at = named()) => {
      const mode = printing ? "flat" : want;
      relay(
        page,
        () => {
          page.toggleAttribute("data-live", mode === "live");
          page.toggleAttribute("data-flat", mode === "flat");
        },
        at,
      );
    };
    const flat = () => {
      remember(true);
      want = "flat";
      show();
    };
    const live = () => {
      remember(false);
      want = "live";
      show();
    };
    /** Whatever part of the 3D is running is taken down, and the page closes up around its text and pictures. */
    const giveUp = () => {
      kit.abort();
      if (!stop.signal.aborted) flat();
    };
    let on: ReturnType<typeof surface> = null,
      started = false;
    /** Ends when the page is not being printed. The 3D never starts on a page that is laid out for paper. */
    let printed: Promise<void> | undefined,
      offPaper = () => {};
    // Text first: the 3D is looked into once the page itself has finished, and its code is fetched only if it can run.
    const timer = setTimeout(async () => {
      await opened(kit.signal);
      if (kit.signal.aborted) return;
      const drawnBy = await ask(kit.signal);
      if (kit.signal.aborted) return;
      if (drawnBy === "soft" || !(on = surface())) return flat();
      try {
        const { startKit } = await import("./scene");
        await printed;
        if (kit.signal.aborted || !host.current) return;
        started = true;
        live();
        await startKit({ host: host.current, page, signal: kit.signal, lost: giveUp, ...on });
      } catch {
        // the 3D code did not arrive or did not start
        giveUp();
      }
    }, 60);

    // Paper has no scrolling either. The page is printed with its pictures and with its folded parts open, and put
    // back afterwards: where the visitor was, if the window is still the size it was.
    let before = { y: 0, wide: 0, high: 0, flat: false, at: null as HTMLElement | null },
      unfolded: [HTMLDetailsElement, string | null][] = [];
    const folds = !CSS.supports("selector(::details-content)");
    addEventListener(
      "beforeprint",
      () => {
        if (printing) return;
        printing = true;
        // (said on the page too: the analytics set-up does not count parts that are opened for the paper)
        page.dataset.paper = "";
        printed = new Promise((done) => (offPaper = done));
        before = { y: scrollY, wide: innerWidth, high: innerHeight, flat: want === "flat", at: named() };
        for (const img of page.querySelectorAll<HTMLImageElement>("img.mk-still")) img.loading = "eager";
        // An older browser cannot show a folded part from the stylesheet (see the print rules), so they are opened
        // here. Those that share a name close each other, so the name is put aside meanwhile.
        if (folds) {
          unfolded = [...page.querySelectorAll<HTMLDetailsElement>("details:not([open])")].map((d) => [
            d,
            d.getAttribute("name"),
          ]);
          for (const [d] of unfolded) {
            d.removeAttribute("name");
            d.open = true;
          }
        }
        show(before.at);
      },
      { signal: stop.signal },
    );
    const afterPrint = () => {
      if (!printing) return;
      printing = false;
      delete page.dataset.paper;
      for (const [d] of unfolded) d.open = false;
      for (const [d, name] of unfolded) if (name) d.setAttribute("name", name);
      unfolded = [];
      // (their place is the one they had before the paper: the paper's page is short, and at its end every section
      // on the last screen would pass for the one the address names)
      show(before.at);
      if (before.flat === (want === "flat") && before.wide === innerWidth && before.high === innerHeight)
        scrollTo({ top: before.y, behavior: "instant" });
      offPaper();
      printed = undefined;
    };
    addEventListener("afterprint", afterPrint, { signal: stop.signal });
    return () => {
      clearTimeout(timer);
      clearTimeout(glide);
      stop.abort();
      kit.abort();
      offPaper();
      // a surface that the scene never took over is given back
      if (on && !started) on.context.getExtension("WEBGL_lose_context")?.loseContext();
      delete page.dataset.live;
      delete page.dataset.kit;
      delete page.dataset.glide;
      delete page.dataset.paper;
    };
  }, []);

  return <div ref={host} aria-hidden="true" className="mk-canvas" />;
}
