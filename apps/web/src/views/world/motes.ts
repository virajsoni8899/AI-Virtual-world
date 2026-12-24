/** Small things in the air: petals, dust, fireflies, spray, mist and snow. The graphics card moves
 * them, so they cost nothing per frame on the page's side. */
import * as THREE from "three";
import { GLSL, U, WIND } from "./look";
import type { Rng } from "./maths";

const KINDS = ["petal", "dust", "firefly", "mist", "splash", "snow"] as const;
export type Mote = (typeof KINDS)[number];

const material = new THREE.ShaderMaterial({
  uniforms: U,
  transparent: true,
  depthWrite: false,
  // colours arrive already multiplied by how solid they are, so glowing and plain ones share a draw
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  vertexShader: `attribute vec4 seed;attribute vec3 look;varying vec4 vC;varying float vKind,vTurn;${GLSL}${WIND}uniform float uPx;
  void main(){vec3 up=normalize(position),p=position;float k=look.x,size=look.y,range=look.z,a=1.;vec3 c=vec3(1.);float glow=0.;
  vec3 e=normalize(cross(vec3(0.,1.,.01),up)),s=cross(e,up);vec3 w=wind(position);
  if(k<.5){float f=fract(uT*(.045+.03*seed.x)+seed.y);float gust=.5+.5*sin(uT*.21+seed.w*2.);p+=up*(range*(1.-f))+w*f*range*.22+(e*sin(uT*1.3+seed.x*40.)+s*cos(uT*1.1+seed.z*40.))*.7;
    a=smoothstep(0.,.06,f)*smoothstep(1.,.9,f)*step(seed.z,.38+.62*gust);c=mix(vec3(.95,.48,.60),vec3(1.,.80,.86),seed.x);c=lit(c*1.1,normalize(up+uLit*.5),p);}
  else if(k<1.5){p+=(e*sin(uT*.13+seed.x*50.)+s*cos(uT*.11+seed.y*50.)+up*sin(uT*.17+seed.z*50.))*range+w*.8;a=(.10+.55*uRays)*(1.-uStars)*(.4+.6*seed.w);c=uLight*.32;glow=.8;}
  else if(k<2.5){float t=uT*.35+seed.x*90.;p+=(e*(sin(t)+sin(t*.43+2.))+s*(cos(t*.81)+sin(t*.31))+up*(.5+.5*sin(t*.67)))*range;a=uFire*pow(.5+.5*sin(uT*(1.2+seed.y)+seed.z*40.),3.);c=mix(vec3(.75,1.,.25),vec3(1.,.82,.30),seed.w)*1.6;glow=1.;}
  else if(k<3.5){float f=fract(uT*.09*(.7+.6*seed.x)+seed.y);p+=up*f*size*1.5+w*f*2.5+(e*(seed.z-.5)+s*(seed.w-.5))*f*size;a=.07*smoothstep(0.,.25,f)*smoothstep(1.,.35,f);size*=.7+f;c=planet((uSky*.8+uLight*.45)*.3183,p);}
  else if(k<4.5){float f=fract(uT*(.8+.5*seed.x)+seed.y);p+=up*(5.2*f-6.*f*f)*(.4+.6*seed.z)+(e*(seed.w-.5)+s*seed.x*.6)*f*2.4;a=.75*smoothstep(1.,.6,f);c=lit(vec3(.95,.98,1.),up,p);}
  else {float f=fract(uT*(.05+.03*seed.x)+seed.y);p+=up*(range*(1.-f))+w*f*4.+(e*sin(uT*.7+seed.x*40.)+s*cos(uT*.6+seed.z*40.))*.6;a=.85*smoothstep(0.,.1,f)*smoothstep(1.,.92,f);c=lit(vec3(1.),up,p)*1.2;}
  vec4 m=viewMatrix*vec4(p,1.);float away=-m.z;a*=smoothstep(.6,3.,away)*smoothstep(420.,260.,away)*(1.-uSpace);
  gl_Position=projectionMatrix*m;gl_PointSize=a<.004?0.:clamp(size*uPx/away,k>1.5&&k<2.5?2.5:1.,uPx*.5);vC=vec4(c*a,a*(1.-glow));vKind=k;vTurn=uT*(1.+seed.x*2.)+seed.y*6.;}`,
  fragmentShader: `varying vec4 vC;varying float vKind,vTurn;void main(){vec2 q=gl_PointCoord-.5;float d=length(q)*2.,k;
  if(vKind<.5){float c=cos(vTurn),s=sin(vTurn);q=mat2(c,-s,s,c)*q;q.y*=1.5+.9*sin(vTurn*1.7);k=smoothstep(.5,.40,length(q)+max(q.x,0.)*.25);}
  else if(vKind>1.5&&vKind<2.5)k=pow(max(0.,1.-d),2.5)+smoothstep(.24,.12,d);else k=vKind<4.5&&vKind>3.5||vKind>4.5?smoothstep(1.,.5,d):pow(max(0.,1.-d),1.6);
  if(k<.01)discard;gl_FragColor=vC*k;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  }`,
});
material.toneMapped = false;

export class Motes {
  private readonly p: number[] = [];
  private readonly s: number[] = [];
  private readonly l: number[] = [];
  constructor(private readonly rng: Rng) {}

  /** `n` motes in a box of half-size `half` around a frame; `range` is how far each one travels. */
  add(kind: Mote, m: THREE.Matrix4, half: [number, number, number], n: number, size: number, range = 1): void {
    const { rng } = this;
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.set(rng.range(-1, 1) * half[0], rng.range(-1, 1) * half[1], rng.range(-1, 1) * half[2]).applyMatrix4(m);
      this.p.push(v.x, v.y, v.z);
      this.s.push(rng.next(), rng.next(), rng.next(), rng.next());
      this.l.push(KINDS.indexOf(kind), size * rng.range(0.7, 1.3), range);
    }
  }
  points(): THREE.Points {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute("seed", new THREE.Float32BufferAttribute(this.s, 4));
    g.setAttribute("look", new THREE.Float32BufferAttribute(this.l, 3));
    const o = new THREE.Points(g, material);
    o.frustumCulled = false;
    o.renderOrder = 5;
    return o;
  }
}
