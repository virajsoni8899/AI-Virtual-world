/** One person as a single mesh: a body lofted from cross-sections, with hair, clothes and shoes.
 * Skin, cloth, seams and the face are painted by the shader, so a crowd is one draw call. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { HAIR_STYLES } from "./appearance";
import { TAU, mix, ss } from "./maths";
import { BONES, type Bone } from "./rig";

/** What a part of the mesh is; `win.x` carries it to the shader. */
export const PART = {
  skin: 0,
  head: 1,
  hair: 2,
  torso: 3,
  arm: 4,
  hips: 5,
  leg: 6,
  shoe: 7,
  skirt: 8,
  cap: 9,
} as const;
type P3 = [number, number, number];
/** Bone, second bone, and how much of the second. */
type Hold = [Bone, Bone, number];

interface Shape {
  /** Position for a turn `a` (0 = front, growing towards +x) and a step `v` from 0 to 1. */
  at: (a: number, v: number) => P3;
  sides: number;
  rows: number;
  part: number;
  hold: (p: P3) => Hold;
  /** What the shader gets: for limbs the way along them, for the rest the place on the body. */
  mark?: (p: P3, a: number, v: number) => [number, number];
  /** Third number for the shader; the depth of the point unless given. */
  extra?: (p: P3) => number;
}

/** 1 for people close by; less for those far away. */
let detail = 1;

