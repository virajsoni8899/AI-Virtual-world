/** Name tags, speech bubbles, emote icons and place labels as light DOM overlays. */
import { Html } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import type { Group } from "three";
import { positionAt, useWorld, type AgentView, type CityMap } from "../../store/world";
import { appearanceFor } from "../scene/appearance";
import { DISPLAY_SCALE } from "./crowd/rig";

const EMOTE_ICON: Record<string, string> = { wave: "👋", nod: "🙂", laugh: "😂", cheer: "🎉", shrug: "🤷" };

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
  const ref = useRef<Group>(null);
  const showSpeech = useUntil(agent.speech?.until);
  const showEmote = useUntil(agent.emote?.until);
  const addressee = useWorld((s) => (agent.speech?.to ? s.agents[agent.speech.to]?.name : undefined));
  const h = appearanceFor(agent.id).height * DISPLAY_SCALE;
  useFrame(() => {
    const { x, z } = positionAt(agent, performance.now());
    ref.current?.position.set(x, (agent.activity === "sitting" ? 1.45 : 1.9) * h, z);
  });
  return (
    <group ref={ref}>
      <Html center zIndexRange={[10, 0]} pointerEvents="none">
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
          <div className={selected ? "nametag selected" : "nametag"}>
            <span className={agent.activity === "walking" ? "dot walking" : "dot"} />
            {agent.name}
          </div>
        </div>
      </Html>
    </group>
  );
}

export function AgentOverlays({ ids }: { ids: readonly string[] }) {
  const agents = useWorld((s) => s.agents);
  const selected = useWorld((s) => s.selected);
  return (
    <>
      {ids.map((id) =>
        agents[id] ? <AgentTag key={id} agent={agents[id]} selected={id === selected} /> : null,
      )}
    </>
  );
}

export function PlaceLabels({ map }: { map: CityMap }) {
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  return (
    <>
      {map.places.map((p) => {
        const n = nodes.get(p.anchor);
        if (!n) return null;
        return (
          <Html key={p.id} position={[n.x, p.indoor ? 11 : 5, n.z]} center zIndexRange={[5, 0]} pointerEvents="none">
            <div className="placetag">{p.name}</div>
          </Html>
        );
      })}
    </>
  );
}
