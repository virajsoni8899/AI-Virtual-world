/** The planet with its six places, and the controls to travel between them. */
import { useEffect, useRef } from "react";
import { useWorld } from "../../store/world";
import { SPACE, type ViewId } from "./camera";
import { theWorld } from "./engine";
import { PLACES, SPOTS } from "./globe";
import { TagLayer } from "./Overlays";
import { TimePanel } from "./TimePanel";
import { useView } from "./view";

const STOPS: { id: ViewId; name: string }[] = [
  { id: "world", name: "Whole world" },
  ...SPOTS.map(({ id, name }) => ({ id, name })),
];

function Places() {
  const here = useView((s) => s.here);
  const { name, line } = here === "world" ? SPACE : PLACES[here];
  return (
    <nav className="places" aria-label="Places">
      <p>
        <b>{name}</b> {line} {here !== "world" && here !== "harbour" && "Nobody lives here yet."}
      </p>
      <div>
        {STOPS.map((s) => (
          <button
            key={s.id}
            className={s.id === here ? "on" : ""}
            aria-current={s.id === here}
            onClick={() => theWorld()?.go(s.id)}
          >
            {s.name}
          </button>
        ))}
      </div>
    </nav>
  );
}

export function World() {
  const box = useRef<HTMLDivElement>(null);
  const map = useWorld((s) => s.map);
  const ready = useView((s) => s.ready);
  const problem = useView((s) => s.problem);
  const stats = useView((s) => s.stats);
  useEffect(() => {
    const world = theWorld();
    world?.attach(box.current!);
    return () => world?.detach();
  }, []);
  return (
    <div className="world" ref={box}>
      {problem ? <p className="building">{problem}</p> : !ready && <p className="building">Building the world…</p>}
      {ready && map && <TagLayer map={map} />}
      {ready && <Places />}
      {ready && <TimePanel />}
      {stats && <div className="hud">{stats}</div>}
    </div>
  );
}
