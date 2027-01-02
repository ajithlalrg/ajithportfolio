"use client";

/** The pause menu: carry on, the settings, the controls, starting over, and the way to the profile. */
import { useRef, useState } from "react";
import { WORDS } from "../game/config";
import type { GameContent, Settings } from "../game/types";
import { helpRows, type Device, type HelpRow } from "./controls";
import { Icon, Key, Plate, Segments, Slider, Toggle, useMenuNav } from "./kit";
import { useGame, useUi } from "./store";

type Pane = "settings" | "controls" | "reset";
const QUALITY: readonly { value: Settings["quality"]; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
];

/** The settings themselves: the phone's Settings app shows the same ones. */
export function SettingsPane() {
  const game = useGame();
  const s = useUi((state) => state.settings);
  const set = (patch: Partial<Settings>) => game?.configure(patch);
  return (
    <div className="dl-pane" key="settings">
      <h3 className="dl-pane__title">Settings</h3>
      <div className="dl-pane__group">
        <Segments label="Picture quality" value={s.quality} options={QUALITY} onChange={(quality) => set({ quality })} />
      </div>
      <div className="dl-pane__group">
        <Slider label="Everything" value={s.master} onChange={(master) => set({ master })} />
        <Slider label="Music" value={s.music} onChange={(music) => set({ music })} />
        <Slider label="Sounds" value={s.sfx} onChange={(sfx) => set({ sfx })} />
      </div>
      <div className="dl-pane__group">
        <Toggle label="Vibration" on={s.vibration} onChange={(vibration) => set({ vibration })} />
        <Toggle label="Camera shake" on={s.shake} onChange={(shake) => set({ shake })} />
        <Toggle label="Invert look up and down" on={s.invertY} onChange={(invertY) => set({ invertY })} />
        <Toggle label="Show frames a second" on={s.showFps} onChange={(showFps) => set({ showFps })} />
      </div>
    </div>
  );
}

function ControlsPane({ device }: { device: Device }) {
  const game = useGame();
  const groups = new Map<string, HelpRow[]>();
  for (const r of helpRows(game, device)) groups.set(r.group, [...(groups.get(r.group) ?? []), r]);
  return (
    // it can be landed on: the arrow keys and a gamepad then scroll it
    <div className="dl-pane" key="controls" tabIndex={0} data-dl-scroll="" aria-label="The list of controls">
      <h3 className="dl-pane__title">Controls</h3>
      <div className="dl-help">
        {[...groups].map(([group, rows]) => (
          <section key={group} className="dl-help__group">
            {groups.size > 1 && <h4>{group}</h4>}
            <dl>
              {rows.map((r) => (
                <div key={r.label}>
                  <dt>{r.label}</dt>
                  <dd>
                    {r.keys.map((k) =>
                      // a name that is a phrase ("Left stick", "W or Up") is written out; a single key is drawn as a key
                      device === "touch" || k.includes(" ") || k.length > 6 ? (
                        <span key={k} className="dl-help__where">
                          {k}
                        </span>
                      ) : (
                        <Key key={k} k={k} device={k.length > 1 ? "keyboard" : device} />
                      ),
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </div>
  );
}

export default function Pause({ content, touch }: { content: GameContent; touch: boolean }) {
  const game = useGame();
  const device = useUi((s) => s.device);
  const [pane, setPane] = useState<Pane>("settings");
  const box = useRef<HTMLDivElement>(null);
  const resume = () => game?.show("play");
  useMenuNav(box, game, { active: true, onBack: () => (pane === "reset" ? setPane("settings") : resume()) });
  const restart = () => {
    if (!game) return;
    game.save.reset();
    location.reload();
  };
  return (
    <div className="dl-veil dl-veil--pause" ref={box} role="dialog" aria-modal="true" aria-label="Paused">
      <div className="dl-pause">
        <nav className="dl-pause__menu" aria-label="Pause menu">
          <h2 className="dl-pause__title">Paused</h2>
          <Plate kind="go" auto onClick={resume} icon="arrow">
            Resume
          </Plate>
          <button type="button" className="dl-tab" aria-pressed={pane === "settings"} onClick={() => setPane("settings")}>
            Settings
          </button>
          <button type="button" className="dl-tab" aria-pressed={pane === "controls"} onClick={() => setPane("controls")}>
            Controls
          </button>
          <button type="button" className="dl-tab" aria-pressed={pane === "reset"} onClick={() => setPane("reset")}>
            New game
          </button>
          <a className="dl-tab dl-tab--out" href={content.links.home}>
            <span>Read the profile</span>
            <Icon name="arrow" />
          </a>
        </nav>
        <div className="dl-pause__pane">
          {pane === "settings" && <SettingsPane />}
          {pane === "controls" && <ControlsPane device={touch ? "touch" : device} />}
          {pane === "reset" && (
            <div className="dl-pane" key="reset">
              <h3 className="dl-pane__title">Start a new game?</h3>
              <p className="dl-pane__text">
                Your {WORDS.mission}s, fact cards and {WORDS.cash} are cleared, and the story begins again. Your settings stay as they are.
              </p>
              <div className="dl-pane__actions">
                <Plate kind="danger" onClick={restart}>
                  Yes, start over
                </Plate>
                <Plate onClick={() => setPane("settings")}>Keep my game</Plate>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
