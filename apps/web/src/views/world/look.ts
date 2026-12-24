/** One shared look for everything: surfaces, sky light, wind and air. The numbers that change with
 * the time of day arrive through `U`, set once a frame by the lighting controller. */
import * as THREE from "three";
import { R } from "./globe";
import { C, V } from "./maths";
import { detailTexture } from "./texture";

export const U = {
  uT: { value: 0 },
  /** Height of the camera, how much air there is around it, and how far it is out in space. */
  uAlt: { value: 2600 },
  uAir: { value: 0 },
  uSpace: { value: 1 },
  uSun: { value: V(-0.6, 0.35, 0.7).normalize() },
  uMoon: { value: V(0.6, -0.35, -0.7).normalize() },
  /** Direction and colour of the light that throws shadows: sun or moon. */
  uLit: { value: V(-0.6, 0.35, 0.7).normalize() },
  uLight: { value: C("#fff") },
  uSky: { value: C("#888") },
  uGround: { value: C("#444") },
  uZenith: { value: C("#2476d4") },
  uHorizon: { value: C("#c0e0f2") },
  uGlow: { value: C("#fff") },
  uCloud: { value: C("#fff") },
  uShade: { value: C("#aab") },
  uFog: { value: 1 },
  uMist: { value: 0 },
  uLamps: { value: 0 },
  uWindows: { value: 0 },
  uStars: { value: 0 },
  uFire: { value: 0 },
  uRays: { value: 0 },
  /** Pixels that one metre covers at a distance of one metre. */
  uPx: { value: 1100 },
  uDetail: { value: detailTexture() },
};

/** What a surface is made of. */
export const FINISH = {
  paint: 0,
  plaster: 1,
  wood: 2,
  stone: 3,
  tile: 4,
  brick: 5,
  thatch: 6,
  rock: 7,
  metal: 8,
  paving: 9,
  leaf: 10,
  asphalt: 11,
  lawn: 12,
  cloth: 13,
  glass: 14,
  ice: 15,
  brickwork: 16,
} as const;
export type Finish = keyof typeof FINISH;

/** Gentle gusts that travel over the land, in world metres. */
export const WIND = `
vec3 wind(vec3 w){float g=.5+.5*sin(uT*.42+dot(w,vec3(.013,.009,.011)))*sin(uT*.17+w.x*.006);
return (vec3(sin(uT*1.25+w.x*.11+w.z*.07),.12*sin(uT*1.9+w.x*.3),cos(uT*1.05+w.z*.10+w.y*.06))*.75+sin(uT*3.4+w.yzx*.8)*.2)*(.35+g);}`;

export const GLSL = `uniform float uT,uAir,uAlt,uSpace,uFog,uMist,uLamps,uWindows,uStars,uFire,uRays;
uniform vec3 uSun,uMoon,uLit,uLight,uSky,uGround,uZenith,uHorizon,uGlow,uCloud,uShade;uniform sampler2D uDetail;
float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float dayAt(vec3 p){return smoothstep(-.16,.2,dot(normalize(p),uSun));}
float lampsAt(vec3 p){return mix(uLamps,1.-dayAt(p),uSpace);}
vec4 tri(vec3 p,vec3 n){vec3 w=pow(abs(n),vec3(4.));w/=w.x+w.y+w.z;return texture2D(uDetail,p.zy)*w.x+texture2D(uDetail,p.xz)*w.y+texture2D(uDetail,p.xy)*w.z;}
vec3 skyAt(vec3 v,vec3 up){float y=dot(v,up),s=max(dot(v,uSun),0.);vec3 c=mix(uHorizon,uZenith,pow(clamp(y*1.7,0.,1.),.62));
return mix(c,uGlow,exp(-max(y,0.)*4.5)*(.12+.88*s*s*s));}
/** From space the night side of the planet is dark, whatever the hour is below the camera. */
vec3 planet(vec3 c,vec3 p){float d=dayAt(p);vec3 k=mix(vec3(.05,.08,.17),vec3(1.),d)+vec3(.35,.08,-.02)*d*(1.-d)*2.;return c*mix(vec3(1.),k,uSpace);}
/** Plain light for surfaces that do not go through the full material. */
vec3 lit(vec3 c,vec3 n,vec3 p){float u=dot(n,normalize(p));return planet(c*(uLight*max(dot(n,uLit),0.)+mix(uGround,uSky,u*.5+.5))*.3183,p);}
vec3 air(vec3 c,vec3 p){vec3 d=p-cameraPosition;float l=length(d);d/=l;float f=1.-exp(-pow(l*uFog/900.,1.5));
float low=max(length(p)-${R}.,0.);float m=uMist*exp(-low/11.)*(1.-exp(-l/95.));f=clamp(f+m*(1.-f),0.,1.)*uAir;
vec3 h=mix(uHorizon,uGlow,pow(max(dot(d,uSun),0.),6.)*.55);return mix(c,h,f);}`;

