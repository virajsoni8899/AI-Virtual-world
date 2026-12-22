import { Html } from "@react-three/drei";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Group, Mesh } from "three";
import { positionAt, useWorld, type AgentView } from "../../store/world";
import { appearanceFor, facing, walkPose } from "./appearance";

const STRIDE = 1.6; // radians of walk phase per metre

interface Props {
  agent: AgentView;
  selected: boolean;
  onSelect: (id: string) => void;
}

function Limb({ length, radius, color, children }: { length: number; radius: number; color: string; children?: React.ReactNode }) {
  return (
    <>
      <mesh position={[0, -length / 2, 0]} castShadow>
        <capsuleGeometry args={[radius, Math.max(0.01, length - radius * 2), 4, 10]} />
        <meshStandardMaterial color={color} roughness={0.8} />
      </mesh>
      {children}
    </>
  );
}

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

export function Character({ agent, selected, onSelect }: Props) {
  const showSpeech = useUntil(agent.speech?.until);
  const showEmote = useUntil(agent.emote?.until);
  const addressee = useWorld((s) => (agent.speech?.to ? s.agents[agent.speech.to]?.name : undefined));
  const look = useMemo(() => appearanceFor(agent.id), [agent.id]);
  const root = useRef<Group>(null);
  const body = useRef<Group>(null);
  const lThigh = useRef<Group>(null);
  const rThigh = useRef<Group>(null);
  const lShin = useRef<Group>(null);
  const rShin = useRef<Group>(null);
  const lArm = useRef<Group>(null);
  const rArm = useRef<Group>(null);
  const ring = useRef<Mesh>(null);
  const state = useRef({ x: agent.x, z: agent.z, heading: 0, phase: 0, amount: 0, init: false });

  useFrame(({ clock }, dt) => {
    const s = state.current;
    const { x, z } = positionAt(agent, performance.now());
    if (!s.init) {
      s.x = x;
      s.z = z;
      s.init = true;
    }
    const dx = x - s.x;
    const dz = z - s.z;
    const moved = Math.hypot(dx, dz);
    s.x = x;
    s.z = z;
    const walking = agent.activity === "walking" && moved > 1e-4;
    if (walking) {
      const target = facing(dx, dz);
      let diff = target - s.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      s.heading += diff * Math.min(1, dt * 10);
      s.phase += moved * STRIDE * 2;
    }
    s.amount += ((walking ? 1 : 0) - s.amount) * Math.min(1, dt * 8);
    const pose = walkPose(s.phase, s.amount);
    const sitting = agent.activity === "sitting";
    if (sitting) {
      pose.leftThigh = pose.rightThigh = -1.4;
      pose.leftShin = pose.rightShin = 1.4;
      pose.leftArm = pose.rightArm = -0.3;
      pose.bob = -0.45;
    }
    const breathe = Math.sin(clock.elapsedTime * 1.6 + look.height * 10) * 0.008;

    root.current?.position.set(x, 0.16, z);
    if (root.current) root.current.rotation.y = s.heading;
    if (body.current) body.current.position.y = pose.bob + breathe;
    lThigh.current?.rotation.set(pose.leftThigh, 0, 0);
    rThigh.current?.rotation.set(pose.rightThigh, 0, 0);
    lShin.current?.rotation.set(pose.leftShin, 0, 0);
    rShin.current?.rotation.set(pose.rightShin, 0, 0);
    lArm.current?.rotation.set(pose.leftArm, 0, 0.08);
    rArm.current?.rotation.set(pose.rightArm, 0, -0.08);
    if (ring.current) ring.current.rotation.z = clock.elapsedTime;
  });

  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onSelect(agent.id);
  };

  const w = 0.2 * look.build;
  return (
    <group ref={root} onClick={click} onPointerOver={() => (document.body.style.cursor = "pointer")} onPointerOut={() => (document.body.style.cursor = "")}>
      {/* soft contact shadow + selection ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
        <circleGeometry args={[0.38, 24]} />
        <meshBasicMaterial color="#000" transparent opacity={0.25} depthWrite={false} />
      </mesh>
      {selected && (
        <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
          <ringGeometry args={[0.55, 0.68, 32, 1, 0, Math.PI * 1.7]} />
          <meshBasicMaterial color="#f4a259" transparent opacity={0.95} />
        </mesh>
      )}
      <group scale={look.height}>
        <group ref={body}>
          {/* legs: hip pivots at 0.92 m */}
          {([
            [lThigh, lShin, -0.09],
            [rThigh, rShin, 0.09],
          ] as const).map(([thigh, shin, x], i) => (
            <group key={i} ref={thigh} position={[x, 0.92, 0]}>
              <Limb length={0.46} radius={0.075} color={look.pants}>
                <group ref={shin} position={[0, -0.44, 0]}>
                  <Limb length={0.44} radius={0.065} color={look.pants}>
                    <mesh position={[0, -0.45, 0.05]} castShadow>
                      <boxGeometry args={[0.11, 0.08, 0.26]} />
                      <meshStandardMaterial color={look.shoes} roughness={0.6} />
                    </mesh>
                  </Limb>
                </group>
              </Limb>
            </group>
          ))}
          {/* hips + torso */}
          <mesh position={[0, 0.98, 0]} castShadow>
            <boxGeometry args={[w * 2 * 0.9, 0.16, 0.2]} />
            <meshStandardMaterial color={look.pants} roughness={0.8} />
          </mesh>
          <mesh position={[0, 1.24, 0]} castShadow>
            <capsuleGeometry args={[w * 0.95, 0.3, 6, 14]} />
            <meshStandardMaterial color={look.shirt} roughness={0.75} />
          </mesh>
          {/* arms: shoulder pivots */}
          {([
            [lArm, -1],
            [rArm, 1],
          ] as const).map(([arm, side], i) => (
            <group key={i} ref={arm} position={[side * (w + 0.06), 1.44, 0]}>
              <Limb length={0.3} radius={0.055} color={look.shirt}>
                <group position={[0, -0.29, 0]}>
                  <Limb length={0.27} radius={0.045} color={look.skin}>
                    <mesh position={[0, -0.29, 0]} castShadow>
                      <sphereGeometry args={[0.055, 10, 8]} />
                      <meshStandardMaterial color={look.skin} roughness={0.7} />
                    </mesh>
                  </Limb>
                </group>
              </Limb>
            </group>
          ))}
          {/* neck + head */}
          <mesh position={[0, 1.5, 0]} castShadow>
            <cylinderGeometry args={[0.05, 0.06, 0.1, 10]} />
            <meshStandardMaterial color={look.skin} />
          </mesh>
          <group position={[0, 1.65, 0]}>
            <mesh castShadow>
              <sphereGeometry args={[0.115, 20, 16]} />
              <meshStandardMaterial color={look.skin} roughness={0.65} />
            </mesh>
            {[-0.04, 0.04].map((ex) => (
              <mesh key={ex} position={[ex, 0.015, 0.105]}>
                <sphereGeometry args={[0.014, 8, 6]} />
                <meshStandardMaterial color="#1b1b1b" />
              </mesh>
            ))}
            <mesh position={[0, -0.035, 0.11]} rotation={[0, 0, Math.PI / 2]}>
              <capsuleGeometry args={[0.006, 0.03, 2, 4]} />
              <meshStandardMaterial color="#7a3e3e" />
            </mesh>
            <Hair style={look.hairStyle} color={look.hair} shirt={look.shirt} />
          </group>
        </group>
      </group>
      <Html position={[0, 2.15 * look.height, 0]} center zIndexRange={[10, 0]} pointerEvents="none">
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

function Hair({ style, color, shirt }: { style: string; color: string; shirt: string }) {
  switch (style) {
    case "bald":
      return null;
    case "cap":
      return (
        <group>
          <mesh position={[0, 0.05, 0]}>
            <sphereGeometry args={[0.122, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial color={shirt} roughness={0.7} />
          </mesh>
          <mesh position={[0, 0.06, 0.12]} rotation={[0.25, 0, 0]}>
            <boxGeometry args={[0.18, 0.015, 0.12]} />
            <meshStandardMaterial color={shirt} />
          </mesh>
        </group>
      );
    case "long":
      return (
        <group>
          <mesh position={[0, 0.03, -0.01]}>
            <sphereGeometry args={[0.125, 20, 14, 0, Math.PI * 2, 0, Math.PI / 1.9]} />
            <meshStandardMaterial color={color} roughness={0.9} />
          </mesh>
          <mesh position={[0, -0.09, -0.07]}>
            <boxGeometry args={[0.22, 0.22, 0.08]} />
            <meshStandardMaterial color={color} roughness={0.9} />
          </mesh>
        </group>
      );
    case "bun":
      return (
        <group>
          <mesh position={[0, 0.03, -0.01]}>
            <sphereGeometry args={[0.123, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial color={color} roughness={0.9} />
          </mesh>
          <mesh position={[0, 0.12, -0.08]}>
            <sphereGeometry args={[0.055, 12, 10]} />
            <meshStandardMaterial color={color} roughness={0.9} />
          </mesh>
        </group>
      );
    default:
      return (
        <mesh position={[0, 0.035, -0.01]}>
          <sphereGeometry args={[0.122, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2.2]} />
          <meshStandardMaterial color={color} roughness={0.9} />
        </mesh>
      );
  }
}
