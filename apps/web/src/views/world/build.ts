/** Tools for making things out of simple shapes, and `Builder`, which gathers a whole place into a
 * handful of meshes. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type Spot, dirAt, frameAt, height } from "./globe";
import { FINISH, type Finish, GLSL, MAT, U } from "./look";
import type { Motes } from "./motes";
import { C, type Rng, TAU, V, mix } from "./maths";

export type Colour = THREE.ColorRepresentation;
type Pt = THREE.Vector3 | [number, number, number];
type Batch = "solid" | "trim" | "leaf" | "cloth" | "tower" | "glow" | "water";
/** "solid" picks a finish that suits the shape and colour; the others say what a thing is made of.
 * A "pane" is glass by day and a lit room at night. */
export type Kind = Batch | Finish | "pane";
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

const hsl = { h: 0, s: 0, l: 0 };
/** What a plain shape is most likely made of: roofs are tiled, brown is wood, grey is stone. */
export function finishFor(g: THREE.BufferGeometry, color: Colour): Finish {
  const { h, s, l } = C(color).getHSL(hsl, THREE.SRGBColorSpace);
  const deg = h * 360;
  const roof = g.type === "ExtrudeGeometry" || (g.type === "ConeGeometry" && s < 0.66);
  if (s < 0.17 && l > 0.45 && l < 0.92) return "stone";
  if (l > 0.8) return "plaster";
  if (roof) return deg > 24 && deg < 48 ? "thatch" : "tile";
  if (deg > 205 && deg < 250 && l < 0.35) return "metal";
  if (deg > 36 && deg < 45 && s > 0.75) return "metal"; // gilding
  if (deg > 8 && deg < 42 && s < 0.62 && l < 0.66) return "wood";
  return "paint";
}