/** Colour, roughness and relief of every finish, worked out in the surface's own metres (`vAt`). */
const SURFACE = `
int fin=vWin.x<-50.?int(vWin.y+.5):${FINISH.plaster};
vec4 tx=tri(vW*(fin==${FINISH.rock}||fin==${FINISH.ice}?.085:.31),wN);
float near1=smoothstep(170.,40.,far);float gr=tx.g-.5,fine=(tx.b-.5)*near1;
if(fin==${FINISH.rock}){float strata=n3(vec3(hh*.55+tx.g*2.,vW.xy*.05));float moss=smoothstep(.42,.86,up+gr*1.1)*smoothstep(1.2,3.,hh);
 diffuseColor.rgb*=mix(vec3(.62,.60,.64),vec3(1.22,1.14,1.05),tx.r)*(.86+.28*strata);
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.13,.25,.07)*(.7+tx.b*.9),moss*.85);rough=.93;bump=tx.r*.34;}
else if(fin==${FINISH.wood}){float g=texture2D(uDetail,vec2(vAt.x*.13,vAt.y*.45)).a;float pl=vAt.y*2.6,e=abs(fract(pl)-.5);float j=smoothstep(.47,.5,e)*smoothstep(1.2,.3,fwidth(pl)*2.);
 diffuseColor.rgb*=(.72+.56*g)*(.92+.16*h3(vec3(floor(pl),7.,1.)))*(1.-.45*j);rough=.66+.2*g;bump=g*.03-j*.03;}
else if(fin==${FINISH.stone}){diffuseColor.rgb*=.80+.26*tx.r+gr*.24+fine*.2;rough=.86;bump=tx.r*.05+fine*.02;}
else if(fin==${FINISH.tile}){vec2 q=vec2(vAt.x*3.1,vAt.y*2.7);q.x+=step(.5,fract(q.y*.5))*.5;vec2 f=fract(q);float aa=smoothstep(1.1,.35,fwidth(q.y)*1.6);
 float r=h3(vec3(floor(q),2.)),round=sqrt(max(0.,1.-pow(f.x*2.-1.,2.)));
 diffuseColor.rgb*=mix(1.,(.70+.46*r)*mix(.62,1.08,smoothstep(0.,.28,f.y))*(.72+.34*round),aa)*(.92+gr*.35);rough=.6+.2*r;bump=(round*.05+f.y*-.04)*aa;}
else if(fin==${FINISH.brick}){vec2 q=vec2(vAt.x*3.9,vAt.y*9.);q.x+=step(.5,fract(q.y*.5))*.5;vec2 f=abs(fract(q)-.5);float aa=smoothstep(1.,.3,fwidth(q.y)*1.4);
 float m=max(smoothstep(.41,.47,f.x*1.),smoothstep(.34,.45,f.y));float r=h3(vec3(floor(q),5.));
 diffuseColor.rgb=mix(diffuseColor.rgb*(.74+.5*r),vec3(.55,.51,.47),m*.75*aa)*(.94+gr*.3);rough=.88;bump=-m*.02*aa;}
else if(fin==${FINISH.thatch}){float g=texture2D(uDetail,vec2(vAt.y*.16,vAt.x*1.3)).a*.6+texture2D(uDetail,vec2(vAt.y*.35+.4,vAt.x*3.1)).a*.4,l=smoothstep(.0,.35,fract(vAt.y*.42+gr*.5+g*.12));
 diffuseColor.rgb*=(.62+.62*mix(.5,g,near1))*(.86+.16*l)*(.82+.45*tx.g);rough=.98;bump=g*.03*near1;}
else if(fin==${FINISH.metal}){diffuseColor.rgb*=.92+gr*.18;rough=.38;}
else if(fin==${FINISH.paving}){vec2 q=vAt*.82;q.x+=step(.5,fract(q.y*.5))*.5;vec2 f=abs(fract(q)-.5);float aa=smoothstep(1.,.25,fwidth(q.y)*1.6);
 float j=max(smoothstep(.465,.49,f.x),smoothstep(.465,.49,f.y))*aa,r=h3(vec3(floor(q),4.));
 diffuseColor.rgb*=(mix(1.,.86+.24*r,aa)+gr*.22+fine*.22)*(1.-.42*j);rough=.74+.2*r;bump=-j*.02+fine*.01;}
else if(fin==${FINISH.brickwork}){vec2 q=vec2(vAt.x*.85,vAt.y*1.75);q.x+=step(.5,fract(q.y*.5))*.5;vec2 f=abs(fract(q)-.5);float aa=smoothstep(1.,.3,fwidth(q.y)*1.4),j=max(smoothstep(.46,.49,f.x),smoothstep(.43,.48,f.y))*aa,r=h3(vec3(floor(q),6.));
 diffuseColor.rgb*=(mix(1.,.76+.42*r,aa)+gr*.35+tx.r*.12)*(1.-.5*j);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.17,.07),smoothstep(2.4,.3,hh+gr*2.)*.6*step(hh,4.7));rough=.86;bump=-j*.05+tx.r*.05;}
else if(fin==${FINISH.asphalt}){vec2 q=vAt*2.6;q.x+=step(.5,fract(q.y*.5))*.5;vec2 f=fract(q)-.5;float aa=smoothstep(1.,.25,fwidth(q.y)*1.5),r=h3(vec3(floor(q),8.)),d=smoothstep(.5,.36,max(abs(f.x),abs(f.y)));
 diffuseColor.rgb*=mix(1.,(.70+.40*r)*(.66+.40*d),aa)*(.94+gr*.5);rough=.5+.3*tx.g;bump=d*.025*aa;}
else if(fin==${FINISH.lawn}){float g=tx.b*.6+n3(vW*3.)*.4;diffuseColor.rgb*=.74+.5*g+gr*.3;rough=.95;bump=g*.06*near1;}
else if(fin==${FINISH.cloth}){diffuseColor.rgb*=.90+.16*texture2D(uDetail,vAt*.6).a+gr*.12;rough=.92;}
else if(fin==${FINISH.glass}){rough=.12;}
else if(fin==${FINISH.ice}){diffuseColor.rgb*=.84+.34*tx.r;rough=.22+.3*tx.g;bump=tx.r*.16;}
else if(fin==${FINISH.plaster}){diffuseColor.rgb*=.95+gr*.17+fine*.09;rough=.9;bump=fine*.012+gr*.02;}
else {diffuseColor.rgb*=.97+gr*.12;rough=.72;}`;

