/** One shared look for everything: stepped light, night, dusk and air. */
import * as THREE from "three";
import { R } from "./globe";
import { C, V } from "./maths";

export const U = {
  uT: { value: 0 },
  uSun: { value: V(-0.6, 0.35, 0.7).normalize() },
  uHaze: { value: C("#bcdcf0") },
  uAir: { value: 0 },
  uAlt: { value: 2600 },
};
const steps = new THREE.DataTexture(new Uint8Array([120, 170, 230, 255].flatMap((v) => [v, v, v, 255])), 4, 1);
steps.needsUpdate = true;
export const GLSL = `uniform float uT,uAir,uAlt;uniform vec3 uSun,uHaze;
float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float dayAt(vec3 p){return smoothstep(-.16,.2,dot(normalize(p),uSun));}
vec3 shade(vec3 c,vec3 p){float d=dot(normalize(p),uSun);c*=mix(vec3(.14,.19,.40),vec3(1.),smoothstep(-.16,.2,d));return c+c*vec3(1.1,.35,.1)*exp(-d*d*45.)*.55;}
vec3 air(vec3 c,vec3 p){return mix(c,uHaze,uAir*(1.-exp(-pow(distance(p,cameraPosition)/880.,1.6))));}`;
export function toon(extra: THREE.MeshToonMaterialParameters = {}, { sway = 0, body = "", light = "" } = {}) {
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: steps, ...extra });
  m.customProgramCacheKey = () => sway + body + light;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float uT;varying vec3 vW;attribute vec2 win;varying vec2 vWin;",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>\n${sway ? `transformed+=sin(uT*1.4+position.yzx*.3)*${sway.toFixed(2)};` : ""}`,
      )
      .replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nvec4 ww=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nww=instanceMatrix*ww;\n#endif\nvW=(modelMatrix*ww).xyz;vWin=win;",
      );
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vW;varying vec2 vWin;${GLSL}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${body}`)
      .replace(
        "#include <opaque_fragment>",
        `outgoingLight=shade(outgoingLight,vW);${light}\noutgoingLight=air(outgoingLight,vW);\n#include <opaque_fragment>`,
      );
  };
  return m;
}
const basic = () => new THREE.MeshBasicMaterial({ vertexColors: true });

export const MAT = {
  solid: toon({ side: THREE.DoubleSide }),
  leaf: toon({}, { sway: 0.12 }),
  cloth: toon({ side: THREE.DoubleSide }, { sway: 0.2 }),
  tower: toon(
    {},
    {
      light: `if(vWin.x>-50.){vec2 c=floor(vWin),f=abs(fract(vWin)-.5);float w=step(f.x,.36)*step(f.y,.3),fw=smoothstep(.5,1.4,fwidth(vWin.y)*2.);
    float on=step(.42,h3(vec3(c,3.)));vec3 col=mix(vec3(1.,.72,.36),vec3(.45,.85,1.),step(.72,h3(vec3(c,9.))));w=mix(w,.42,fw);on=mix(on,.58,fw);
    float nt=1.-dayAt(vW);outgoingLight=mix(outgoingLight,outgoingLight*vec3(.42,.55,.75),w*.8);outgoingLight+=col*w*on*nt*1.15;}`,
    },
  ),
  glow: basic(),
  ground: toon(
    {},
    {
      body: `float up=dot(normalize(vW),inverseTransformDirection(normalize(vNormal),viewMatrix));float hh=length(vW)-${R}.;float g=n3(vW*.55)*.6+n3(vW*.12)*.4;
    float near=smoothstep(900.,120.,distance(vW,cameraPosition));diffuseColor.rgb*=1.+(g-.5)*(.18+.22*near);
    vec3 rock=mix(vec3(.60,.42,.36),vec3(.40,.31,.38),smoothstep(.3,.7,n3(vec3(hh*.4,vW.xy*.09)))*.6);float ice=smoothstep(.62,.8,min(diffuseColor.r,diffuseColor.b));rock=mix(rock,vec3(.55,.70,.84),ice);diffuseColor.rgb=mix(diffuseColor.rgb,rock,smoothstep(.74,.58,up)*step(.6,hh));
    diffuseColor.rgb=mix(vec3(.93,.82,.58),diffuseColor.rgb,smoothstep(.9,2.3,hh+g*.9));`,
    },
  ),
};
MAT.glow.side = THREE.DoubleSide;
