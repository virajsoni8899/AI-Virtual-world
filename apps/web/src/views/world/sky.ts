/** Sky, clouds and the sun. */
import * as THREE from "three";
import { T } from "./build";
import { R, SPOTS, frameAt } from "./globe";
import { GLSL, U, toon } from "./look";
import { Rng, TAU } from "./maths";

export interface Sky {
  /** Clouds near the ground, seen from close by. */
  puffs: THREE.Object3D;
  /** The layer of cloud around the whole planet, seen from high up. */
  shell: THREE.Object3D;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
}

export function buildSky(scene: THREE.Object3D): Sky {
  const rng = new Rng(74754487);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(4000, 32, 20),
    new THREE.ShaderMaterial({
      uniforms: U,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      vertexShader:
        "varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);}",
      fragmentShader: `varying vec3 d;${GLSL}
  void main(){vec3 v=normalize(d),up=normalize(cameraPosition);float q=${R}./length(cameraPosition),y=dot(v,up)+sqrt(max(0.,1.-q*q)),s=dot(up,uSun),sd=max(dot(v,uSun),0.);
  float day=smoothstep(-.16,.25,s),dusk=exp(-pow((s-.02)*5.,2.));
  vec3 c=mix(vec3(.74,.89,.96),vec3(.13,.42,.80),smoothstep(0.,.55,y));vec3 n=mix(vec3(.10,.14,.32),vec3(.015,.025,.09),smoothstep(0.,.6,y));vec3 k=mix(vec3(1.,.56,.36),vec3(.28,.24,.55),smoothstep(0.,.42,y));k=mix(k,vec3(.96,.45,.55),smoothstep(.02,.2,y)*smoothstep(.5,.15,y)*.6);
  c=mix(n,c,day);c=mix(c,k,dusk*.85);float cl=smoothstep(.52,.72,n3(vec3(v.xz*3./(y+.22),uT*.012))*.6+n3(vec3(v.xz*8./(y+.22),uT*.02+4.))*.4)*smoothstep(.03,.2,y);c=mix(c,mix(vec3(.16,.19,.36),mix(vec3(1.),vec3(1.,.70,.62),dusk),day),cl*.65);
  vec3 g=floor(v*150.);float st=step(.9965,h3(g))*smoothstep(.55,.1,length(fract(v*150.)-.5))*(.5+h3(g+3.));
  vec3 sp=vec3(.012,.018,.05)+vec3(.05,.03,.10)*n3(v*3.)+st;sp+=vec3(.25,.60,1.)*exp(-max(y,0.)*60.)*smoothstep(-.35,.35,dot(normalize(cameraPosition+v*dot(-cameraPosition,v)),uSun))*.75;
  c+=st*(1.-day)*.8*(1.-cl);c=mix(sp,c,uAir);c+=vec3(1.,.80,.5)*(pow(sd,14.)*.25*uAir+smoothstep(.9988,.9993,sd)+pow(sd,220.)*.5);gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`,
    }),
  );
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(R + 95, 96, 64),
    new THREE.ShaderMaterial({
      uniforms: U,
      transparent: true,
      depthWrite: false,
      vertexShader: "varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}",
      fragmentShader: `varying vec3 p;${GLSL}
  float f(vec3 q){return n3(q)*.5+n3(q*2.1+3.)*.27+n3(q*4.3-7.)*.15+n3(q*9.)*.08;}
  void main(){float a=uT*.004;vec3 q=vec3(p.x*cos(a)+p.z*sin(a),p.y*1.5,p.z*cos(a)-p.x*sin(a))*.0052;q+=n3(q*.7)*1.3;float d=f(q),e=n3(q+uSun*.16)*.5+n3((q+uSun*.16)*2.1+3.)*.27+.115;float k=smoothstep(.54,.62,d);vec3 v=normalize(cameraPosition-p),up=normalize(p);
  float rim=pow(1.-max(dot(v,up),0.),3.);vec3 c=mix(vec3(.72,.80,.93),vec3(1.),smoothstep(-.02,.07,d-e+.03));c=shade(c,p);vec3 at=vec3(.32,.66,1.)*dayAt(p);float al=k*.86;gl_FragColor=vec4(mix(c,at,rim*(1.-al*.6)),max(al,rim*.8*dayAt(p)))*vec4(1.,1.,1.,smoothstep(330.,900.,uAlt));
  #include <colorspace_fragment>
}`,
    }),
  );
  const puffs = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 2),
      toon({ vertexColors: false, color: "#ffffff", emissive: "#aab6dc", emissiveIntensity: 0.35 }),
      330,
    ),
    puffM: THREE.Matrix4[] = [];
  for (let i = 0; i < 66; i++) {
    const p = SPOTS[i % 6],
      a = rng.range(0, TAU),
      r = rng.range(225, 400),
      y = rng.range(75, 125),
      m = frameAt(p, Math.cos(a) * r, Math.sin(a) * r, y).multiply(T(0, 0, 0, rng.range(0, 6)));
    for (let j = 0; j < 5; j++) {
      const s = rng.range(7, 13) * (1 - Math.abs(j - 2) * 0.2);
      puffM.push(
        m.clone().multiply(T((j - 2) * 10, rng.range(-1, 2) + s * 0.3, rng.range(-4, 4), 0, [s * 1.3, s * 0.72, s])),
      );
    }
  }
  puffM.forEach((m, i) => puffs.setMatrixAt(i, m));
  puffs.frustumCulled = false;
  const sun = new THREE.DirectionalLight("#fff0d4", 2.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.5;
  const hemi = new THREE.HemisphereLight("#d6e9ff", "#8f86b4", 1.75);
  scene.add(sky, shell, puffs, sun, sun.target, hemi);
  return { puffs, shell, sun, hemi };
}