function loft(shape: Shape): THREE.BufferGeometry {
  const { at, part, hold, mark, extra } = shape;
  const sides = Math.max(5, Math.round(shape.sides * detail));
  const rows = Math.max(3, Math.round(shape.rows * detail));
  const [pos, win, uv, skin, index]: number[][] = [[], [], [], [], []];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * TAU;
      const p = at(a, j / rows);
      const [b0, b1, w] = hold(p);
      pos.push(...p);
      win.push(part, extra ? extra(p) : p[2]);
      uv.push(...(mark ? mark(p, a, j / rows) : ([p[0], p[1]] as const)));
      skin.push(BONES.indexOf(b0), BONES.indexOf(b1), w);
      if (i < sides && j < rows) {
        const k = j * (sides + 1) + i;
        index.push(k, k + sides + 1, k + 1, k + 1, k + sides + 1, k + sides + 2);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("win", new THREE.Float32BufferAttribute(win, 2));
  g.setAttribute("at", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("skin", new THREE.Float32BufferAttribute(skin, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // the seam at the back is one line, not two
  const n = g.attributes.normal;
  for (let j = 0; j <= rows; j++) {
    const [k, l] = [j * (sides + 1), j * (sides + 1) + sides];
    const v = new THREE.Vector3()
      .fromBufferAttribute(n, k)
      .add(new THREE.Vector3().fromBufferAttribute(n, l))
      .normalize();
    n.setXYZ(k, v.x, v.y, v.z);
    n.setXYZ(l, v.x, v.y, v.z);
  }
  return g;
}

/** Rings from top to bottom: height, half width, half depth, middle x, middle z. */
type Ring = [y: number, rx: number, rz: number, x?: number, z?: number];
function along(rings: Ring[], v: number): Required<Ring> {
  const f = v * (rings.length - 1);
  const i = Math.min(rings.length - 2, Math.floor(f));
  const [a, b] = [rings[i], rings[i + 1]];
  return [0, 1, 2, 3, 4].map((k) => mix(a[k] ?? 0, b[k] ?? 0, f - i)) as unknown as Required<Ring>;
}
const tube =
  (rings: Ring[], square = 0) =>
  (a: number, v: number): P3 => {
    const [y, rx, rz, x, z] = along(rings, v);
    const [s, c] = [Math.sin(a), Math.cos(a)];
    // a slightly squared circle: chests and hips are not round
    const k = 1 + square * Math.pow(Math.abs(s * c) * 2, 2);
    return [x + rx * s * k, y, z + rz * c * k];
  };

const HEAD_RINGS: Ring[] = [
  [1.757, 0.002, 0.002, 0, -0.012],
  [1.754, 0.024, 0.03, 0, -0.012],
  [1.742, 0.046, 0.058, 0, -0.011],
  [1.722, 0.062, 0.078, 0, -0.01],
  [1.695, 0.073, 0.092, 0, -0.008],
  [1.665, 0.0775, 0.098, 0, -0.005],
  [1.635, 0.077, 0.097, 0, -0.003],
  [1.605, 0.074, 0.093, 0, 0.001],
  [1.578, 0.069, 0.085, 0, 0.006],
  [1.552, 0.06, 0.074, 0, 0.013],
  [1.53, 0.046, 0.058, 0, 0.022],
  [1.516, 0.028, 0.036, 0, 0.032],
  [1.512, 0.002, 0.002, 0, 0.03],
];
/** The head's outline at a height; below the jaw it carries on as wide as the ears. */
function skull(y: number): Required<Ring> {
  const at = Math.max(y, 1.6);
  const i = Math.max(0, HEAD_RINGS.findIndex((r) => r[0] <= at) - 1);
  const [a, b] = [HEAD_RINGS[i], HEAD_RINGS[i + 1]];
  const t = (a[0] - at) / (a[0] - b[0]);
  return [y, mix(a[1], b[1], t), mix(a[2], b[2], t), 0, mix(a[4]!, b[4]!, t)];
}

const mirrored = (make: (s: 1 | -1) => THREE.BufferGeometry[]) => [...make(-1), ...make(1)];
const side = (s: number, b: "arm" | "fore" | "thigh" | "shin") => `${b}${s < 0 ? "L" : "R"}` as Bone;

function bodyParts(): THREE.BufferGeometry[] {
  const face = tube(HEAD_RINGS);
  const parts = [
    loft({
      sides: 20,
      rows: 20,
      part: PART.head,
      hold: () => ["head", "head", 0],
      at: (a, v) => {
        const p = face(a, v);
        const front = Math.max(0, Math.cos(a));
        const [x, y] = p;
        // brow, eye sockets, nose, lips and chin, all small
        const eye = Math.exp(-((Math.abs(x) - 0.031) ** 2) / 0.00022 - (y - 1.628) ** 2 / 0.00012);
        const nose = Math.exp(-(x ** 2) / 0.00009) * ss(1.645, 1.594, y) * ss(1.574, 1.589, y);
        const mouth = Math.exp(-(x ** 2) / 0.0005 - (y - 1.558) ** 2 / 0.00006);
        const chin = Math.exp(-(x ** 2) / 0.0004 - (y - 1.527) ** 2 / 0.0001);
        p[2] += front * (nose * 0.02 - eye * 0.007 + mouth * 0.004 + chin * 0.005);
        return p;
      },
    }),
    // neck
    loft({
      sides: 12,
      rows: 3,
      part: PART.skin,
      hold: ([, y]) => ["chest", "head", ss(1.46, 1.54, y)],
      at: tube([
        [1.575, 0.05, 0.052, 0, -0.012],
        [1.52, 0.05, 0.052, 0, -0.012],
        [1.48, 0.053, 0.055, 0, -0.012],
        [1.43, 0.075, 0.06, 0, -0.012],
      ]),
    }),
    // chest and shoulders, down to the hem of the shirt
    loft({
      sides: 16,
      rows: 12,
      part: PART.torso,
      hold: ([, y]) => ["chest", "hips", ss(1.1, 0.98, y)],
      at: tube(
        [
          [1.492, 0.058, 0.058, 0, -0.012],
          [1.478, 0.085, 0.068, 0, -0.01],
          [1.455, 0.128, 0.078, 0, -0.006],
          [1.415, 0.16, 0.094, 0, 0],
          [1.34, 0.166, 0.112, 0, 0.004],
          [1.27, 0.162, 0.114, 0, 0.006],
          [1.18, 0.153, 0.106, 0, 0.004],
          [1.1, 0.148, 0.103, 0, 0.002],
          [1.02, 0.16, 0.112, 0, 0],
          [0.945, 0.174, 0.124, 0, 0],
          [0.94, 0.165, 0.115, 0, 0],
        ],
        0.05,
      ),
    }),
    loft({
      sides: 18,
      rows: 5,
      part: PART.hips,
      hold: () => ["hips", "hips", 0],
      at: tube(
        [
          [1.02, 0.15, 0.104],
          [0.94, 0.166, 0.116],
          [0.89, 0.166, 0.117],
          [0.85, 0.14, 0.1],
          [0.82, 0.05, 0.05],
        ],
        0.05,
      ),
    }),
    // skirt, following the legs
    loft({
      sides: 22,
      rows: 8,
      part: PART.skirt,
      hold: ([x, y]) => ["hips", side(x, "thigh"), ss(0.95, 0.72, y) * 0.62 * ss(0, 0.05, Math.abs(x))],
      at: (a, v) => {
        const y = mix(1.04, 0.55, v);
        const wide = mix(0.158, 0.235, Math.pow(v, 0.8)) * (1 + 0.05 * v * Math.cos(a * 9));
        return [Math.sin(a) * wide, y, Math.cos(a) * wide * 0.8];
      },
      mark: (_, a, v) => [a, v],
    }),
    // peaked cap of the uniform
    loft({
      sides: 20,
      rows: 7,
      part: PART.cap,
      hold: () => ["head", "head", 0],
      at: (a, v) => {
        const out = [0.01, 0.105, 0.112, 0.088, 0.088, 0.088, 0.09, 0.09][Math.round(v * 7)];
        const y = [1.795, 1.79, 1.765, 1.735, 1.72, 1.7, 1.695, 1.69][Math.round(v * 7)];
        const peak = v > 0.8 ? Math.max(0, Math.cos(a)) ** 2 * (v - 0.8) * 5 : 0;
        return [
          Math.sin(a) * out,
          y + Math.cos(a) * 0.012 * (v < 0.4 ? 1 : 0) - peak * 0.02,
          Math.cos(a) * (out * 1.18 + peak * 0.075) - 0.005,
        ];
      },
    }),
  ];
  parts.push(
    ...mirrored((s) => [
      loft({
        sides: 9,
        rows: 12,
        part: PART.arm,
        hold: (p) =>
          p[1] > 1.36
            ? ["chest", side(s, "arm"), ss(1.475, 1.4, p[1]) * ss(0.1, 0.17, Math.abs(p[0]))]
            : [side(s, "arm"), side(s, "fore"), ss(1.19, 1.11, p[1])],
        mark: (p) => [p[0] - s * 0.22, (1.45 - p[1]) / 0.55],
        at: tube([
          [1.458, 0.01, 0.01, s * 0.146],
          [1.448, 0.034, 0.042, s * 0.156],
          [1.415, 0.05, 0.055, s * 0.176],
          [1.35, 0.049, 0.055, s * 0.194],
          [1.26, 0.043, 0.048, s * 0.212],
          [1.16, 0.038, 0.041, s * 0.222],
          [1.08, 0.038, 0.041, s * 0.228, 0.003],
          [0.98, 0.031, 0.034, s * 0.234, 0.008],
          [0.9, 0.024, 0.029, s * 0.238, 0.012],
        ]),
      }),
      // hand: palm and closed fingers, then the thumb
      loft({
        sides: 10,
        rows: 6,
        part: PART.skin,
        hold: () => [side(s, "fore"), side(s, "fore"), 0],
        at: tube([
          [0.915, 0.022, 0.027, s * 0.238, 0.012],
          [0.87, 0.018, 0.038, s * 0.238, 0.014],
          [0.83, 0.017, 0.042, s * 0.236, 0.018],
          [0.78, 0.014, 0.036, s * 0.23, 0.024],
          [0.742, 0.01, 0.026, s * 0.224, 0.028],
          [0.732, 0.001, 0.002, s * 0.222, 0.028],
        ]),
      }),
      loft({
        sides: 6,
        rows: 3,
        part: PART.skin,
        hold: () => [side(s, "fore"), side(s, "fore"), 0],
        at: tube([
          [0.882, 0.011, 0.012, s * 0.232, 0.038],
          [0.845, 0.011, 0.012, s * 0.227, 0.06],
          [0.812, 0.009, 0.01, s * 0.222, 0.067],
          [0.804, 0.001, 0.001, s * 0.221, 0.067],
        ]),
      }),
      loft({
        sides: 10,
        rows: 12,
        part: PART.leg,
        hold: (p) =>
          p[1] > 0.7
            ? ["hips", side(s, "thigh"), ss(0.95, 0.84, p[1])]
            : [side(s, "thigh"), side(s, "shin"), ss(0.55, 0.45, p[1])],
        mark: (p) => [p[0] - s * 0.09, (0.93 - p[1]) / 0.85],
        at: tube([
          [0.93, 0.076, 0.1, s * 0.085],
          [0.85, 0.08, 0.098, s * 0.086],
          [0.74, 0.077, 0.088, s * 0.088],
          [0.62, 0.066, 0.075, s * 0.09],
          [0.5, 0.058, 0.064, s * 0.09],
          [0.38, 0.056, 0.063, s * 0.09, -0.008],
          [0.24, 0.05, 0.056, s * 0.09, -0.008],
          [0.1, 0.05, 0.057, s * 0.09, 0],
          [0.075, 0.046, 0.052, s * 0.09, 0],
        ]),
      }),
      // shoe: a flat sole, a low heel and a rounded toe
      loft({
        sides: 14,
        rows: 8,
        part: PART.shoe,
        hold: () => [side(s, "shin"), side(s, "shin"), 0],
        at: (a, v) => {
          const z = mix(-0.07, 0.185, v);
          const wide =
            0.046 *
            Math.pow(Math.max(0, Math.sin(Math.min(1, v * 1.02) * Math.PI * 0.94 + 0.1)), 0.42) *
            (0.92 + 0.14 * v);
          const high = mix(0.105, 0.05, ss(0.28, 0.75, v)) * (v > 0.95 ? 0.45 : 1) * (v < 0.02 ? 0.7 : 1);
          return [s * (0.09 + 0.008 * v) + Math.sin(a) * wide, Math.max(0, high * (0.5 + 0.55 * Math.cos(a))), z];
        },
      }),
      // ear
      loft({
        sides: 8,
        rows: 4,
        part: PART.skin,
        hold: () => ["head", "head", 0],
        at: (a, v) => {
          const r = Math.sin(v * Math.PI);
          return [
            s * (0.076 + 0.007 * Math.sin(a) * r),
            1.618 + 0.029 * Math.cos(v * Math.PI),
            -0.008 + 0.016 * r * Math.cos(a),
          ];
        },
      }),
    ]),
  );
  return parts;
}

/** Hair wraps the skull from the crown down to a hairline that depends on the direction. */
function hairCap(
  style: number,
  edge: (front: number) => number,
  thick: number,
  fall = 0,
  tufts = 0,
): THREE.BufferGeometry {
  return loft({
    sides: 18,
    rows: 9,
    part: PART.hair,
    hold: ([, y]) => ["head", "chest", ss(1.5, 1.36, y) * 0.7],
    extra: () => style,
    mark: (_, a, v) => [a, v],
    at: (a, v) => {
      const f = Math.cos(a);
      const end = edge(f);
      const last = v > 0.93;
      const y = mix(1.756, end, Math.pow(Math.min(1, v / 0.92), 0.85));
      const [, rx, rz, , z] = skull(Math.min(1.7555, y));
      const lift = last
        ? -0.004
        : thick * (0.65 + 0.35 * Math.sin(Math.min(1, v) * 2.6)) +
          tufts * Math.max(0, Math.sin(a * 7 + v * 9)) * (1 - v * 0.6);
      const down = Math.max(0, 1.6 - y);
      return [
        Math.sin(a) * (rx + lift + down * fall),
        y + (last ? 0.004 : lift * 0.9 * (1 - v)),
        z + f * (rz + lift) - down * fall * 0.6,
      ];
    },
  });
}

function hairParts(): THREE.BufferGeometry[] {
  const style = (name: (typeof HAIR_STYLES)[number]) => HAIR_STYLES.indexOf(name);
  /** Hairline: forehead, over the ears, and the nape. */
  const line = (brow: number, ear: number, nape: number) => (f: number) =>
    f > 0 ? mix(ear, brow, ss(0.1, 0.62, f)) : mix(ear, nape, ss(0, -0.5, f));
  const lump = (n: number, x: number, y: number, z: number, r: P3) =>
    loft({
      sides: 10,
      rows: 7,
      part: PART.hair,
      hold: () => ["head", "head", 0],
      extra: () => n,
      mark: (_, a, v) => [a, v],
      at: (a, v) => {
        const k = Math.sin(v * Math.PI);
        return [x + r[0] * k * Math.sin(a), y + r[1] * Math.cos(v * Math.PI), z + r[2] * k * Math.cos(a)];
      },
    });
  return [
    hairCap(style("short"), line(1.69, 1.632, 1.56), 0.012, 0, 0.003),
    hairCap(style("long"), line(1.688, 1.41, 1.34), 0.014, 0.1),
    hairCap(style("bun"), line(1.7, 1.636, 1.57), 0.009),
    lump(style("bun"), 0, 1.722, -0.098, [0.042, 0.038, 0.038]),
    hairCap(style("twin"), line(1.686, 1.63, 1.565), 0.011),
    lump(style("twin"), 0, 1.6, -0.128, [0.03, 0.115, 0.028]), // one tail down the back
    lump(style("twin"), 0, 1.685, -0.104, [0.018, 0.02, 0.02]),
    hairCap(style("spiky"), line(1.7, 1.64, 1.57), 0.016, 0, 0.016),
  ];
}

export function personGeometry(fine: boolean): THREE.BufferGeometry {
  detail = fine ? 1 : 0.5;
  return mergeGeometries([...bodyParts(), ...hairParts()]);
}

export const BONE_TEXELS = BONES.length * 3;
/** Reads the bones and looks of one person; shared by the picture and the shadow. */
const HEADER = `attribute vec3 skin;uniform highp sampler2D uBones,uLooks;mat4 held;
vec4 look(int k){return texelFetch(uLooks,ivec2(k,gl_InstanceID),0);}
vec4 row(int b,int r){return texelFetch(uBones,ivec2(b*3+r,gl_InstanceID),0);}
void hold(){int a=int(skin.x+.5),b=int(skin.y+.5);vec4 x=mix(row(a,0),row(b,0),skin.z),y=mix(row(a,1),row(b,1),skin.z),z=mix(row(a,2),row(b,2),skin.z);held=transpose(mat4(x,y,z,vec4(0.,0.,0.,1.)));}
/** Hair of another style, or clothes this person does not wear, fold away to nothing. */
bool worn(){int p=int(win.x+.5);bool hat=look(2).w>2.5,yes=true;
if(p==${PART.hair})yes=abs(win.y-look(0).w)<.5&&(!hat||position.y<1.70);else if(p==${PART.skirt})yes=abs(look(3).w-2.)<.5;else if(p==${PART.cap})yes=hat;return yes;}`;
const PLACE = "transformed=worn()?(held*vec4(transformed,1.)).xyz:vec3(0.);";
export const VERTEX = {
  head: `${HEADER}flat out int vWho;`,
  normal: "hold();objectNormal=mat3(held)*objectNormal;",
  begin: `vWho=gl_InstanceID;${PLACE}`,
};
/** For the shadow, which has no normals to turn. */
export const SHADOW = { head: `attribute vec2 win;${HEADER}`, begin: `hold();${PLACE}` };

export const PAINT = {
  head: `flat in int vWho;uniform highp sampler2D uLooks;
vec4 look(int k){return texelFetch(uLooks,ivec2(k,vWho),0);}
float oval(vec2 p,vec2 c,vec2 r){vec2 q=(p-c)/r;return smoothstep(1.12,.88,dot(q,q));}`,
  colour: `
int part=int(vWin.x+.5);vec4 kSkin=look(0),kHair=look(1),kTop=look(2),kLow=look(3),kShoe=look(4),kEye=look(5);
vec3 skinC=kSkin.rgb;float weave=(texture2D(uDetail,vAt*7.).b-.5)*smoothstep(30.,8.,far),fold=texture2D(uDetail,vec2(vAt.x*1.7,vAt.y*.9)+float(vWho)*.13).r-.5;skinC*=vec3(1.10,1.03,1.);vec3 c=skinC;rough=.55;
bool shirt=false,trouser=false;
if(part==${PART.head}){vec2 p=vAt;float ax=abs(p.x),front=smoothstep(.02,.05,vWin.y);
 c*=1.-.10*smoothstep(1.56,1.52,p.y);c=mix(c,c*vec3(1.12,.80,.76),(oval(p,vec2(.040*sign(p.x),1.592),vec2(.024,.018))*.45+oval(p,vec2(0.,1.588),vec2(.014,.011))*.3)*front);
 float blink=step(.975,fract(uT*.21+float(vWho)*.37));float open=mix(1.,.12,blink);
 vec2 e=vec2(ax,p.y);c=mix(c,c*.62,oval(e,vec2(.031,1.6305),vec2(.0205,.0125))*.55*front);
 float white=oval(e,vec2(.031,1.6285),vec2(.0158,.0078*open))*front;c=mix(c,vec3(.80,.79,.77),white);
 float iris=oval(e,vec2(.0305,1.6288),vec2(.0074,.0078*open))*white;c=mix(c,kEye.rgb,iris);c=mix(c,vec3(.01),oval(e,vec2(.0305,1.6288),vec2(.0034,.0036*open))*white);
 c=mix(c,vec3(1.),oval(p,vec2(.0325*sign(p.x)+.0,1.6318),vec2(.0015,.0016))*white*(1.-blink));
 float lid=oval(e,vec2(.031,1.6345-.006*blink),vec2(.0178,.0026))*front;c=mix(c,vec3(.03,.02,.02),lid*.85);
 float brow=oval(e+vec2(0.,(ax-.036)*(ax-.036)*14.-(ax-.031)*.05),vec2(.0325,1.6545),vec2(.0190,.0034))*front;c=mix(c,kHair.rgb*.65,brow*.85);
 vec2 m=p-vec2(0.,p.x*p.x*9.);float lips=oval(m,vec2(0.,1.5575),vec2(.0225,.0064))*front;c=mix(c,c*vec3(.98,.58,.56),lips*.8);c*=1.-.45*oval(m,vec2(0.,1.5580),vec2(.0225,.0012))*front;
 c*=1.-.35*oval(e,vec2(.0065,1.581),vec2(.0034,.0022))*front;}
else if(part==${PART.hair}){float s=texture2D(uDetail,vec2(vAt.x*1.9,vAt.y*.22)).a,t=texture2D(uDetail,vec2(vAt.x*.7,vAt.y*.1)).a;c=kHair.rgb*(.55+.62*s+.28*t);rough=.46;bump=s*.004;}
else if(part==${PART.torso}){shirt=true;c=kTop.rgb;float x=vAt.x,y=vAt.y,z=vWin.y;
 float neck=1.470-.028*smoothstep(.06,.0,abs(x))*step(0.,z);if(y>neck)c=kTop.w<2.5?skinC:c;else if(y>neck-.012)c*=.82;
 if(z>0.){if(kTop.w>1.5&&kTop.w<2.5){float gap=.030+.055*smoothstep(1.30,1.48,y);if(abs(x)<gap){c=kEye.w>.5?vec3(.82,.81,.78):vec3(.09,.10,.13);if(y>1.462)c=skinC;}else if(abs(x)<gap+.016+.02*smoothstep(1.3,1.45,y))c*=.80;}
  else if(kTop.w>2.5){if(abs(x)<.004)c*=.6;if(abs(x)<.011&&abs(fract(y*12.)-.5)<.07)c=vec3(.75,.68,.42);if(length(vec2(x-.075,(y-1.345)*.8))<.017)c=vec3(.85,.62,.20);if(abs(x)<.021&&y<1.465&&y>1.18)c=vec3(.03,.035,.06);}
  else if(kTop.w>.5&&abs(x)<.0035&&y>1.33)c*=.7;}
 if(kTop.w>2.5&&y<1.045&&y>1.0)c=vec3(.03);c*=1.-.22*smoothstep(1.02,.94,y);}
else if(part==${PART.arm}){float t=vAt.y,cut=kTop.w<.5?.40:.97;if(t<cut){shirt=true;c=kTop.rgb;if(t>cut-.02)c*=.80;}}
else if(part==${PART.hips}){trouser=true;c=kLow.rgb;}
else if(part==${PART.leg}){float t=vAt.y,cut=kLow.w<.5?2.:kLow.w<1.5?.50:.02;if(t<cut){trouser=true;c=kLow.rgb;c*=1.-.25*smoothstep(.0035,.001,abs(vAt.x))*step(0.,vWin.y)*.6;if(t>.975)c*=.8;}}
else if(part==${PART.skirt}){trouser=true;c=kLow.rgb*(.84+.18*cos(vAt.x*9.));if(vAt.y>.965)c*=.8;}
else if(part==${PART.shoe}){c=kShoe.rgb;rough=.45;if(vAt.y<.017)c=mix(vec3(.78),c*.5,step(.4,c.r+c.g));}
else if(part==${PART.cap}){c=vAt.y<1.735&&vAt.y>1.70?vec3(.02,.022,.035):kTop.rgb;if(vAt.y<1.698)c=vec3(.02);if(vWin.y>.08&&length(vec2(vAt.x,vAt.y-1.748))<.014)c=vec3(.85,.62,.20);}
if(shirt||trouser){rough=.93;c*=1.+weave*.22+fold*.24;bump=fold*.010+weave*.002;}
// after dark the street lamps pick people out
diffuseColor.rgb=mix(c,c*vec3(2.3,2.05,1.75)+vec3(.030,.024,.018),uLamps);`,
};
