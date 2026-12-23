/** Natural surfaces: grass, soil, terrain, water and clouds.
 * Ordinary lit materials whose colour is worked out per pixel from height, slope and noise, so
 * nothing looks like a flat fill and no image files are needed. Light, shadows and depth stay
 * three.js's own. Everything shares one set of uniforms, updated once a frame. */
import * as THREE from "three";
import { NOISE_N, noiseVolume } from "./noise";
import { PLANET_RADIUS_M, latLonToUnit } from "./sphere";
import { CITY_CENTRE, LEVEL_ANGLE } from "./terrain";

function noiseTexture(): THREE.Data3DTexture {
  const t = new THREE.Data3DTexture(noiseVolume(), NOISE_N, NOISE_N, NOISE_N);
  t.format = THREE.RGBAFormat;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter; // fine detail melts away with distance: no shimmer
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Sea surface, a touch below ground level so it can never show through levelled city ground. */
export const SEA_M = -2;
export const CLOUD_ALT_M = 190;

export const nature = {
  uNoise: { value: null as THREE.Data3DTexture | null },
  uTime: { value: 0 },
  uSun: { value: new THREE.Vector3(0, 1, 0) },
  uSky: { value: new THREE.Color("#a9d6f7") },
  /** 1 near the ground (distance fades into the air), 0 in space. */
  uHaze: { value: 1 },
  uCity: { value: latLonToUnit(CITY_CENTRE.lat, CITY_CENTRE.lon) },
};

/** A colour as a shader literal, in the linear space shaders work in. */
function rgb(hex: string): string {
  const c = new THREE.Color(hex);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
}
const num = (v: number) => v.toFixed(6);

const COMMON = `
  uniform sampler3D uNoise;
  uniform float uTime, uHaze;
  uniform vec3 uSun, uSky, uCity;
  varying vec3 vW; // position in the world
  varying vec3 vUp; // surface normal in the world
  const float R = ${num(PLANET_RADIUS_M)};
  vec4 noiseAt(vec3 p, float metres) { return texture(uNoise, p / metres); }
  float cityMask(vec3 up) { return smoothstep(${num(Math.cos(LEVEL_ANGLE * 1.9))}, ${num(Math.cos(LEVEL_ANGLE * 1.1))}, dot(up, uCity)); }

  vec3 grass(vec3 p) {
    float field = noiseAt(p, 420.0).r;
    float patches = noiseAt(p, 46.0).g;
    float far = length(cameraPosition - p);
    // small patterns give way to large ones with distance, so repeats never show from above
    patches = mix(patches, noiseAt(p, 311.0).b, smoothstep(350.0, 1600.0, far));
    float tufts = mix(noiseAt(p, 7.0).b, 0.5, smoothstep(120.0, 700.0, far));
    float blades = mix(noiseAt(p, 1.3).r, 0.5, smoothstep(30.0, 160.0, far));
    vec3 c = mix(${rgb("#4f8a35")}, ${rgb("#86b84c")}, smoothstep(0.2, 0.8, patches * 0.6 + tufts * 0.4));
    c = mix(c, ${rgb("#a9b85a")}, smoothstep(0.55, 0.95, field) * 0.55); // drier meadow
    return c * (0.72 + 0.56 * blades) * (0.88 + 0.24 * tufts);
  }

  // Thickness of the cloud layer over a direction, 0..1. The layer drifts slowly around the planet.
  float cloudAt(vec3 up, float fine) {
    float a = uTime * 0.0012;
    vec3 p = vec3(up.x * cos(a) + up.z * sin(a), up.y, up.z * cos(a) - up.x * sin(a)) * R;
    vec4 warp = noiseAt(p, 5200.0);
    p += (warp.gba - 0.5) * 520.0;
    float c = warp.r * 0.45 + noiseAt(p, 2300.0).g * 0.55;
    c += (noiseAt(p, 620.0).b - 0.5) * 0.42 * fine + (noiseAt(p, 170.0).r - 0.5) * 0.2 * fine;
    return smoothstep(0.52, 0.8, c) * (1.0 - 0.8 * cityMask(up)); // the city stays in view
  }
  vec3 haze(vec3 c, float dist) {
    return mix(c, uSky, uHaze * (1.0 - exp(-pow(dist / 4800.0, 1.6))));
  }
`;

interface Look {
  /** Changes `diffuseColor` (before lighting). */
  colour: string;
  /** Changes `outgoingLight` (after lighting). */
  after?: string;
  /** Extra declarations for both shaders. */
  varyings?: string;
  vertex?: string;
}

function natural(key: string, look: Look, params: THREE.MeshLambertMaterialParameters = {}): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial(params);
  m.customProgramCacheKey = () => `nature:${key}`;
  m.onBeforeCompile = (s) => {
    nature.uNoise.value ??= noiseTexture();
    Object.assign(s.uniforms, nature);
    const varyings = look.varyings ?? "";
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n varying vec3 vW; varying vec3 vUp; uniform float uTime;\n${varyings}`)
      .replace(
        "#include <project_vertex>",
        `${look.vertex ?? ""}
         #include <project_vertex>
         vW = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vUp = normalize(mat3(modelMatrix) * objectNormal);`,
      );
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${COMMON}\n${varyings.replace(/attribute[^;]*;/g, "")}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${look.colour}`)
      .replace("#include <opaque_fragment>", `${look.after ?? ""}\n#include <opaque_fragment>`);
  };
  return m;
}

