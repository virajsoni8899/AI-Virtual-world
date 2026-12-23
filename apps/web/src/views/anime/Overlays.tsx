/** Name tags, speech bubbles, emote icons and place labels.
 *
 * They live in ONE plain DOM layer over the canvas (TagLayer). A single projector inside the 3D
 * scene (TagProjector) moves every label each frame by writing its CSS transform directly. This
 * avoids one React root per label (drei <Html>), which was slower and threw when labels were
 * mounted and unmounted quickly while zooming. */
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useState } from "react";
import * as THREE from "three";
import { positionAt, useWorld, type AgentView, type CityMap } from "../../store/world";
import { appearanceFor } from "../scene/appearance";
import { DISPLAY_SCALE } from "./crowd/rig";
import type { LabelLevel } from "./labels";
import type { DistrictFrame } from "../planet/sphere";
import { DISTRICTS, type District } from "../planet/terrain";

const EMOTE_ICON: Record<string, string> = { wave: "👋", nod: "🙂", laugh: "😂", cheer: "🎉", shrug: "🤷" };

const ACTIVITY_ICON: Record<string, string> = { eating: "🍽️", sleeping: "💤", playing: "⚽", reading: "📖", relaxing: "🌿", working: "💼" };
const ROLE_ICON: Record<string, string> = { police: "👮" };

/** DOM elements to position: key "agent:<id>" or "place:<id>". */
const anchors = new Map<string, HTMLElement>();

function register(key: string) {
  return (el: HTMLElement | null) => {
    if (el) anchors.set(key, el);
    else anchors.delete(key);
  };
}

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
  return (
    <div className="tag-anchor" ref={register(`agent:${agent.id}`)}>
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
          {agent.role && ROLE_ICON[agent.role]} {agent.name} {ACTIVITY_ICON[agent.activity]}
        </div>
      </div>
    </div>
  );
}

/** Plain DOM layer over the canvas (render it as a sibling of <Canvas>). */
export function TagLayer({
  ids,
  level,
  map,
  onDistrict,
}: {
  ids: readonly string[];
  level: LabelLevel;
  map: CityMap;
  onDistrict: (d: District) => void;
}) {
  const agents = useWorld((s) => s.agents);
  const selected = useWorld((s) => s.selected);
  return (
    <div className="tag-layer">
      {level === "planet" &&
        DISTRICTS.map((d) => (
          <div key={d.id} className="tag-anchor" ref={register(`district:${d.id}`)}>
            <button className="districttag" onClick={() => onDistrict(d)}>
              📍 {d.name}
            </button>
          </div>
        ))}
      {level === "zones" &&
        map.zones?.map((z) => (
          <div key={z.name} className="tag-anchor" ref={register(`zone:${z.name}`)}>
            <div className="zonetag">{z.name}</div>
          </div>
        ))}
      {level === "places" &&
        map.places.map((p) => (
          <div key={p.id} className="tag-anchor" ref={register(`place:${p.id}`)}>
            <div className="placetag">{p.name}</div>
          </div>
        ))}
      {ids.map((id) => (agents[id] ? <AgentTag key={id} agent={agents[id]} selected={id === selected} /> : null))}
    </div>
  );
}

const v = new THREE.Vector3();

/** Inside <Canvas>: projects every registered label to the screen once per frame. */
export function TagProjector({ map, frame }: { map: CityMap; frame: DistrictFrame }) {
  const { camera, size } = useThree();
  const normal = new THREE.Vector3();
  const toCam = new THREE.Vector3();
  const nodes = new Map(map.nodes.map((n) => [n.id, n]));
  const heights = new Map(map.buildings.map((b) => [b.place, b.h]));
  useFrame(() => {
    const agents = useWorld.getState().agents;
    const now = performance.now();
    for (const [key, el] of anchors) {
      const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
      if (kind === "district") {
        v.set(0, 30, 0); // the district's own label floats above its centre
      } else if (kind === "zone") {
        const zone = map.zones?.find((k) => k.name === id);
        if (!zone) continue;
        v.set(zone.x, 30, zone.z);
      } else if (kind === "agent") {
        const a = agents[id];
        if (!a) continue;
        const { x, z } = positionAt(a, now);
        const h = appearanceFor(a.id).height * DISPLAY_SCALE;
        v.set(x, (a.activity === "sitting" ? 1.45 : 1.9) * h, z);
      } else {
        const place = map.places.find((p) => p.id === id);
        const n = place && nodes.get(place.anchor);
        if (!place || !n) continue;
        v.set(n.x, (heights.get(place.id) ?? 3) + 3, n.z);
      }
      v.applyQuaternion(frame.quaternion).add(frame.origin); // district -> planet coordinates
      normal.copy(v).normalize();
      const behindPlanet = toCam.copy(camera.position).sub(v).dot(normal) < 0;
      v.project(camera);
      const off = behindPlanet || v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2;
      el.style.display = off ? "none" : "";
      if (!off) {
        const sx = ((v.x + 1) / 2) * size.width;
        const sy = ((1 - v.y) / 2) * size.height;
        el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
      }
    }
  });
  return null;
}