/** Adds a coloured shape to a list, with its own flat metres on every face for surface patterns. */
export function put(
  list: THREE.BufferGeometry[],
  g: THREE.BufferGeometry,
  color: Colour,
  m?: THREE.Matrix4 | null,
  top?: Colour,
  win?: 1 | 2,
  shift = 0,
  finish: number = FINISH[finishFor(g, color)],
): void {
  g = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal") g.deleteAttribute(name);
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!,
    p = g.attributes.position,
    nr = g.attributes.normal,
    n = p.count,
    c = new Float32Array(n * 3),
    w = new Float32Array(n * 2),
    at = new Float32Array(n * 2);
  const a = C(color),
    b = top ? C(top) : a.clone().lerp(C("#fff3dc"), 0.08),
    low = a.clone().multiplyScalar(0.7), // light reaches the foot of things less
    k = new THREE.Color();
  const [sx, sy, sz] = m ? [0, 1, 2].map((i) => V().setFromMatrixColumn(m, i).length()) : [1, 1, 1];
  const [e1, e2, nn] = [V(), V(), V()];
  for (let i = 0; i < n; i++) {
    if (i % 3 === 0) {
      const o = V().fromBufferAttribute(p, i);
      e1.fromBufferAttribute(p, i + 1).sub(o);
      e2.fromBufferAttribute(p, i + 2).sub(o);
      nn.crossVectors(e1, e2).normalize();
    }
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const t = (y - min.y) / (max.y - min.y || 1);
    k.copy(low)
      .lerp(a, Math.min(1, t * 2.6))
      .lerp(b, Math.max(0, t * 2 - 1));
    k.toArray(c, i * 3);
    const side = Math.abs(nn.x) > Math.abs(nn.z);
    if (Math.abs(nn.y) > 0.92) {
      at[i * 2] = x * sx;
      at[i * 2 + 1] = z * sz;
    } else {
      at[i * 2] = side ? z * sz : x * sx;
      at[i * 2 + 1] = (y * sy) / Math.sqrt(1 - nn.y * nn.y);
    }
    if (win && Math.abs(nr.getY(i)) < 0.5) {
      const across = win === 1 && Math.abs(nr.getX(i)) > Math.abs(nr.getZ(i));
      w[i * 2] = (win === 2 ? Math.atan2(z, x) * 5 : (across ? z : x) / 1.7 + 0.5) + shift + (across ? 60 : 0);
      w[i * 2 + 1] = y / 2.6;
    } else {
      w[i * 2] = -99;
      w[i * 2 + 1] = finish;
    }
  }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  g.setAttribute("win", new THREE.BufferAttribute(w, 2));
  g.setAttribute("at", new THREE.BufferAttribute(at, 2));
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
export const haloMat = new THREE.ShaderMaterial({
  uniforms: U,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  vertexShader: `attribute vec3 tint;attribute float size;varying vec3 c;varying float a;${GLSL}
  uniform float uPx;void main(){c=tint;a=lampsAt(position);vec4 m=viewMatrix*vec4(position,1.);float away=-m.z;a*=mix(1.,.55,smoothstep(300.,1500.,away));gl_Position=projectionMatrix*m;gl_PointSize=a<.02?0.:clamp(size*uPx/away,2.2,uPx*.2);}`,
  fragmentShader:
    "varying vec3 c;varying float a;void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(c,(pow(max(0.,1.-d),3.)*.5+pow(max(0.,1.-d),9.)*.35)*a);}",
});

/** Small parts have a layer of their own, so that the camera can leave them out. */
export const TRIM_LAYER = 1;
/** Marks a shape as too small to be worth a shadow, or drawing from far away. */
export function small<T extends THREE.BufferGeometry>(g: T): T {
  g.userData.small = true;
  return g;
}
const CASTS: ReadonlySet<Batch> = new Set<Batch>(["solid", "leaf", "cloth", "tower"]);
const BATCHES: readonly string[] = ["leaf", "cloth", "tower", "glow", "water"];
/** Warm light behind glass, as opposed to a lamp or a sign. */
const isPane = (g: THREE.BufferGeometry, color: Colour) => {
  const { h, l } = C(color).getHSL(hsl, THREE.SRGBColorSpace);
  return g.type === "BoxGeometry" && h > 0.06 && h < 0.15 && l > 0.62;
};

/** Darkening on the ground around the foot of a building, instead of costly screen effects. */
const contactMat = new THREE.MeshBasicMaterial({
  color: "#05060c",
  vertexColors: true,
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2,
});

/** Everything built in one place, set upright on the curved ground. */
export class Builder {
  readonly parts: Record<Batch, THREE.BufferGeometry[]> = {
    solid: [],
    trim: [],
    leaf: [],
    cloth: [],
    tower: [],
    glow: [],
    water: [],
  };
  private readonly dark: THREE.BufferGeometry[] = [];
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
      const small = g.userData.small as boolean | undefined;
      const batch = (kind === "pane" ? "glow" : BATCHES.includes(kind) ? kind : small ? "trim" : "solid") as Batch;
      const pane = kind === "pane" || (kind === "glow" && isPane(g, color));
      const finish =
        kind === "glow" || kind === "pane"
          ? Number(pane)
          : FINISH[
              kind === "solid" || kind === "water"
                ? finishFor(g, color)
                : kind === "tower" || kind === "trim"
                  ? "plaster"
                  : kind
            ];
      put(this.parts[batch], g, color, q, top, win, win ? Math.floor(this.rng.next() * 400) : 0, finish);
      if (batch === "glow" && !pane)
        this.halos.add(V().setFromMatrixPosition(q).addScaledVector(this.p.up, 0.3), color, 5);
    };
  }
  /** Soft darkness on level ground around a footprint of `w` by `d` metres (or a round one). */
  contact(m: THREE.Matrix4, w: number, d: number, strength = 0.5, spread = 1.5, round = false): void {
    const g = new THREE.BufferGeometry();
    const pos: number[] = [];
    const col: number[] = [];
    const n = round ? 16 : 4;
    const corner = (i: number, out: number): [number, number] => {
      const a = ((i + 0.5) / n) * TAU;
      return round
        ? [Math.cos(a) * (w / 2 + out), Math.sin(a) * (d / 2 + out)]
        : [Math.sign(Math.cos(a)) * (w / 2 + out), Math.sign(Math.sin(a)) * (d / 2 + out)];
    };
    const push = ([x, z]: [number, number], alpha: number) => {
      pos.push(x, 0.025, z);
      col.push(1, 1, 1, alpha);
    };
    for (let i = 0; i < n; i++) {
      const [a, b] = [corner(i, -0.3), corner(i + 1, -0.3)];
      const [c, e] = [corner(i, spread), corner(i + 1, spread)];
      for (const [v, k] of [
        [a, strength],
        [b, strength],
        [c, 0],
        [b, strength],
        [e, 0],
        [c, 0],
      ] as [[number, number], number][])
        push(v, k);
    }
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 4));
    this.dark.push(g.applyMatrix4(m));
  }
  /** The finished meshes, one per material. */
  group(): THREE.Group {
    const G = new THREE.Group();
    for (const [k, l] of Object.entries(this.parts) as [Batch, THREE.BufferGeometry[]][])
      if (l.length) {
        const o = mesh(mergeGeometries(l), k === "water" ? basin : k === "trim" ? MAT.solid : MAT[k], CASTS.has(k));
        if (k === "trim") o.layers.set(TRIM_LAYER);
        G.add(o);
      }
    if (this.dark.length) {
      const o = new THREE.Mesh(mergeGeometries(this.dark), contactMat);
      contactMat.side = THREE.DoubleSide;
      o.matrixAutoUpdate = false;
      o.renderOrder = 1;
      G.add(o);
    }
    return G;
  }
}

