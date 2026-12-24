/** Name tags, speech bubbles and signs. They live in one plain layer over the picture; the engine
 * moves them each frame. */
import { useEffect, useState } from "react";
import { useWorld, type AgentView, type CityMap } from "../../store/world";
import { theWorld } from "./engine";
import { SPOTS } from "./globe";
import { anchors, useView } from "./view";

const EMOTE_ICON: Record<string, string> = { wave: "👋", nod: "🙂", laugh: "😂", cheer: "🎉", shrug: "🤷" };
const ACTIVITY_ICON: Record<string, string> = {
  eating: "🍽️",
  sleeping: "💤",
  playing: "⚽",
  reading: "📖",
  relaxing: "🌿",
  working: "💼",
};
const ROLE_ICON: Record<string, string> = { police: "👮" };

const register = (key: string) => (el: HTMLElement | null) => {
  if (!el) return;
  el.style.display = "none"; // until the engine has placed it
  anchors.set(key, el);
  return () => {
    if (anchors.get(key) === el) anchors.delete(key);
  };
};

/** True until `until` (performance.now() ms), re-rendering once when it expires. */
function useUntil(until: number | undefined): boolean {
  const [, bump] = useState(0);
  const left = until === undefined ? 0 : until - performance.now();
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => bump((n) => n + 1), left + 20);
    return () => clearTimeout(t);
  }, [until, left]);
  return left > 0;
}

function AgentTag({ agent, selected }: { agent: AgentView; selected: boolean }) {
  const showSpeech = useUntil(agent.speech?.until);
  const showEmote = useUntil(agent.emote?.until);
  const addressee = useWorld((s) => (agent.speech?.to ? s.agents[agent.speech.to]?.name : undefined));
  const setSelected = useWorld((s) => s.setSelected);
  return (
    <div className="above-head">
      {showSpeech && agent.speech && (
        <div className="bubble">
          {addressee && <div className="bubble-to">→ {addressee}</div>}
          {agent.speech.text}
        </div>
      )}
      {showEmote && agent.emote && EMOTE_ICON[agent.emote.kind] && (
        <div className="emote-icon">{EMOTE_ICON[agent.emote.kind]}</div>
      )}
      <button className={selected ? "nametag selected" : "nametag"} onClick={() => setSelected(agent.id)}>
        <span className={agent.activity === "walking" ? "dot walking" : "dot"} />
        {agent.role && ROLE_ICON[agent.role]} {agent.name} {ACTIVITY_ICON[agent.activity]}
      </button>
    </div>
  );
}

function Anchor({ id, children }: { id: string; children: React.ReactNode }) {
  const [ref] = useState(() => register(id));
  return (
    <div className="tag-anchor" ref={ref}>
      {children}
    </div>
  );
}

export function TagLayer({ map }: { map: CityMap }) {
  const agents = useWorld((s) => s.agents);
  const selected = useWorld((s) => s.selected);
  const level = useView((s) => s.level);
  const tags = useView((s) => s.agents);
  const places = useView((s) => s.places);
  return (
    <div className="tag-layer">
      {level === "planet" &&
        SPOTS.map((p) => (
          <Anchor key={p.id} id={`spot:${p.id}`}>
            <button className="districttag" onClick={() => theWorld()?.go(p.id)}>
              {p.name}
            </button>
          </Anchor>
        ))}
      {level === "zones" &&
        map.zones?.map((z) => (
          <Anchor key={z.name} id={`zone:${z.name}`}>
            <div className="zonetag">{z.name}</div>
          </Anchor>
        ))}
      {places.map((id) => (
        <Anchor key={id} id={`place:${id}`}>
          <div className="placetag">{map.places.find((p) => p.id === id)?.name}</div>
        </Anchor>
      ))}
      {tags.map((id) =>
        agents[id] ? (
          <Anchor key={id} id={`agent:${id}`}>
            <AgentTag agent={agents[id]} selected={id === selected} />
          </Anchor>
        ) : null,
      )}
    </div>
  );
}
