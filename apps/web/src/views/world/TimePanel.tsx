/** The time of day: a slider through 24 hours, quick picks, and a clock that can run by itself. */
import { useState } from "react";
import { theWorld } from "./engine";
import { PRESETS, clockText, periodOf } from "./time";
import { clock, useView } from "./view";

const SPEEDS = [
  { minutes: 10, name: "Slow" },
  { minutes: 5, name: "Normal" },
  { minutes: 2, name: "Fast" },
  { minutes: 1, name: "Very fast" },
];

export function TimePanel() {
  const minute = useView((s) => s.minute);
  const playing = useView((s) => s.playing);
  const chosen = useView((s) => s.chosen);
  const [speed, setSpeed] = useState(clock.dayMinutes);
  const hour = minute / 60;
  const pick = (h: number) => {
    clock.set(h);
    useView.setState({ minute: Math.round(h * 60) % 1440, chosen: true });
  };
  return (
    <section className="timepanel" aria-label="Time of day">
      <header>
        <button
          className="play"
          aria-label={playing ? "Pause the day" : "Let the day run"}
          title={playing ? "Pause" : "Let the day run"}
          onClick={() => {
            clock.play(!playing);
            useView.setState({ playing: !playing, chosen: true });
          }}
        >
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path d={playing ? "M2 1h3v10H2zM7 1h3v10H7z" : "M2.5 1 10.5 6 2.5 11z"} />
          </svg>
        </button>
        <b>{clockText(hour)}</b>
        <span>{periodOf(hour)}</span>
        <select
          aria-label="Length of a day"
          value={speed}
          onChange={(e) => {
            clock.dayMinutes = Number(e.target.value);
            setSpeed(clock.dayMinutes);
          }}
        >
          {SPEEDS.map((s) => (
            <option key={s.minutes} value={s.minutes}>
              {s.name} ({s.minutes} min a day)
            </option>
          ))}
        </select>
      </header>
      <input
        type="range"
        min={0}
        max={1439}
        step={1}
        value={minute}
        aria-label="Time"
        aria-valuetext={`${clockText(hour)}, ${periodOf(hour)}`}
        onChange={(e) => pick(Number(e.target.value) / 60)}
      />
      <div>
        {PRESETS.map((p) => (
          <button key={p.name} onClick={() => pick(p.hour)}>
            {p.name}
          </button>
        ))}
        {chosen && (
          <button
            className="own"
            title="Each place shows its own time of day again"
            onClick={() => theWorld()?.ownTime()}
          >
            Reset
          </button>
        )}
      </div>
    </section>
  );
}
