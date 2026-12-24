/** Northlight Station: domes around a frozen lake, under the northern lights. */
import * as THREE from "three";
import { Builder, type Halos, T, ball, box, cyl, dome, hide, lathe, ring, taper } from "../build";
import { PLACES } from "../globe";
import { GLSL, U } from "../look";
import { Rng, TAU } from "../maths";
import type { Motes } from "../motes";

export function buildSnow(scene: THREE.Object3D, halos: Halos, motes: Motes): void {
  const rng = new Rng(1741003307);
  const S = new Builder(PLACES.snow, rng, halos);
  for (let i = 0; i < 11; i++) {
    const a0 = (i / 11) * TAU + 0.2,
      q = i % 2 ? 47 : 39,
      k = rng.range(0.8, 1.3),
      a = S.on(S.frame(Math.cos(a0) * q, 8 + Math.sin(a0) * q, 0, -a0 - Math.PI / 2, k));
    for (const [x, z] of [
      [-3, -3],
      [3, -3],
      [-3, 3],
      [3, 3],
    ])
      a("solid", cyl(0.35, 0.5, 5, 6), "#5a6a86", x, -2, z);
    a(
      "solid",
      lathe(
        [
          [0.1, 2.4],
          [5, 2.6],
          [6.4, 4],
          [6.6, 5.4],
          [0.1, 5.6],
        ],
        26,
      ),
      "#eef3f8",
      0,
      0,
      0,
      0,
      1,
      "#ffffff",
    );
    a("tower", dome(5.6), "#79b7cf", 0, 5.4, 0, 0, 1, "#d6f6ff", 2);
    a("glow", ring(6.5, 0.2).rotateX(Math.PI / 2), i % 3 ? "#7ff0ff" : "#ffb45a", 0, 4.6, 0);
    a("solid", box(2.4, 0.4, 5), "#ef7a4a", T(0, 1.4, 7.6, 0, 1, 0.45));
  }
  {
    const a = S.on(S.frame(0, -46, 4, 0.2));
    a(
      "solid",
      taper(
        [
          [0, -6, 0],
          [0, 12, 0],
          [0, 22, 0],
        ],
        5,
        2.2,
        10,
        10,
      ),
      "#dfe8f2",
    );
    const dish = lathe(
        [
          [0.1, 0],
          [6, 0.9],
          [12, 3.6],
          [18, 8.4],
          [18.4, 8.8],
          [12, 3],
          [0.1, -0.8],
        ],
        40,
      ),
      m = T(0, 26, 3, 0, 1, 0.75);
    a("solid", dish, "#f4f8fc", m);
    for (let i = 0; i < 3; i++)
      a(
        "solid",
        taper(
          [
            [Math.cos(i * 2.09) * 15, 6, Math.sin(i * 2.09) * 15],
            [0, 17, 0],
          ],
          0.3,
          0.3,
          3,
          5,
        ),
        "#ef7a4a",
        m,
      );
    a("glow", ball(1.4, 10), "#7ff0ff", m.clone().multiply(T(0, 17, 0)));
  }
  for (let i = 0; i < 46; i++) {
    const a0 = rng.range(0, TAU),
      q = i < 12 ? rng.range(5, 20) : rng.range(66, 92),
      h = i < 12 ? rng.range(3, 9) : rng.range(10, 36);
    S.on(S.frame(Math.cos(a0) * q, 8 + Math.sin(a0) * q, -2, rng.range(0, 6)))(
      "solid",
      cyl(h * 0.03, h * 0.17, h, 5),
      "#7cc4e4",
      T(0, 0, 0, 0, 1, rng.range(-0.3, 0.3), rng.range(-0.3, 0.3)),
      0,
      0,
      0,
      1,
      "#effcff",
    );
  }
  motes.add("snow", S.frame(0, 8, 1), [75, 2, 75], 1300, 0.17, 34);
  hide(scene, S.group(), S.p.up, 0.2);
  const am = new THREE.ShaderMaterial({
    uniforms: U,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader:
      "varying vec2 u;varying vec3 p;uniform float uT;void main(){u=uv;vec3 q=position;q.z+=sin(q.x*.018+uT*.25)*26.+sin(q.x*.05-uT*.4)*7.;p=(modelMatrix*vec4(q,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}",
    fragmentShader: `varying vec2 u;varying vec3 p;${GLSL}void main(){float s=n3(vec3(u.x*34.,uT*.35,2.))*.6+n3(vec3(u.x*90.,uT*.6,7.))*.4;float a=smoothstep(0.,.12,u.y)*pow(1.-u.y,1.6)*smoothstep(.3,.75,s)*smoothstep(0.,.15,u.x)*smoothstep(1.,.85,u.x);gl_FragColor=vec4(mix(vec3(.15,1.,.6),vec3(.6,.3,1.),smoothstep(.1,.7,u.y)),a*.85*uStars*(1.-dayAt(p)));}`,
  });
  for (const [z, ry, y] of [
    [-170, 0.15, 48],
    [-230, -0.3, 62],
    [-150, 0.5, 84],
  ]) {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(420, 90, 120, 1).translate(0, 45, 0), am);
    o.applyMatrix4(S.frame(0, z, y, ry));
    hide(scene, o, S.p.up, 0.4);
  }
}
