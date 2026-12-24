/** Sky, sun, moon, stars and clouds, all drawn from the light of the hour. */
import * as THREE from "three";
import { T } from "./build";
import { R, SPOTS, frameAt } from "./globe";
import { GLSL, U, WIND } from "./look";
import { Rng, TAU } from "./maths";

export interface Sky {
  /** Clouds near the ground, seen from close by. */
  puffs: THREE.Object3D;
  /** The layer of cloud around the whole planet, seen from high up. */
  shell: THREE.Object3D;
  rays: THREE.Object3D;
}

const dome = new THREE.ShaderMaterial({
  uniforms: U,
  side: THREE.BackSide,
  depthWrite: false,
  vertexShader:
    "varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);gl_Position.z=gl_Position.w*.999999;}",
  fragmentShader: `varying vec3 d;${GLSL}
  float starry(vec3 v,float size,float few){vec3 g=floor(v*size),f=fract(v*size)-.5;float r=h3(g);return step(few,r)*smoothstep(.42,.05,length(f))*(.35+.65*h3(g+3.))*(.75+.25*sin(uT*(1.5+r*40.)+r*900.));}
  void main(){vec3 v=normalize(d),up=normalize(cameraPosition);float q=${R}./length(cameraPosition),dip=sqrt(max(0.,1.-q*q)),y=dot(v,up)+dip;
  vec3 vv=normalize(v+up*dip);float sd=max(dot(v,uSun),0.),sunUp=smoothstep(-.12,.02,dot(up,uSun));
  vec3 c=skyAt(vv,up);
  float stars=starry(v,170.,.9972)+starry(v,90.,.9985)*1.5;float band=smoothstep(.30,0.,abs(dot(v,normalize(vec3(.4,.55,-.73)))+n3(v*5.)*.12-.06));
  vec3 night=(vec3(.8,.88,1.)*stars+vec3(.10,.10,.19)*band*(.3+n3(v*9.)*.9)*.55);
  float cl=0.;if(uAir>.01&&y>.015){vec2 k=v.xz*2.6/(y+.24);vec2 dr=vec2(uT*.006,uT*.003);float a=texture2D(uDetail,k*.055+dr).g,b=texture2D(uDetail,k*.17-dr*1.4).g,e=texture2D(uDetail,k*.5+dr).r;
   float n=a*.55+b*.30+e*.15;cl=smoothstep(.50,.70,n)*smoothstep(.02,.22,y);float thick=smoothstep(.55,.80,n);
   vec3 cc=mix(uCloud,uShade,thick*.75);cc+=uGlow*pow(sd,6.)*(1.-thick)*.5;c+=night*uStars*(1.-cl);c=mix(c,cc,cl*.78);}else c+=night*uStars;
  float low=smoothstep(-.02,.02,y);
  c+=low*sunUp*(1.-cl*.8)*(uGlow*(pow(sd,24.)*.35+pow(sd,260.)*.8)+vec3(1.,.86,.62)*smoothstep(.99905,.99935,sd)*3.);
  float md=dot(v,uMoon);vec3 mt=v-uMoon*md;float disc=smoothstep(.99885,.99905,md);
  float craters=.80+.30*texture2D(uDetail,mt.xy*9.+.3).g-.22*smoothstep(.5,.7,texture2D(uDetail,mt.yx*5.).g);
  float moonOn=low*max(uStars,.0)*(1.-cl*.7);c=mix(c,vec3(1.,.98,.90)*craters*1.25,disc*moonOn);c+=vec3(.42,.52,.80)*(pow(max(md,0.),900.)*.5+pow(max(md,0.),60.)*.10)*moonOn;
  vec3 sp=vec3(.006,.009,.026)+vec3(.022,.012,.045)*n3(v*3.)+night+vec3(.25,.60,1.)*exp(-max(y,0.)*60.)*smoothstep(-.35,.35,dot(normalize(cameraPosition+v*dot(-cameraPosition,v)),uSun))*.65;
  sp+=vec3(1.,.9,.7)*(smoothstep(.9988,.9993,sd)*4.+pow(sd,220.)*.6);
  gl_FragColor=vec4(mix(sp,c,uAir),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
});

const shellMat = new THREE.ShaderMaterial({
  uniforms: U,
  transparent: true,
  depthWrite: false,
  vertexShader: "varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}",
  fragmentShader: `varying vec3 p;${GLSL}
  float f(vec3 q){return n3(q)*.52+n3(q*2.1+3.)*.28+n3(q*4.3-7.)*.20;}
  void main(){float a=uT*.004;vec3 q=vec3(p.x*cos(a)+p.z*sin(a),p.y*1.5,p.z*cos(a)-p.x*sin(a))*.0052;q+=n3(q*.7)*1.3;float d=f(q)+(tri(q*.6,normalize(p)).r-.5)*.07,e=n3(q+uSun*.16)*.52+n3((q+uSun*.16)*2.1+3.)*.28+.10;float k=smoothstep(.53,.63,d);
  vec3 v=normalize(cameraPosition-p),up=normalize(p);float rim=pow(1.-max(dot(v,up),0.),3.),day=dayAt(p);
  vec3 c=mix(vec3(.50,.60,.78),vec3(1.),smoothstep(-.02,.07,d-e+.03));c=planet(c,p);vec3 at=vec3(.18,.50,1.)*day;float al=k*.86;
  gl_FragColor=vec4(mix(c,at,rim*(1.-al*.6)),max(al,rim*.8*day)*smoothstep(330.,900.,uAlt));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
});

/** Billowing clouds with a lit side, a shaded base and soft edges. */
const puffMat = new THREE.ShaderMaterial({
  uniforms: U,
  transparent: true,
  depthWrite: false,
  vertexShader: `varying vec3 p,n;varying float b;${GLSL}${WIND}
  void main(){vec3 q=position;vec4 w=instanceMatrix*vec4(q,1.);n=normalize(mat3(instanceMatrix)*normal);w.xyz+=n*(n3(w.xyz*.16+uT*.03)-.5)*5.;b=q.y;w.xyz+=wind(vec3(w.x*.02))*3.;p=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
  fragmentShader: `varying vec3 p,n;varying float b;${GLSL}
  void main(){vec3 N=normalize(n),v=normalize(cameraPosition-p);float t=tri(p*.035,N).g;float s=smoothstep(-.5,.9,dot(N,uLit)+b*.35+(t-.5)*.9);
  vec3 c=mix(uShade,uCloud,s);c+=uGlow*pow(max(dot(-v,uSun),0.),5.)*.35;float e=smoothstep(.05,.95,abs(dot(N,v))+(t-.5)*.6);
  gl_FragColor=vec4(air(c,p),e*.8);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
});

/** Shafts of light that fall between trees and houses when the sun is low. */
const rayMat = new THREE.ShaderMaterial({
  uniforms: U,
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  vertexShader: `attribute vec4 spot;varying vec2 u;varying float a;${GLSL}
  void main(){u=uv;vec3 up=normalize(spot.xyz),v=spot.xyz-cameraPosition;float far=length(v);
  a=uRays*smoothstep(330.,150.,far)*smoothstep(18.,45.,far)*(.45+.55*pow(max(dot(v/far,uSun),0.),2.))*(.65+.35*sin(uT*.13+spot.w*7.));
  vec3 axis=normalize(uSun+up*.35),side=normalize(cross(axis,v));float w=3.5+5.*fract(spot.w*3.7);w*=.62;
  vec3 p=spot.xyz+axis*uv.y*62.+side*(uv.x-.5)*w*(1.4-.5*uv.y);gl_Position=a<.01?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(p,1.);}`,
  fragmentShader: `varying vec2 u;varying float a;${GLSL}
  void main(){float e=sin(u.x*3.1416);e*=e*(.7+.3*texture2D(uDetail,vec2(u.x*.35+a,uT*.004)).a);gl_FragColor=vec4(uGlow*uLight*.013*a*e*smoothstep(0.,.22,u.y)*smoothstep(1.,.35,u.y),1.);
  #include <colorspace_fragment>
}`,
});
function buildRays(rng: Rng): THREE.Object3D {
  const g = new THREE.InstancedBufferGeometry();
  const plane = new THREE.PlaneGeometry(1, 1);
  g.index = plane.index;
  g.setAttribute("position", plane.attributes.position);
  g.setAttribute("uv", plane.attributes.uv);
  const spots: number[] = [];
  for (const p of SPOTS)
    for (let i = 0; i < 16; i++) {
      const m = frameAt(p, rng.range(-85, 85), rng.range(-85, 85), p.id === "isles" ? 40 : 3);
      spots.push(m.elements[12], m.elements[13], m.elements[14], rng.next());
    }
  g.setAttribute("spot", new THREE.InstancedBufferAttribute(new Float32Array(spots), 4));
  const o = new THREE.Mesh(g, rayMat);
  o.frustumCulled = false;
  o.renderOrder = 6;
  return o;
}

export function buildSky(scene: THREE.Object3D): Sky {
  const rng = new Rng(74754487);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 20), dome);
  sky.renderOrder = 10; // after everything solid, so that hidden sky costs nothing
  sky.frustumCulled = false;
  const shell = new THREE.Mesh(new THREE.SphereGeometry(R + 95, 96, 64), shellMat);
  shell.renderOrder = 4;
  const all: THREE.Matrix4[] = [];
  for (let i = 0; i < 66; i++) {
    const a = rng.range(0, TAU);
    const r = rng.range(225, 400);
    const y = rng.range(75, 125);
    const m = frameAt(SPOTS[i % 6], Math.cos(a) * r, Math.sin(a) * r, y).multiply(T(0, 0, 0, rng.range(0, 6)));
    for (let j = 0; j < 5; j++) {
      const s = rng.range(7, 13) * (1 - Math.abs(j - 2) * 0.2);
      const at = T((j - 2) * 10, rng.range(-1, 2) + s * 0.3, rng.range(-4, 4), 0, [s * 1.3, s * 0.72, s]);
      all.push(m.clone().multiply(at));
    }
  }
  const puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), puffMat, all.length);
  all.forEach((m, i) => puffs.setMatrixAt(i, m));
  puffs.frustumCulled = false;
  puffs.renderOrder = 3;
  const rays = buildRays(rng);
  scene.add(sky, shell, puffs, rays);
  return { puffs, shell, rays };
}
