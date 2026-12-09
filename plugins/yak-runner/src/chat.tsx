/**
 * Yak Runner while you wait: a row at the foot of the chat, under the live
 * turn. Once a turn has worked for WAIT_MS, Yako stands where the reply will
 * land; a click or Space opens the row into the runner. When the reply lands a
 * game in progress pauses and folds to Yako with the score until the next
 * send; a Yako who was only waiting leaves.
 *
 * Keys reach the game only while its canvas has focus, and the canvas lets go
 * of focus when the row folds, so Space in the message box still dictates.
 */
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { ComponentType } from "react";
import {
  useSessionProjectionSync,
  useSessionSelector,
} from "@bonsai/frontend-sdk";

import { createYakRunner, YAK_RUNNER_HEIGHT } from "./game.ts";
import { HIDDEN, stepForRun, WAIT_MS, waitStore } from "./wait.ts";
import type { Phase, WaitStore } from "./wait.ts";

/** Idle and folded show Yako's rows of the strip, 84 to 134. */
const CROP_TOP = 84;
const CROP_HEIGHT = 50;
/** Where the folded score starts: just right of Yako. */
const SCORE_LEFT = 84;
const MOTION = "var(--kay-duration-slow, 300ms) var(--kay-ease-out, ease-out)";

// Bonsai's chat state, typed by hand (the app has no SDK types): a shape change
// reads as "not working" instead of crashing the row in every chat.
const isRunning = (slice: {
  readonly agentState?: { readonly run?: { readonly status?: string } };
}): boolean => slice.agentState?.run?.status === "running";

function readInk(): string {
  return getComputedStyle(document.documentElement)
    .getPropertyValue("--kay-color-text-primary")
    .trim();
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

export function YakRunnerWait({
  sessionId,
}: {
  readonly sessionId: string;
}): React.JSX.Element | null {
  const running = useSessionSelector(sessionId, isRunning);
  const live = useSessionProjectionSync(sessionId).status === "live";
  const store = waitStore(sessionId);
  const phase = useSyncExternalStore(
    store.subscribe,
    () => store.phase,
    () => store.phase,
  );

  useEffect(() => {
    const game = store.game;
    const step = stepForRun({
      running,
      live,
      inRun: store.inRun,
      shown: store.phase.kind,
      game:
        game === null
          ? null
          : { mode: game.mode, score: game.score, hi: game.hi },
    });
    if (step.kind === "wait") {
      store.setInRun(true);
      store.set(HIDDEN);
      const timer = setTimeout(() => store.set({ kind: "idle" }), WAIT_MS);
      return () => clearTimeout(timer);
    }
    if (step.kind === "fold") {
      store.setInRun(false);
      game?.fold();
      store.set({ kind: "folded", score: step.score, hi: step.hi });
    } else if (step.kind === "hide") {
      store.setInRun(false);
      store.set(HIDDEN);
    }
    return undefined;
  }, [store, running, live]);

  if (phase.kind === "hidden") return null;
  return <YakRunnerRow store={store} phase={phase} />;
}

function YakRunnerRow({
  store,
  phase,
}: {
  readonly store: WaitStore;
  readonly phase: Exclude<Phase, { kind: "hidden" }>;
}): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inkRef = useRef("");

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return undefined;
    // The theme's ink, read once and again only when the theme changes: the
    // game asks for it every frame, and computed style is not a per-frame read.
    inkRef.current = readInk();
    const game = createYakRunner(canvas, {
      ink: () => inkRef.current,
      onStart: () => store.set({ kind: "play" }),
      onUnfold: () => store.set({ kind: "play" }),
    });
    store.attach(game);
    // Remounted on a folded row (the chat was rebuilt): draw it folded too.
    if (store.phase.kind === "folded") game.fold();
    const themeObserver = new MutationObserver(() => {
      inkRef.current = readInk();
      game.redraw();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-kay-theme", "data-color-scheme"],
    });
    return () => {
      themeObserver.disconnect();
      game.destroy();
      store.detach(game);
    };
  }, [store]);

  const open = phase.kind === "play";
  const folded = phase.kind === "folded";
  const still = prefersReducedMotion();

  return (
    <div
      data-yak-runner={phase.kind}
      onPointerDownCapture={folded ? () => store.game?.resume() : undefined}
      style={{
        position: "relative",
        width: "100%",
        minWidth: 0,
        overflow: "hidden",
        boxSizing: "content-box",
        height: open ? YAK_RUNNER_HEIGHT : CROP_HEIGHT,
        // Open, the strip sits in a 2px stroked rounded frame.
        border: `2px solid ${open ? "var(--kay-color-border-focus)" : "transparent"}`,
        borderRadius: 16,
        marginBottom: folded ? 8 : 0,
        cursor: "pointer",
        transition: still
          ? "none"
          : `height ${MOTION}, border-color ${MOTION}`,
      }}
    >
      <canvas
        ref={canvasRef}
        tabIndex={0}
        aria-label="Yak Runner"
        style={{
          display: "block",
          width: "100%",
          height: YAK_RUNNER_HEIGHT,
          imageRendering: "pixelated",
          borderRadius: 16,
          outline: "none",
          cursor: "pointer",
          transform: open ? "none" : `translateY(-${CROP_TOP}px)`,
          transition: still ? "none" : `transform ${MOTION}`,
        }}
      />
      {folded && (
        <div
          style={{
            position: "absolute",
            left: SCORE_LEFT,
            bottom: 6,
            display: "flex",
            alignItems: "baseline",
            gap: 10,
            fontSize: 13,
            lineHeight: "16px",
            color: "var(--kay-color-text-secondary)",
            fontVariantNumeric: "tabular-nums",
            pointerEvents: "none",
          }}
        >
          <b style={{ fontWeight: 600, color: "var(--kay-color-text-primary)" }}>
            {phase.score.toLocaleString()}
          </b>
          {phase.hi > phase.score && <span>Best {phase.hi.toLocaleString()}</span>}
        </div>
      )}
    </div>
  );
}

interface TranscriptTailSlots {
  readonly registerTranscriptTail?: (
    descriptor: { readonly id: string; readonly order?: number },
    component: ComponentType<{ readonly sessionId: string }>,
  ) => { dispose(): void };
}

/**
 * Bonsai calls this when the app is turned on; turning it off disposes it. A
 * Bonsai too old to have the chat's tail spot shows nothing.
 */
export default function activate(api: { readonly slots: TranscriptTailSlots }): {
  dispose(): void;
} {
  if (api.slots.registerTranscriptTail === undefined)
    return { dispose: () => undefined };
  return api.slots.registerTranscriptTail(
    { id: "yak-runner", order: 10 },
    YakRunnerWait,
  );
}
