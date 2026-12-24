/** Water: the open sea, and the canal and river with a current of their own. */
import * as THREE from "three";
import { type Spot, dirAt, height, R } from "./globe";
import { GLSL, U } from "./look";

const material = (stream: "sea" | "river" | "canal") =>
  new THREE.ShaderMaterial({
    uniforms: U,
    transparent: stream !== "sea", // the current fades out where it meets the open sea
    vertexShader: `attribute float depth;attribute vec2 at;varying float vD;varying vec3 p;varying vec2 q;void main(){p=position;vD=depth;q=at;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying float vD;varying vec3 p;varying vec2 q;${GLSL}
  void main(){vec3 up=normalize(p),v=normalize(p-cameraPosition);float far=distance(p,cameraPosition),near=smoothstep(700.,90.,far);
  ${
    stream === "sea"
      ? "vec4 a=tri(p*.021+uT*.006,up),b=tri(p*.083-uT*.013,up);float big=n3(p*.006),streak=0.;"
      : `float sp=${stream === "river" ? "1." : ".35"};vec4 a=texture2D(uDetail,vec2(q.x*.05+uT*.003,q.y*.035-uT*.055*sp)),b=texture2D(uDetail,vec2(q.x*.13-uT*.006,q.y*.09-uT*.13*sp));float big=.5,streak=texture2D(uDetail,vec2(q.y*.021-uT*.045*sp,q.x*.11+a.g*.05)).a;`
  }
  float w=a.g*.55+b.g*.45;vec3 n=normalize(up+((a.rgb-.5)*.20+(b.brg-.5)*.16)*mix(.35,1.,near));
  vec3 c=mix(vec3(.010,.075,.17),vec3(.014,.13,.24),big*.6+w*.4);
  c=mix(c,vec3(.030,.25,.30),smoothstep(-24.,-3.,vD+w*5.));c=mix(c,vec3(.13,.42,.38),smoothstep(-4.,0.,vD+w*1.6)*.75);
  c*=.82+.4*w;
  float shore=smoothstep(-7.,-.4,vD),foam=smoothstep(.80,.96,sin(vD*1.6+uT*1.1+b.g*7.+a.g*5.)*.5+.5)*shore*smoothstep(.34,.62,b.r);
  foam+=smoothstep(-.9,-.1,vD+b.g*.7)*.55*smoothstep(.3,.6,b.r);foam+=smoothstep(.62,.82,streak+b.r*.22)*${stream === "river" ? ".38" : ".0"};
  c=mix(c,vec3(.88,.95,.96),clamp(foam,0.,1.)*mix(.25,.85,near));
  vec3 o=lit(c,normalize(up+n*.6),p);
  float fr=.03+.97*pow(1.-max(dot(-v,n),0.),5.);vec3 r=reflect(v,n);r+=up*max(0.,.06-dot(r,up));o=mix(o,planet(skyAt(normalize(r),up),p),fr*(.35+.5*near)*(1.-foam*.6));
  vec3 hv=normalize(uLit-v);float g=max(dot(normalize(n+(b.gbr-.5)*.10),hv),0.);o+=planet(uLight,p)*(pow(g,420.)*.9*near+pow(g,70.)*.055);
  ${
    stream === "canal"
      ? "float cell=floor(q.y/5.+w*.8),h=h3(vec3(cell,sign(q.x),3.));vec3 lamp=h<.4?vec3(1.,.55,.20):h<.65?vec3(1.,.16,.45):h<.85?vec3(.10,.62,1.):vec3(.50,.25,1.);o+=lamp*uLamps*pow(clamp(1.-abs(abs(q.x)-4.4+(a.g-.5)*3.)/3.6,0.,1.),2.)*smoothstep(.36,.66,b.r*.6+w*.5)*.42;"
      : ""
  }
  gl_FragColor=vec4(air(o,p),${stream === "sea" ? "1." : "smoothstep(-17.,-7.5,vD)"});
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
export const seaMat = material("sea");
const riverMat = material("river");
const canalMat = material("canal");

/** A strip of water along `xOf(z)`, a finger above the sea, that flows towards `z1`. */
export function stream(
  kind: "river" | "canal",
  p: Spot,
  xOf: (z: number) => number,
  [z0, z1]: [number, number],
  half: number,
): THREE.Mesh {
  const across = 14;
  const along = Math.ceil(Math.abs(z1 - z0) / 2);
  const pos: number[] = [];
  const depth: number[] = [];
  const at: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= along; j++)
    for (let i = 0; i <= across; i++) {
      const z = z0 + ((z1 - z0) * j) / along;
      const side = (i / across - 0.5) * 2 * half;
      const d = dirAt(p, xOf(z) + side, z);
      depth.push(height(d));
      pos.push(...d.multiplyScalar(R + 0.08).toArray());
      at.push(side, Math.abs(z - z0));
      if (i === across || j === along) continue;
      const q = j * (across + 1) + i;
      const [b, c, e] = [q + 1, q + across + 1, q + across + 2];
      if (z1 > z0) idx.push(q, c, b, b, c, e);
      else idx.push(q, b, c, b, e, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("depth", new THREE.Float32BufferAttribute(depth, 1));
  g.setAttribute("at", new THREE.Float32BufferAttribute(at, 2));
  g.setIndex(idx);
  const o = new THREE.Mesh(g, kind === "river" ? riverMat : canalMat);
  o.matrixAutoUpdate = false;
  return o;
}
