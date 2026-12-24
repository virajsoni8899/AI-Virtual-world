/** Tools for making things out of simple shapes, and `Builder`, which gathers a whole place into a
 * handful of meshes. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type Spot, dirAt, frameAt, height } from "./globe";
import { GLSL, MAT, U } from "./look";
import { C, type Rng, TAU, V, mix } from "./maths";

type Colour = THREE.ColorRepresentation;
type Pt = THREE.Vector3 | [number, number, number];
export type Kind = "solid" | "leaf" | "cloth" | "tower" | "glow";
/** Adds one shape: what it is made of, its colour, where it stands, and optionally a second colour
 * for the top and windows (1 = straight walls, 2 = round walls). */
export type Make = (
  kind: Kind,
  g: THREE.BufferGeometry,
  color: Colour,
  x?: number | THREE.Matrix4,
  y?: number,
  z?: number,
  ry?: number,
  s?: number | [number, number, number],
  top?: Colour,
  win?: 1 | 2,
) => void;

/** Things that can be left out when they are behind the curve of the world. */
export const hides: [THREE.Object3D, THREE.Vector3, number][] = [];
export function hide<T extends THREE.Object3D>(parent: THREE.Object3D, o: T, dir: THREE.Vector3, reach: number): T {
  hides.push([o, dir.clone().normalize(), reach]);
  parent.add(o);
  return o;
}
export function mesh(g: THREE.BufferGeometry, m: THREE.Material, cast = false): THREE.Mesh {
  const o = new THREE.Mesh(g, m);
  o.castShadow = cast;
  o.receiveShadow = m !== MAT.glow;
  o.matrixAutoUpdate = false;
  return o;
}