/** Leaves with torn edges, and the bark under them. Kept apart because cutting holes is slow. */
const LEAFY = `
int fin=int(vWin.y+.5);float near1=smoothstep(170.,40.,far);
if(fin==${FINISH.leaf}){vec4 l=tri(vW*.085,wN);float lf=mix(.5,l.b,smoothstep(230.,70.,far)),cl=n3(vW*1.3);
 diffuseColor.rgb*=(.62+.55*cl)*(.55+.9*lf);diffuseColor.rgb+=vec3(.05,.06,0.)*smoothstep(.55,.85,cl*lf*2.);rough=.85;
 float rim=abs(dot(normalize(vNormal),normalize(vViewPosition)));if(rim<(l.b*.75+cl*.45-.32)*smoothstep(300.,60.,far))discard;}
else {float g=texture2D(uDetail,vec2(vAt.x*.5,vAt.y*.09)).a;diffuseColor.rgb*=.62+.7*g;rough=.95;bump=g*.05;}`;

const GROUND = `
vec4 a1=tri(vW*.13,wN),a2=tri(vW*.027,wN);float near1=smoothstep(420.,60.,far);
float sat=max(diffuseColor.g-max(diffuseColor.r,diffuseColor.b),0.);
float g=a1.g*.55+a2.g*.45;diffuseColor.rgb*=.80+.42*g+(a1.b-.5)*.30*near1;
diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.28,1.10,.62),smoothstep(.02,.12,sat)*smoothstep(.52,.72,a2.r)*.55);
float cliff=smoothstep(.80,.60,up+(a1.r-.5)*.22)*smoothstep(.4,1.8,hh);
float strata=.5+.5*sin(hh*.62+a2.g*17.+a1.g*4.);float crag=smoothstep(.30,.74,a1.r*.45+a2.r*.55);vec3 rock=mix(vec3(.13,.10,.10),vec3(.47,.38,.32),crag)*(.70+.55*strata)*(.85+.3*a1.r);
float ice=smoothstep(.40,.66,min(diffuseColor.r,diffuseColor.b));rock=mix(rock,vec3(.30,.44,.60)*(.7+.5*a1.r),ice);
float moss=smoothstep(.30,.72,up+(a2.g-.5)*1.4)*(1.-ice)*smoothstep(.0,.03,sat+.012);rock=mix(rock,vec3(.10,.19,.045)*(.7+a1.b*.9),moss*.8);
diffuseColor.rgb=mix(diffuseColor.rgb,rock,cliff);
float wet=smoothstep(2.6,.7,hh+g*1.1);diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.80,.63,.36),vec3(.46,.36,.23),smoothstep(1.,.1,hh))*(.86+.24*a1.b),wet*(1.-ice));
rough=mix(.96,.45,smoothstep(.9,.1,hh));bump=mix((a1.b*.5+a1.g*.5)*.09,a1.r*.42,cliff)*near1;`;