const cache = new Map<string, THREE.Material>();
function once<T extends THREE.Material>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key) as T;
}

export const grassMaterial = (tint = "#ffffff") =>
  once(`grass ${tint}`, () => natural("grass", { colour: "diffuseColor.rgb *= grass(vW);" }, { color: tint }));

export const soilMaterial = () =>
  once("soil", () =>
    natural("soil", {
      colour: `
        float clods = noiseAt(vW, 2.2).g, damp = noiseAt(vW, 19.0).r;
        diffuseColor.rgb = mix(${rgb("#8a6242")}, ${rgb("#b98e62")}, damp) * (0.7 + 0.6 * clods);
        diffuseColor.rgb = mix(diffuseColor.rgb, grass(vW), smoothstep(0.66, 0.8, noiseAt(vW, 9.0).b) * 0.8);`,
    }),
  );

/** The land: sand at the shore, meadows and woods, rock on steep and high ground, snow above. */
export const terrainMaterial = () =>
  once("terrain", () =>
    natural("terrain", {
      varyings: "attribute float forest; varying float vForest;",
      vertex: "vForest = forest;",
      colour: `
        float dist = length(vViewPosition);
        vec3 up = normalize(vW);
        float city = cityMask(up);
        float h = length(vW) - R;
        float slope = 1.0 - dot(normalize(vUp), up);
        vec4 big = noiseAt(vW, 640.0);
        vec4 mid = mix(noiseAt(vW, 95.0), noiseAt(vW, 1130.0).gbra, smoothstep(900.0, 4000.0, dist));
        vec4 small = mix(noiseAt(vW, 11.0), vec4(0.5), smoothstep(150.0, 900.0, dist));
        vec3 c = grass(vW);
        // woods seen from afar: dark, uneven crowns
        vec3 crowns = mix(${rgb("#1f4a22")}, ${rgb("#4a7a33")}, small.g * 0.6 + mid.b * 0.4);
        c = mix(c, crowns, smoothstep(0.25, 0.75, vForest + (mid.g - 0.5) * 0.5) * mix(0.55, 0.9, smoothstep(300.0, 1500.0, dist)));
        if (city < 0.999) {
        // warm dry belts either side of the equator, as on Earth
        float dry = smoothstep(0.5, 0.72, noiseAt(vW, 2900.0).g + 0.12 - abs(abs(up.y) - 0.38) * 0.9) * (1.0 - city);
        c = mix(c, mix(${rgb("#c9a566")}, ${rgb("#e0c58c")}, mid.r) * (0.85 + 0.3 * small.r), dry * 0.85);
        float rocky = max(smoothstep(62.0, 98.0, h + (big.r - 0.5) * 60.0), smoothstep(0.05, 0.14, slope + (mid.r - 0.5) * 0.06));
        vec3 rock = mix(${rgb("#6b6258")}, ${rgb("#a39786")}, mid.g * 0.5 + small.r * 0.5) * (0.75 + 0.5 * mix(noiseAt(vW * vec3(1.0, 3.0, 1.0), 60.0).b, 0.5, smoothstep(600.0, 3000.0, dist)));
        c = mix(c, rock, rocky * (1.0 - city));
        float snow = smoothstep(92.0, 112.0, h + (big.g - 0.5) * 50.0 - slope * 90.0);
        snow = max(snow, smoothstep(0.88, 0.94, abs(up.y) + (big.b - 0.5) * 0.12));
        c = mix(c, ${rgb("#f4f8fc")} * (0.92 + 0.12 * mid.r), snow * (1.0 - city));
        float sand = 1.0 - smoothstep(1.5, 5.5, h + (mid.r - 0.5) * 5.0);
        c = mix(c, mix(${rgb("#d9c08a")}, ${rgb("#efe0b4")}, small.g), sand * (1.0 - city) * (1.0 - snow));
        }
        c *= 1.0 - 0.35 * cloudAt(up, 0.0); // cloud shadows drift over the land
        diffuseColor.rgb = c;`,
      after: "outgoingLight = haze(outgoingLight, length(vViewPosition));",
    }),
  );

const WATER_LIGHT = `
  vec3 V = normalize(cameraPosition - vW);
  float facing = max(dot(V, wave), 0.0);
  float fresnel = 0.03 + 0.97 * pow(1.0 - facing, 5.0);
  float day = smoothstep(-0.1, 0.25, dot(up, uSun));
  float glint = pow(max(dot(reflect(-uSun, wave), V), 0.0), shine);
  outgoingLight = mix(outgoingLight, uSky * (0.25 + 0.75 * day), fresnel * 0.75);
  outgoingLight += vec3(1.0, 0.95, 0.82) * glint * day * strength;
`;

