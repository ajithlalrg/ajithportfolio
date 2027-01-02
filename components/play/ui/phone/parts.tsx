"use client";

/** Small parts the phone's apps share. */
import type { CSSProperties, ReactNode } from "react";
import type { Game, UiStore } from "../../game/types";
import { Icon, type IconName } from "../kit";
import { useUi } from "../store";

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * A plate that can be off and still be landed on: the arrow keys skip a disabled button, and the list would then never
 * scroll to it, nor would anyone find out why it is off. An off plate does nothing when pressed; the reason is written
 * beside it by whoever uses it.
 */
export function Act({
  children,
  onClick,
  kind = "plain",
  icon,
  off,
  auto,
}: {
  children: ReactNode;
  onClick: () => void;
  kind?: "go" | "plain" | "danger" | "quiet";
  icon?: IconName;
  /** why it cannot be pressed now */
  off?: string | null;
  auto?: boolean;
}) {
  return (
    <button
      type="button"
      className={`dl-plate dl-plate--${kind} dl-act`}
      aria-disabled={off ? true : undefined}
      title={off ?? undefined}
      data-autofocus={auto ? "" : undefined}
      onClick={() => {
        if (!off) onClick();
      }}
    >
      {icon && <Icon name={icon} />}
      <span>{children}</span>
    </button>
  );
}

/** A slanted, striped bar like the ones on the HUD. */
export function Meter({ value, tone }: { value: number; tone?: "sun" | "green" | "cyan" | "pink" }) {
  return <span className="dl-meter" data-tone={tone} aria-hidden="true" style={{ "--v": clamp01(value) } as CSSProperties} />;
}

/** The game's notes are hidden behind the phone: an app shows the latest of its own kind itself. */
export const useNote = (icon: string) =>
  useUi((s) => {
    for (let i = s.toasts.length - 1; i >= 0; i--) if (s.toasts[i].icon === icon) return s.toasts[i].text;
    return "";
  });

/** The last message each game has shown in the Messages app, so that the home screen can count the new ones. */
const READ = new WeakMap<UiStore, number>();
export const lastRead = (ui: UiStore) => READ.get(ui) ?? 0;
const unread = (ui: UiStore) => ui.get().messages.filter((m) => m.id > lastRead(ui)).length;
export const markRead = (game: Game, id: number) => {
  if (id <= lastRead(game.ui)) return;
  READ.set(game.ui, id);
  game.save.data.unread = unread(game.ui);
  game.save.commit();
};
/** Keeps the number of unread lines in the save, where the lines themselves are. Returns what ends it. */
export function keepUnread(game: Game): () => void {
  const { ui, save } = game;
  // the lines of the last visit come back with the ids below 0, the newest as -1
  const old = save.data.unread ?? 0;
  if (old > 0 && !READ.has(ui)) READ.set(ui, -old - 1);
  let seen = ui.get().messages;
  return ui.subscribe(() => {
    const now = ui.get().messages;
    if (now === seen) return;
    seen = now;
    // (the game writes the save a moment after every new line)
    save.data.unread = unread(ui);
  });
}