/** Still water in fountains and ponds. */
const basin = new THREE.ShaderMaterial({
  uniforms: U,
  vertexShader:
    "attribute vec3 color;varying vec3 c,p;void main(){c=color;p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}",
  fragmentShader: `varying vec3 c,p;${GLSL}
  void main(){vec3 up=normalize(p),v=normalize(p-cameraPosition);vec4 a=tri(p*.21+uT*.013,up),b=tri(p*.47-uT*.021,up);vec3 n=normalize(up+(a.xyz+b.zxy-1.)*.16);
  float fr=.05+.95*pow(1.-max(dot(-v,n),0.),4.);vec3 o=lit(c*(.5+.5*a.g),up,p)+planet(skyAt(reflect(v,n),up)*fr,p)+planet(uLight*pow(max(dot(n,normalize(uLit-v)),0.),260.)*.8,p);
  o+=c*uLamps*.06;gl_FragColor=vec4(air(o,p),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
});

const FALL_VERTEX = `varying vec2 u;varying vec3 p,n;uniform float uT;attribute float len;varying float vL;
void main(){u=uv;vL=len;vec3 q=position;q+=normal*(sin(uv.y*len*.7+uT*5.+uv.x*9.)*.10+sin(uv.x*23.+uT*2.)*.06);p=(modelMatrix*vec4(q,1.)).xyz;n=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;
/** One sheet of falling water: strands that stretch and speed up as they fall, torn at the edges. */
const sheet = (speed: number, open: number) =>
  new THREE.ShaderMaterial({
    uniforms: U,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    vertexShader: FALL_VERTEX,
    fragmentShader: `varying vec2 u;varying vec3 p,n;varying float vL;${GLSL}
    void main(){float down=(1.-u.y)*vL,v=pow(down+1.,.72);
    float a=texture2D(uDetail,vec2(v*.05-uT*${speed.toFixed(2)}*.11,u.x*.5)).a,b=texture2D(uDetail,vec2(v*.11-uT*${speed.toFixed(2)}*.19,u.x*1.1+.3)).a,c=texture2D(uDetail,vec2(u.x*1.3+${open.toFixed(2)},v*.045-uT*${speed.toFixed(2)}*.09)).r;
    float s=a*.45+b*.3+c*.4;float foot=smoothstep(7.,0.,u.y*vL),lip=smoothstep(2.5,0.,down);
    float edge=smoothstep(0.,.10+.14*b,u.x)*smoothstep(1.,.90-.14*a,u.x);
    vec3 col=mix(vec3(.10,.36,.42),vec3(.74,.84,.87),smoothstep(.42,.78,s+foot*.2));
    vec3 o=lit(col,normalize(n+normalize(p)*.8),p);o+=planet(uLight*pow(s,5.)*.16+uHorizon*.10,p);
    float al=(smoothstep(${open.toFixed(2)},.86,s)*.8+.10+foot*.2+lip*.12)*edge;gl_FragColor=vec4(air(o,p),clamp(al,0.,.96));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }`,
  });
const back = sheet(1.0, 0.3);
const front = sheet(1.45, 0.5);
const churn = new THREE.ShaderMaterial({
  uniforms: U,
  transparent: true,
  depthWrite: false,
  vertexShader:
    "varying vec2 u;varying vec3 p;void main(){u=uv*2.-1.;p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}",
  fragmentShader: `varying vec2 u;varying vec3 p;${GLSL}
  void main(){float r=length(u),q=atan(u.y,u.x);float s=texture2D(uDetail,vec2(r*.55-uT*.10,q*.48)).r*.6+texture2D(uDetail,u*.4+vec2(uT*.03,-uT*.05)).g*.5;
  float al=smoothstep(1.,.25,r)*smoothstep(.34,.72,s+(1.-r)*.42);gl_FragColor=vec4(air(lit(vec3(.93,.98,1.),normalize(p),p),p),al*.85);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
});
/** A waterfall in layers, with foam, spray and mist where it lands. */
export function fall(
  parent: THREE.Object3D,
  motes: Motes,
  m: THREE.Matrix4,
  top: number,
  bottom: number,
  w: number,
): void {
  const G = new THREE.Group();
  const layer = (material: THREE.Material, wide: number, out: number) => {
    const g = new THREE.CylinderGeometry(w * wide, w * 1.25 * wide, top - bottom, 18, 26, true, -1.1, 2.2);
    g.translate(0, (top + bottom) / 2, -w * 0.6 + out);
    // water leaves the edge with some speed and curves over
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - 1.1 * Math.exp(-(top - p.getY(i)) / 1.6));
    g.setAttribute("len", new THREE.BufferAttribute(new Float32Array(p.count).fill(top - bottom), 1));
    G.add(new THREE.Mesh(g, material));
  };
  layer(back, 0.94, -0.25);
  layer(front, 1.03, 0.2);
  const foam = new THREE.Mesh(new THREE.CircleGeometry(w * 1.9, 24).rotateX(-Math.PI / 2), churn);
  foam.position.set(0, bottom + 0.16, w * 0.55);
  G.add(foam);
  G.applyMatrix4(m);
  G.updateMatrixWorld(true);
  const foot = m.clone().multiply(T(0, bottom + 0.3, w * 0.5));
  motes.add("mist", foot, [w * 1.1, 0.6, w * 0.9], Math.round(8 + w * 1.6), w * 0.8 + 1.6);
  motes.add("splash", foot, [w * 0.85, 0.1, w * 0.45], Math.round(24 + w * 16), 0.24);
  hide(parent, G, V().setFromMatrixPosition(m), 0.2);
}