/** The sea: clear and turquoise over the shallows, deep blue further out, foam along the shore. */
export const oceanMaterial = () =>
  once("ocean", () =>
    natural(
      "ocean",
      {
        varyings: "attribute float depth; varying float vDepth;",
        vertex: "vDepth = depth;",
        colour: `
          float dist = length(vViewPosition);
          vec3 up = normalize(vW);
          vec3 drift = vec3(uTime * 1.3, uTime * 0.7, -uTime);
          vec3 ripple = noiseAt(vW + drift, 34.0).rgb + noiseAt(vW - drift * 1.7, 13.0).gbr - 1.0;
          vec3 swell = noiseAt(vW + drift * 2.0, 260.0).brg - 0.5;
          vec3 wave = normalize(up + ripple * 0.10 * (1.0 - smoothstep(200.0, 2500.0, dist)) + swell * mix(0.10, 0.025, smoothstep(500.0, 4000.0, dist)));
          float deep = smoothstep(1.0, 55.0, vDepth + (noiseAt(vW, 700.0).r - 0.5) * 16.0);
          vec3 c = mix(${rgb("#3fb6b4")}, ${rgb("#1f74a8")}, smoothstep(0.0, 0.35, deep));
          c = mix(c, ${rgb("#0d3f73")}, smoothstep(0.3, 1.0, deep));
          float foamLine = vDepth - 1.4 * (0.5 + 0.5 * sin(uTime * 0.7 + noiseAt(vW, 160.0).g * 12.0));
          float foam = (1.0 - smoothstep(0.2, 3.2, foamLine)) * smoothstep(0.38, 0.62, noiseAt(vW + drift * 0.4, 17.0).g);
          c = mix(c, vec3(0.93, 0.97, 1.0), foam * 0.85);
          c *= 1.0 - 0.3 * cloudAt(up, 0.0);
          diffuseColor.rgb = c;
          diffuseColor.a = max(mix(0.62, 0.98, smoothstep(0.0, 16.0, vDepth)), foam);`,
        after: `
          float shine = mix(220.0, 24.0, smoothstep(300.0, 5000.0, dist));
          float strength = mix(0.9, 0.3, smoothstep(300.0, 5000.0, dist));
          ${WATER_LIGHT}
          outgoingLight = haze(outgoingLight, dist);`,
      },
      { transparent: true },
    ),
  );

/** Ponds and fountain basins. */
export const pondMaterial = () =>
  once("pond", () =>
    natural(
      "pond",
      {
        colour: `
          vec3 up = normalize(vUp);
          vec3 drift = vec3(uTime * 0.22, uTime * 0.13, -uTime * 0.17);
          vec3 wave = normalize(up + (noiseAt(vW + drift, 5.0).rgb + noiseAt(vW - drift, 2.1).gbr - 1.0) * 0.16);
          diffuseColor.rgb = mix(${rgb("#2f8fa8")}, ${rgb("#63bfc6")}, noiseAt(vW + drift, 6.0).r);`,
        after: `float shine = 160.0, strength = 0.9; ${WATER_LIGHT}`,
      },
    ),
  );

export const cloudMaterial = () =>
  once("clouds", () =>
    natural(
      "clouds",
      {
        colour: `
          float dist = length(vViewPosition);
          vec3 up = normalize(vW);
          // seen edge-on the thin layer would show as streaks around the globe: let it fade there,
          // and from space hide the far side of the layer
          float facingUs = dot(normalize(cameraPosition - vW), up);
          float inSpace = smoothstep(R + 260.0, R + 700.0, length(cameraPosition));
          float edge = smoothstep(0.02, 0.35, mix(abs(facingUs), facingUs, inSpace));
          float thick = edge > 0.0 ? cloudAt(up, 1.0) : 0.0;
          if (thick < 0.01) discard;
          float towardSun = cloudAt(normalize(up + uSun * 0.012), 1.0);
          // clear a hole around the camera while it passes through the layer
          diffuseColor.a = smoothstep(0.0, 0.75, thick) * 0.94 * edge * smoothstep(250.0, 1100.0, dist);`,
        after: `
          float day = smoothstep(-0.15, 0.3, dot(up, uSun));
          vec3 lit = mix(${rgb("#ffffff")}, ${rgb("#b9c6d8")}, clamp(towardSun * 1.1 - thick * 0.35, 0.0, 0.8));
          outgoingLight = lit * (0.12 + 0.9 * day);`,
      },
      { transparent: true, depthWrite: false, side: THREE.DoubleSide },
    ),
  );

/** Grass blades: rooted at y = 0, bending in the wind at the tip. */
export const bladeMaterial = () =>
  once("blades", () =>
    natural(
      "blades",
      {
        varyings: "varying float vTip;",
        vertex: `
          vTip = clamp(position.y / 0.42, 0.0, 1.0);
          vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float gust = sin(uTime * 1.6 + root.x * 0.35 + root.z * 0.27) + 0.4 * sin(uTime * 4.1 + root.x * 1.7);
          transformed.xz += vec2(0.07, 0.045) * gust * vTip * vTip;`,
        colour: "diffuseColor.rgb *= grass(vW) * mix(0.8, 1.45, vTip);",
      },
      { side: THREE.DoubleSide },
    ),
  );
