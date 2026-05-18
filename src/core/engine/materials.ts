import * as THREE from 'three';
import { createBrickTexture, createAsphaltTexture, createPavementTexture } from '../../materials/procedural';
import { WALL_COLORS } from '../constants';
import type { FakeCityEngine } from '../FakeCityEngine';

export function getWallMat(engine: FakeCityEngine, type: string): THREE.MeshStandardMaterial {
  const key = `wall_${type}`;
  if (!engine.materialCache[key]) {
    const conf = WALL_COLORS[type] || WALL_COLORS.brick;
    const tex = createBrickTexture({
      colorA: conf.colorA,
      colorB: conf.colorB,
      lineColor: conf.lineColor,
      anisotropy: engine.renderer?.capabilities.getMaxAnisotropy() || 1,
    });
    engine.textureCache[key] = tex;
    engine.materialCache[key] = new THREE.MeshStandardMaterial({ map: tex, color: 0xffffff, metalness: 0.0, roughness: 0.95 });
  }
  return engine.materialCache[key] as THREE.MeshStandardMaterial;
}

export function getRoadMat(engine: FakeCityEngine): THREE.MeshStandardMaterial {
  const key = 'road_asphalt';
  if (!engine.materialCache[key]) {
    const tex = createAsphaltTexture({ anisotropy: engine.renderer?.capabilities.getMaxAnisotropy() || 1 });
    engine.textureCache[key] = tex;
    engine.materialCache[key] = new THREE.MeshStandardMaterial({
      map: tex, color: 0xffffff, metalness: 0.0, roughness: 1.0,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
  }
  return engine.materialCache[key] as THREE.MeshStandardMaterial;
}

export function getSidewalkMat(engine: FakeCityEngine): THREE.MeshStandardMaterial {
  const key = 'sidewalk_pavement';
  if (!engine.materialCache[key]) {
    const tex = createPavementTexture({ anisotropy: engine.renderer?.capabilities.getMaxAnisotropy() || 1 });
    engine.textureCache[key] = tex;
    engine.materialCache[key] = new THREE.MeshStandardMaterial({
      map: tex, color: 0xffffff, metalness: 0.0, roughness: 0.95,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
  }
  return engine.materialCache[key] as THREE.MeshStandardMaterial;
}

export function getLaneLineMat(engine: FakeCityEngine): THREE.MeshBasicMaterial {
  const key = 'lane_line';
  if (!engine.materialCache[key]) {
    engine.materialCache[key] = new THREE.MeshBasicMaterial({
      color: 0xffffff, side: THREE.DoubleSide, depthWrite: true,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
  }
  return engine.materialCache[key] as THREE.MeshBasicMaterial;
}

// 创建立体发光墙材质（科技蓝呼吸轮廓使用）
export function createGlowWallMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0x0088aa) },
      uGlowColor: { value: new THREE.Color(0x00aacc) },
      uOpacity: { value: 0.6 },
      uMaxHeight: { value: 50.0 },
    },
    vertexShader: `
      attribute float lineDistance;
      attribute float vertexHeight;
      varying float vLineDistance;
      varying float vHeight;
      varying float vNormalizedHeight;
      uniform float uTime;
      uniform float uMaxHeight;
      void main() {
        vLineDistance = lineDistance;
        vHeight = vertexHeight;
        float breathe = 0.6 + 0.4 * sin(uTime * 2.0);
        float animatedHeight = vertexHeight * breathe;
        vNormalizedHeight = animatedHeight / (uMaxHeight * breathe);
        vec3 pos = position;
        pos.z = animatedHeight;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uGlowColor;
      uniform float uOpacity;
      varying float vLineDistance;
      varying float vHeight;
      varying float vNormalizedHeight;
      void main() {
        float heightFade = 1.0 - vNormalizedHeight * 0.9;
        float flow = fract(vLineDistance * 0.015 - uTime * 1.0);
        float flowGlow = smoothstep(0.0, 0.2, flow) * smoothstep(0.5, 0.2, flow);
        float scanWave = fract(vNormalizedHeight * 2.0 - uTime * 0.6);
        float scanGlow = smoothstep(0.0, 0.15, scanWave) * smoothstep(0.3, 0.15, scanWave);
        float edgeGlow = pow(1.0 - vNormalizedHeight, 2.0) * 0.25;
        vec3 finalColor = mix(uColor, uGlowColor, flowGlow * 0.4 + scanGlow * 0.3);
        finalColor += uGlowColor * edgeGlow * 0.5;
        float alpha = uOpacity * heightFade * (0.25 + flowGlow * 0.25 + scanGlow * 0.15 + edgeGlow);
        gl_FragColor = vec4(finalColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}
