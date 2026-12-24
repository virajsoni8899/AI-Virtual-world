/** The ground and the sea: a coarse globe, plus a fine piece of ground under each place. */
import * as THREE from "three";
import { hide, mesh } from "./build";
import { R, SPOTS, biome, dirAt, height, inside } from "./globe";
import { GLSL, MAT, U } from "./look";
import { C, V, ss } from "./maths";

const paint = C("#fff");
const FACES: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [
  [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)],
  [V(-1, 0, 0), V(0, 0, 1), V(0, 1, 0)],
  [V(0, 1, 0), V(0, 0, 1), V(1, 0, 0)],
  [V(0, -1, 0), V(1, 0, 0), V(0, 0, 1)],
  [V(0, 0, 1), V(1, 0, 0), V(0, 1, 0)],
  [V(0, 0, -1), V(0, 1, 0), V(1, 0, 0)],
];
type DirOf = (u: number, v: number) => THREE.Vector3;
type HeightOf = (d: THREE.Vector3, u: number, v: number) => number;
function surface(
  n: number,
  dirOf: DirOf,
  heightOf: HeightOf,
  colourOf?: (d: THREE.Vector3, h: number, k: THREE.Color, u: number, v: number) => void,
): THREE.BufferGeometry {
  const m = n + 1,
    pos = new Float32Array(m * m * 3),
    col = new Float32Array(m * m * 3),
    dep = new Float32Array(m * m),
    idx: number[] = [],
    k = new THREE.Color();
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const q = j * m + i,
        d = dirOf(i / n, j / n),
        h = heightOf(d, i / n, j / n);
      dep[q] = h;
      d.clone()
        .multiplyScalar(R + h)
        .toArray(pos, q * 3);
      colourOf?.(d, h, k, i / n, j / n);
      k.toArray(col, q * 3);
      if (i < n && j < n) idx.push(q, q + 1, q + m, q + 1, q + m + 1, q + m);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("depth", new THREE.BufferAttribute(dep, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** Normals from the height itself, so neighbouring pieces meet without a seam. */
function smooth(g: THREE.BufferGeometry, heightOf: (d: THREE.Vector3) => number): void {
  const p = g.attributes.position,
    nr = g.attributes.normal,
    a = V(0, 0, 0),
    b = V(0, 0, 0),
    c = V(0, 0, 0),
    d = V(0, 0, 0);
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).normalize();
    const h = heightOf(d);
    a.set(d.y, d.z, d.x).cross(d).normalize();
    b.crossVectors(d, a);
    const hh = (t: THREE.Vector3) => {
        c.copy(d).addScaledVector(t, 0.005).normalize();
        return (heightOf(c) - h) / 5;
      },
      x = hh(a),
      y = hh(b);
    c.copy(d).addScaledVector(a, -x).addScaledVector(b, -y).normalize();
    nr.setXYZ(i, c.x, c.y, c.z);
  }
}
const seaMat = new THREE.ShaderMaterial({
  uniforms: U,
  vertexShader:
    "attribute float depth;varying float vD;varying vec3 p;void main(){p=position;vD=depth;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}",
  fragmentShader: `varying float vD;varying vec3 p;${GLSL}
  void main(){vec3 up=normalize(p),v=normalize(cameraPosition-p);float far=distance(p,cameraPosition),near=smoothstep(900.,150.,far);
  float w=n3(p*.045+uT*.12)*.6+n3(p*.16-uT*.2)*.4;float big=n3(p*.006);
  vec3 c=mix(vec3(.02,.16,.40),vec3(.03,.27,.52),big*.7+w*.3);c=mix(c,vec3(.10,.62,.68),smoothstep(-26.,-3.,vD+w*5.));c=mix(c,vec3(.45,.88,.80),smoothstep(-6.,0.,vD+w*1.5)*.75);
  float foam=smoothstep(.86,.97,sin(vD*1.5+uT*1.2+w*4.))*smoothstep(-8.,-1.,vD);c=mix(c,vec3(.95,1.,.98),foam*.6*near);
  c=mix(c,vec3(.80,.93,.97),smoothstep(.70,.74,w)*.22*near);
  float fr=pow(1.-max(dot(v,up),0.),3.5);c=mix(c,uHaze,fr*(.25+.45*uAir));
  vec3 hv=normalize(uSun+v);float sp=pow(max(dot(normalize(up+(vec3(n3(p*.5+uT),n3(p*.5+9.-uT),n3(p*.5+21.))-.5)*.16*near),hv),0.),mix(90.,220.,near));
  c=shade(c,p);c+=vec3(1.,.82,.55)*sp*.7*dayAt(p);gl_FragColor=vec4(air(c,p),1.);
  #include <colorspace_fragment>
}`,
});
/** Builds the whole ground and sea, pausing now and then so the page stays alive. */
export async function buildLand(scene: THREE.Object3D, pause: () => Promise<void>): Promise<void> {
  for (const [n, a, b] of FACES) {
    await pause();
    for (let I = 0; I < 3; I++)
      for (let J = 0; J < 3; J++) {
        const dirOf = (u: number, v: number) => {
            const x = Math.tan(((((I + u) / 3) * 2 - 1) * Math.PI) / 4),
              y = Math.tan(((((J + v) / 3) * 2 - 1) * Math.PI) / 4);
            return n.clone().addScaledVector(a, x).addScaledVector(b, y).normalize();
          },
          mid = dirOf(0.5, 0.5);
        const g = surface(
          60,
          dirOf,
          (d) => height(d) - inside(d, (q) => 9 * ss(1, 0.88, q)),
          (d, h, k) => biome(d, h, k),
        );
        smooth(g, height);
        hide(scene, mesh(g, MAT.ground), mid, 0.42);
        hide(scene, mesh(sea(dirOf), seaMat), mid, 0.42);
      }
  }
  for (const p of SPOTS) {
    await pause();
    const S = p.rad * 1.08;
    // the harbour is wide, so its grid is finest along the canal
    const wide = p.id === "harbour";
    const xOf = (u: number) => {
      const t = u * 2 - 1;
      return S * (wide ? t * (0.4 + 0.6 * t * t) : t);
    };
    const zOf = (v: number) => (v * 2 - 1) * S;
    const n = wide ? 200 : 170;
    const g = surface(
      n,
      (u, v) => dirAt(p, xOf(v), zOf(u)),
      (d, u, v) => height(d) - 14 * ss(p.rad * 0.95, p.rad * 1.06, Math.hypot(xOf(v), zOf(u))),
      (d, h, k, u, v) => {
        biome(d, h, k);
        const c = p.paint(xOf(v), zOf(u));
        if (c) k.lerp(paint.set(c), 0.92);
      },
    );
    smooth(g, height);
    hide(scene, mesh(g, MAT.ground), p.up, 0.2);
  }
}
function sea(dirOf: DirOf): THREE.BufferGeometry {
  const g = surface(34, dirOf, (d) => height(d)),
    p = g.attributes.position,
    v = V(0, 0, 0);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).setLength(R);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeBoundingSphere();
  return g;
}
