"use client";

import { createContext, useContext, useSyncExternalStore } from "react";
import type { Game, UiState, UiStore } from "../game/types";

/** The UI store exists from the first paint; the game arrives when it has loaded. */
export const GameContext = createContext<{ ui: UiStore; game: Game | null } | null>(null);

function useStore() {
  const store = useContext(GameContext);
  if (!store) throw new Error("This component must be inside the game");
  return store;
}

/**
 * One slice of the UI state. The component draws again only when that slice changes, so select what is stored
 * (s => s.objective), not something made on the spot (s => ({ ...s.objective })).
 */
export function useUi<T>(select: (s: UiState) => T): T {
  const { ui } = useStore();
  const read = () => select(ui.get());
  return useSyncExternalStore(ui.subscribe, read, read);
}

/** The game, or null while it is still loading. */
export const useGame = (): Game | null => useStore().game;
/** The store itself, for the values that change every frame (ui.fast) and for ui.set. */
export const useUiStore = (): UiStore => useStore().ui;
