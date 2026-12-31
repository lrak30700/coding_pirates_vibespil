/** Generated colour, normal and roughness maps for every surface kind in Neon Coast Nights. */
import * as THREE from "three";
import { dataTexture, surface } from "./night-graphics";
import { createNoise, fbm, smoothstep } from "./night-noise";

export type SurfaceMaps = {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
};

function maps(
  size: number,
  strength: number,
  texel: Parameters<typeof surface>[2],
  repeat: [number, number] = [1, 1],
): SurfaceMaps {
  const { map, normalMap, roughnessMap, emissiveMap } = surface(size, strength, texel);
  emissiveMap.dispose();
  for (const texture of [map, normalMap, roughnessMap]) texture.repeat.set(...repeat);
  return { map, normalMap, roughnessMap };
}

const grey = (value: number): [number, number, number] => [value, value, value];

export function createSurfaces() {
  const noise = createNoise(131);
  return {
    /** Rippled, speckled beach sand. */
    sand: maps(256, 2.4, (u, v) => {
      const grain = fbm(noise, u * 96, v * 96, 2, 96);
      const ripple = Math.sin((u * 9 + fbm(noise, u * 4, v * 4, 3, 4) * 7) * Math.PI * 2) * 0.5;
      const shade = 0.72 + grain * 0.45 + ripple * 0.025;
      return {
        color: [190 * shade, 146 * shade, 122 * shade],
        rough: 0.72 + grain * 0.28,
        height: ripple * 0.12 + grain * 0.6,
      };
    }),
    concrete: maps(256, 1.6, (u, v) => {
      const grain = fbm(noise, u * 64, v * 64, 3, 64);
      const stain = fbm(noise, u * 4 + 17, v * 4, 4, 4);
      return {
        color: grey(105 + grain * 80 + stain * 60),
        rough: 0.55 + grain * 0.4,
        height: grain + stain * 0.4,
      };
    }),
    gravel: maps(256, 3, (u, v) => {
      const stone = fbm(noise, u * 40, v * 40, 2, 40);
      return {
        color: grey(30 + stone * stone * 190),
        rough: 0.6 + stone * 0.4,
        height: stone * 1.4,
      };
    }),
    grass: maps(256, 3, (u, v) => {
      const blade = fbm(noise, u * 90, v * 30, 2, 0);
      const patch = fbm(noise, u * 6, v * 6, 3, 6);
      return {
        color: [30 + patch * 40, 70 + blade * 90, 48 + patch * 34],
        rough: 0.6 + blade * 0.3,
        height: blade,
      };
    }),
    /** Ringed palm bark. */
    bark: maps(
      128,
      4,
      (u, v) => {
        const grain = fbm(noise, u * 24, v * 24, 3, 24);
        const ring = smoothstep(0, 0.35, (v * 4) % 1);
        const shade = 0.45 + ring * 0.4 + grain * 0.4;
        return {
          color: [122 * shade, 92 * shade, 86 * shade],
          rough: 0.7 + grain * 0.3,
          height: ring + grain * 0.7,
        };
      },
      [2, 4],
    ),
    /** Midrib and side veins, for fronds and bushes. */
    leaf: maps(128, 3, (u, v) => {
      const rib = 1 - smoothstep(0, 0.07, Math.abs(u - 0.5));
      const vein = Math.abs(((v * 14 + Math.abs(u - 0.5) * 9) % 1) - 0.5) * 2;
      const shade = 0.7 + vein * 0.3 + rib * 0.3;
      return {
        color: [120 * shade, 210 * shade, 150 * shade],
        rough: 0.4 + vein * 0.3,
        height: rib + vein * 0.5,
      };
    }),
    /** Woven cloth for pedestrians and the organiser. */
    fabric: maps(
      64,
      1.6,
      (u, v) => {
        const weave = Math.sin(u * Math.PI * 32) * Math.sin(v * Math.PI * 32);
        const grain = noise(u * 32, v * 32);
        return {
          color: grey(200 + grain * 55),
          rough: 0.75 + grain * 0.25,
          height: weave * 0.5 + grain * 0.3,
        };
      },
      [4, 3],
    ),
    /** Directional tyre tread. u runs around the tyre. */
    tread: maps(
      128,
      5,
      (u, v) => {
        const groove =
          Math.abs(v - 0.5) < 0.035 || Math.abs(v - 0.28) < 0.02 || Math.abs(v - 0.72) < 0.02;
        const block = (u * 4 + Math.abs(v - 0.5) * 1.6) % 1 > 0.22;
        const raised = !groove && block ? 1 : 0;
        const grain = noise(u * 64, v * 64);
        return {
          color: grey(raised ? 34 + grain * 16 : 8),
          rough: 0.82 + grain * 0.18,
          height: raised + grain * 0.2,
        };
      },
      [6, 1],
    ),
    /** Metallic paint flakes; colour stays white so the paint tints it. */
    flake: maps(
      256,
      0.55,
      (u, v) => {
        const flake = noise(u * 256, v * 256);
        const peel = fbm(noise, u * 12, v * 12, 3, 12);
        return {
          color: grey(225 + flake * 30),
          rough: 0.55 + flake * 0.45,
          height: flake * 0.8 + peel,
        };
      },
      [0.6, 0.6],
    ),
    /** Brushed metal for rims, poles, railings and roof plant. */
    metal: maps(128, 0.8, (u, v) => {
      const streak = fbm(noise, u * 4, v * 96, 3, 0);
      return { color: grey(185 + streak * 70), rough: 0.45 + streak * 0.55, height: streak };
    }),
    rock: maps(
      256,
      6,
      (u, v) => {
        const ridge = 1 - Math.abs(fbm(noise, u * 8, v * 8, 5, 8) - 0.5) * 2;
        return {
          color: grey(110 + ridge * 130),
          rough: 0.75 + ridge * 0.25,
          height: ridge * ridge * 2,
        };
      },
      [5, 2],
    ),
  };
}
export type Surfaces = ReturnType<typeof createSurfaces>;

/** White square texture whose alpha follows `alpha`; used for decals and glows. */
export function maskTexture(size: number, alpha: (u: number, v: number) => number) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      data.set(
        [255, 255, 255, 255 * alpha((x + 0.5) / size, (y + 0.5) / size)],
        (y * size + x) * 4,
      );
  const texture = dataTexture(data, size);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}