/** Rows of windows: frames and floors by day, rooms that light up one by one in the evening. */
const FACADE = `
if(vWin.x>-50.){vec2 c=floor(vWin),f=fract(vWin);vec2 w2=fwidth(vWin);float far1=smoothstep(.35,.95,max(w2.x,w2.y)*1.5);vec2 q=abs(f-vec2(.5,.52));
 float aw=max(w2.x,.004),ah=max(w2.y,.004);
 float hole=smoothstep(.36+aw,.36-aw,q.x)*smoothstep(.34+ah,.34-ah,q.y),pane=smoothstep(.31+aw,.31-aw,q.x)*smoothstep(.295+ah,.295-ah,q.y);
 pane*=1.-(smoothstep(.014+aw,.014,abs(f.x-.5))+smoothstep(.012+ah,.012,abs(f.y-.66)))*(1.-far1);
 float sill=smoothstep(.40+aw,.40,q.x)*smoothstep(.13+ah,.13,f.y)*smoothstep(.09-ah,.09,f.y),floorL=smoothstep(.035+ah,.02,f.y)*(1.-far1);
 vec3 vdir=normalize(vW-cameraPosition),room=vdir-wN*dot(vdir,wN);float seed=h3(vec3(c,3.)),tone=h3(vec3(c,9.));
 float glass=mix(pane,.36,far1),frame=mix(max(hole-pane,0.),.10,far1);
 vec3 refl=skyAt(reflect(vdir,wN),normalize(vW));float fres=.10+.75*pow(1.-max(dot(-vdir,wN),0.),4.);
 outgoingLight*=1.-floorL*.28;outgoingLight+=outgoingLight*sill*.30;
 outgoingLight=mix(outgoingLight,planet(diffuseColor.rgb*(uSky*.5+uLight*max(dot(wN,uLit),0.)*.4)*.3183*1.5+.01,vW),frame*.8);
 vec3 inside=vec3(.030,.036,.05)*(uSky*.35+.1);inside+=planet(uSky*.05*vec3(1.,.96,.9),vW)*step(.55,tone)*smoothstep(.45,.75,f.y+tone*.2);
 outgoingLight=mix(outgoingLight,planet(inside+refl*fres*.75,vW),glass);
 float busy=mix(uWindows,.55*(1.-dayAt(vW)),uSpace),on=mix(smoothstep(0.,.03,busy-seed),busy,far1);
 vec3 warm=mix(vec3(1.,.60,.26),vec3(1.,.80,.52),tone);warm=mix(warm,vec3(.42,.72,1.),step(.86,tone));
 float depth=.55+.45*smoothstep(.1,.9,f.y+room.y*.4)-.22*step(.5,h3(vec3(c,5.)))*smoothstep(.2,.35,abs(f.x-.5+room.x*.2));
 outgoingLight+=warm*glass*on*mix(depth,.8,far1)*1.25;}`;