export function put(
  list: THREE.BufferGeometry[],
  g: THREE.BufferGeometry,
  color: Colour,
  m?: THREE.Matrix4 | null,
  top?: Colour,
  win?: 1 | 2,
  shift = 0,
): void {
  g = g.index ? g.toNonIndexed() : g;
  g.deleteAttribute("uv");
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!,
    p = g.attributes.position,
    nr = g.attributes.normal,
    n = p.count,
    c = new Float32Array(n * 3),
    w = new Float32Array(n * 2).fill(-99);
  const a = C(color),
    b = top ? C(top) : a.clone().lerp(C("#fff3dc"), 0.14),
    low = a.clone().lerp(C("#4a4a80"), 0.25),
    k = new THREE.Color(),
    o = shift;
  for (let i = 0; i < n; i++) {
    const t = (p.getY(i) - min.y) / (max.y - min.y || 1);
    k.copy(low)
      .lerp(a, Math.min(1, t * 2.2))
      .lerp(b, Math.max(0, t * 2 - 1));
    k.toArray(c, i * 3);
    if (win && Math.abs(nr.getY(i)) < 0.5) {
      const side = win === 1 && Math.abs(nr.getX(i)) > Math.abs(nr.getZ(i));
      w[i * 2] =
        (win === 2 ? Math.atan2(p.getZ(i), p.getX(i)) * 5 : (side ? p.getZ(i) : p.getX(i)) / 1.7) + o + (side ? 60 : 0);
      w[i * 2 + 1] = p.getY(i) / 2.3;
    }
  }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  g.setAttribute("win", new THREE.BufferAttribute(w, 2));
  if (m) g.applyMatrix4(m);
  list.push(g);
}
export const T = (x: number, y: number, z: number, ry = 0, s: number | [number, number, number] = 1, rx = 0, rz = 0) =>
  new THREE.Matrix4().compose(
    V(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")),
    typeof s === "number" ? V(s, s, s) : V(...s),
  );
export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
export const cyl = (a: number, b: number, h: number, n = 14) =>
  new THREE.CylinderGeometry(a, b, h, n).translate(0, h / 2, 0);
export const ball = (r: number, n = 10) => new THREE.SphereGeometry(r, n, Math.ceil(n * 0.7));
export const blob = (r: number) => new THREE.IcosahedronGeometry(r, 2);
export const dome = (r: number) => new THREE.SphereGeometry(r, 20, 9, 0, TAU, 0, Math.PI / 2);
export const ring = (r: number, w: number, n = 48) => new THREE.TorusGeometry(r, w, 8, n);
export const lathe = (pts: [number, number][], n = 24) =>
  new THREE.LatheGeometry(
    pts.map(([r, y]) => new THREE.Vector2(r, y)),
    n,
  );
export function gable(w: number, h: number, d: number) {
  const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]);
  return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2);
}
export function taper(points: Pt[], r0: number, r1: number | ((t: number) => number), seg = 24, sides = 8) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => (p instanceof THREE.Vector3 ? p : V(...p)))),
    g = new THREE.TubeGeometry(curve, seg, 1, sides, false),
    p = g.attributes.position,
    c = V(0, 0, 0),
    v = V(0, 0, 0);
  for (let i = 0; i <= seg; i++) {
    curve.getPointAt(i / seg, c);
    const k = typeof r1 === "function" ? r1(i / seg) : mix(r0, r1, i / seg);
    for (let j = 0; j <= sides; j++) {
      const n = i * (sides + 1) + j;
      v.fromBufferAttribute(p, n).sub(c).multiplyScalar(k).add(c);
      p.setXYZ(n, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}
export function sail(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, sag = 1.5) {
  const g = new THREE.PlaneGeometry(1, 1, 6, 6),
    p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5,
      t = p.getY(i) + 0.5,
      v = a.clone().lerp(b, u).lerp(c.clone().lerp(d, u), t);
    p.setXYZ(i, v.x, v.y - Math.sin(u * Math.PI) * Math.sin(t * Math.PI) * sag, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Soft light around lamps and signs, drawn as one set of points. */
export class Halos {
  private p: number[] = [];
  private c: number[] = [];
  private s: number[] = [];
  add(at: THREE.Vector3, color: Colour, size: number): void {
    this.p.push(at.x, at.y, at.z);
    this.c.push(...C(color).toArray());
    this.s.push(size);
  }
  points(): THREE.Points {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("tint", new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute("size", new THREE.Float32BufferAttribute(this.s, 1));
    const o = new THREE.Points(g, haloMat);
    o.frustumCulled = false;
    return o;
  }
}
const haloMat = new THREE.ShaderMaterial({
  uniforms: U,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  vertexShader:
    "attribute vec3 tint;attribute float size;varying vec3 c;varying float a;uniform vec3 uSun;void main(){c=tint;a=1.-smoothstep(-.16,.2,dot(normalize(position),uSun));vec4 m=viewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_PointSize=a<.02?0.:clamp(size*900./-m.z,2.2,240.);}",
  fragmentShader:
    "varying vec3 c;varying float a;void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(c,pow(max(0.,1.-d),2.4)*a*.62);}",
});

/** Everything built in one place, set upright on the curved ground. */
export class Builder {
  readonly parts: Record<Kind, THREE.BufferGeometry[]> = { solid: [], leaf: [], cloth: [], tower: [], glow: [] };
  constructor(
    readonly p: Spot,
    readonly rng: Rng,
    readonly halos: Halos,
  ) {}

  /** Standing frame `dy` above the ground, or above the sea. */
  frame(x: number, z: number, dy = 0, ry = 0, s = 1, sea = false): THREE.Matrix4 {
    const h = sea ? 0 : height(dirAt(this.p, x, z));
    return frameAt(this.p, x, z, h + dy).multiply(T(0, 0, 0, ry, s));
  }
  on(m: THREE.Matrix4): Make {
    return (kind, g, color, x = 0, y = 0, z = 0, ry = 0, s = 1, top, win) => {
      const q = m.clone().multiply(x instanceof THREE.Matrix4 ? x : T(x, y, z, ry, s));
      put(this.parts[kind], g, color, q, top, win, win ? Math.floor(this.rng.next() * 400) : 0);
      if (kind === "glow") this.halos.add(V().setFromMatrixPosition(q).addScaledVector(this.p.up, 0.3), color, 5);
    };
  }
  /** The finished meshes, one per material. */
  group(): THREE.Group {
    const G = new THREE.Group();
    for (const [k, l] of Object.entries(this.parts) as [Kind, THREE.BufferGeometry[]][])
      if (l.length) G.add(mesh(mergeGeometries(l), MAT[k], k !== "glow"));
    return G;
  }
}

const falls = new THREE.ShaderMaterial({
  uniforms: U,
  transparent: true,
  side: THREE.DoubleSide,
  depthWrite: false,
  vertexShader:
    "varying vec2 u;varying vec3 p;void main(){u=uv;p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}",
  fragmentShader: `varying vec2 u;varying vec3 p;${GLSL}
  void main(){float s=n3(vec3(u.x*14.,u.y*6.+uT*1.7,1.))*.6+n3(vec3(u.x*30.,u.y*12.+uT*2.6,5.))*.4;float e=smoothstep(0.,.14,u.x)*smoothstep(1.,.86,u.x);vec3 c=mix(vec3(.42,.78,.90),vec3(1.),smoothstep(.42,.62,s)+smoothstep(.2,0.,u.y));gl_FragColor=vec4(air(shade(c,p),p),(.5+.45*step(.42,s))*e*smoothstep(0.,.12,u.y+.03));
  #include <colorspace_fragment>
}`,
});
/** A curtain of falling water. */
export function fall(parent: THREE.Object3D, m: THREE.Matrix4, top: number, bottom: number, w: number): void {
  const g = new THREE.CylinderGeometry(w, w * 1.25, top - bottom, 16, 10, true, -1.1, 2.2).translate(
    0,
    (top + bottom) / 2,
    -w * 0.6,
  );
  const o = new THREE.Mesh(g, falls);
  o.applyMatrix4(m);
  hide(parent, o, V(0, 0, 0).setFromMatrixPosition(m), 0.2);
}