interface Options {
  /** Metres a gust moves the surface. Trees bend from the root, cloth moves as a whole. */
  wind?: number;
  /** Heights between which an instanced plant goes from stiff to fully bending. */
  bend?: [number, number];
  /** The finishes of `put`, the ground of the planet, or nothing special. */
  body?: "finish" | "leafy" | "ground" | "plain";
  facade?: boolean;
  /** Extra vertex and fragment code, for the people. */
  vertex?: { head: string; begin: string; normal?: string };
  fragment?: { head: string; colour: string };
  uniforms?: Record<string, THREE.IUniform>;
}
/** A physically based material with our own surface detail, sky light, planet shade and air. */
export function surface(
  extra: THREE.MeshStandardMaterialParameters = {},
  { wind = 0, bend = [0.5, 8], body = "plain", facade = false, vertex, fragment, uniforms }: Options = {},
): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: 0.85, ...extra });
  m.customProgramCacheKey = () =>
    [wind, bend, body, facade, vertex?.head.length ?? 0, fragment?.head.length ?? 0, vertex?.begin].join();
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, uniforms);
    s.vertexShader = s.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform float uT;varying vec3 vW;attribute vec2 win;attribute vec2 at;varying vec2 vWin;varying vec2 vAt;${WIND}${vertex?.head ?? ""}`,
      )
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>\n${vertex?.normal ?? ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${vertex?.begin ?? ""}`)
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 ww=vec4(transformed,1.);float bend=1.;
        #ifdef USE_INSTANCING
        ww=instanceMatrix*ww;bend=smoothstep(${bend[0].toFixed(2)},${bend[1].toFixed(2)},abs(position.y));
        #endif
        vW=(modelMatrix*ww).xyz;vWin=win;vAt=at;
        ${wind ? `vec3 wd=wind(vW)*${wind.toFixed(3)}*bend;vW+=wd;mvPosition.xyz+=(viewMatrix*vec4(wd,0.)).xyz;gl_Position=projectionMatrix*mvPosition;` : ""}`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vW;varying vec2 vWin;varying vec2 vAt;${GLSL}${fragment?.head ?? ""}
        vec3 relief(vec3 p,vec3 n,float h){vec3 a=dFdx(p),b=dFdy(p),r1=cross(b,n),r2=cross(n,a);float d=dot(a,r1);vec3 g=sign(d)*(dFdx(h)*r1+dFdy(h)*r2);return normalize(abs(d)*n-g);}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec3 wN=inverseTransformDirection(normalize(vNormal),viewMatrix);float up=dot(normalize(vW),wN),hh=length(vW)-${R}.,far=distance(vW,cameraPosition),rough=roughness,bump=0.;
        ${body === "finish" ? SURFACE : body === "leafy" ? LEAFY : body === "ground" ? GROUND : ""}${fragment?.colour ?? ""}`,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor=rough;")
      .replace(
        "#include <normal_fragment_maps>",
        body === "plain" && !fragment ? "" : "normal=relief(-vViewPosition,normal,bump*smoothstep(150.,25.,far));",
      )
      .replace(
        "#include <opaque_fragment>",
        `vec3 sN=inverseTransformDirection(normal,viewMatrix),vD=normalize(vW-cameraPosition);
        float fr=.04+.96*pow(1.-max(dot(-vD,sN),0.),5.);outgoingLight+=skyAt(reflect(vD,sN),normalize(vW))*fr*pow(1.-rough,1.5)*.9;
        outgoingLight=planet(outgoingLight,vW);${facade ? FACADE : ""}
        outgoingLight=air(outgoingLight,vW);\n#include <opaque_fragment>`,
      );
  };
  return m;
}

/** Things that shine. Lamps and signs burn brighter at night; window panes are glass by day. */
function shining(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: U,
    side: THREE.DoubleSide,
    vertexShader:
      "attribute vec3 color;attribute vec2 win;varying vec3 vC;varying float vK;varying vec3 vW,vN;void main(){vC=color;vK=win.y;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;vN=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*w;}",
    fragmentShader: `varying vec3 vC;varying float vK;varying vec3 vW,vN;${GLSL}
    void main(){vec3 v=normalize(vW-cameraPosition),n=faceforward(normalize(vN),v,normalize(vN));float on=lampsAt(vW);
    vec3 sk=skyAt(reflect(v,n),normalize(vW));float fr=.12+.7*pow(1.-max(dot(-v,n),0.),4.);vec3 day=vK>.5?planet(vec3(.035,.045,.06)+sk*fr*.8,vW):lit(mix(vC,vec3(.8),.35)*.85,n,vW)+vC*.06;
    vec3 night=vC*(vK>.5?1.15:1.55);gl_FragColor=vec4(air(mix(day,night,vK>.5?on:max(on,.06)),vW),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }`,
  });
}

export const MAT = {
  solid: surface({ side: THREE.DoubleSide }, { body: "finish" }),
  leaf: surface({}, { body: "leafy", wind: 0.09 }),
  cloth: surface({ side: THREE.DoubleSide }, { body: "finish", wind: 0.16 }),
  tower: surface({}, { body: "finish", facade: true }),
  glow: shining(),
  ground: surface({}, { body: "ground" }),
};
