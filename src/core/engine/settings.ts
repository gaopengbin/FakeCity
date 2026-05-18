import * as THREE from 'three';
import { RENDER_PRESETS } from './presets';
import type { FakeCityEngine } from '../FakeCityEngine';
import type { RenderSettings } from './types';
import type { SkyBoxScene } from '../DayNightSkyBox';

export function setRenderSettings(engine: FakeCityEngine, partial: Partial<RenderSettings>) {
  engine.renderSettings = { ...engine.renderSettings, ...partial };
  if (!engine.renderer || !engine.threeScene) return;
  engine.renderer.toneMappingExposure = engine.renderSettings.exposure;

  // 雾效
  if (engine.renderSettings.fog.enabled) {
    if (!engine.threeScene.fog) {
      engine.threeScene.fog = new THREE.FogExp2(engine.renderSettings.fog.color, engine.renderSettings.fog.density);
    } else if ('density' in engine.threeScene.fog) {
      (engine.threeScene.fog as THREE.FogExp2).density = engine.renderSettings.fog.density;
      (engine.threeScene.fog as THREE.FogExp2).color.setHex(engine.renderSettings.fog.color);
    }
  } else {
    engine.threeScene.fog = null;
  }

  engine.renderer.shadowMap.enabled = engine.renderSettings.shadows;

  if (engine.bloomPass) {
    engine.bloomPass.enabled = engine.renderSettings.bloom.enabled;
    engine.bloomPass.strength = engine.renderSettings.bloom.strength;
    engine.bloomPass.threshold = engine.renderSettings.bloom.threshold;
    engine.bloomPass.radius = engine.renderSettings.bloom.radius;
  }
  if (engine.ssaoPass) {
    engine.ssaoPass.enabled = engine.renderSettings.ssao.enabled;
    engine.ssaoPass.kernelRadius = engine.renderSettings.ssao.kernelRadius;
    engine.ssaoPass.minDistance = engine.renderSettings.ssao.minDistance;
    engine.ssaoPass.maxDistance = engine.renderSettings.ssao.maxDistance;
  }
}

export function applyPreset(engine: FakeCityEngine, presetId: string) {
  const preset = RENDER_PRESETS[presetId];
  if (!preset) return;
  engine.currentPreset = presetId;
  engine.renderSettings = JSON.parse(JSON.stringify(preset.settings));
  setRenderSettings(engine, engine.renderSettings);
  engine.onStatusChange?.(`渲染预设: ${preset.label}`);
}

export function getPresets() {
  return Object.entries(RENDER_PRESETS).map(([id, preset]) => ({
    id,
    ...preset,
  }));
}

export function setTimeOfDay(engine: FakeCityEngine, hour: number) {
  engine.timeOfDay = hour;
  engine.dayNightSkyBox?.setHour(hour);

  if (!engine.sky) return;

  const phi = THREE.MathUtils.degToRad(90 - ((hour - 6) / 12) * 180);
  const theta = THREE.MathUtils.degToRad(180);

  engine.sunPosition.setFromSphericalCoords(1, phi, theta);
  engine.sky.material.uniforms['sunPosition'].value.copy(engine.sunPosition);

  const sunHeight = Math.sin(Math.PI / 2 - phi);

  let dirLight: THREE.DirectionalLight | null = null;
  let ambient: THREE.AmbientLight | null = null;
  engine.threeScene?.traverse((obj) => {
    if (obj instanceof THREE.DirectionalLight) dirLight = obj;
    if (obj instanceof THREE.AmbientLight) ambient = obj;
  });

  if (dirLight) {
    const intensity = Math.max(0, sunHeight) * 2.0;
    (dirLight as THREE.DirectionalLight).intensity = intensity;

    if (sunHeight > 0) {
      const warmth = 1 - Math.pow(sunHeight, 0.5);
      const r = 1;
      const g = 1 - warmth * 0.3;
      const b = 1 - warmth * 0.5;
      (dirLight as THREE.DirectionalLight).color.setRGB(r, g, b);
    }
  }

  if (ambient) {
    if (sunHeight < 0) {
      (ambient as THREE.AmbientLight).intensity = 0.05;
      (ambient as THREE.AmbientLight).color.setHex(0x4466aa);
    } else {
      (ambient as THREE.AmbientLight).intensity = 0.1 + sunHeight * 0.1;
      (ambient as THREE.AmbientLight).color.setHex(0xffffff);
    }
  }
}

export function setSkyBoxScene(engine: FakeCityEngine, scene: SkyBoxScene) {
  engine.dayNightSkyBox?.setScene(scene);
}

export function getSkyBoxScene(engine: FakeCityEngine): SkyBoxScene {
  return engine.dayNightSkyBox?.getScene() ?? 'auto';
}

export function flipAllBuildings(engine: FakeCityEngine, flip: boolean) {
  const scaleZ = flip ? -1 : 1;
  for (const group of engine.generatedObjects.building) {
    if (!group) continue;
    group.traverse((child) => {
      if (child !== group && child instanceof THREE.Mesh) {
        child.scale.z = scaleZ;
      }
    });
  }
  engine.onStatusChange?.(`建筑已${flip ? '翻转' : '恢复'}`);
}

export function setGlbRotationY(engine: FakeCityEngine, rotY: number) {
  for (const group of engine.generatedObjects.building) {
    if (!group) continue;
    if (group.children.length > 0) {
      group.children[0].rotation.y = rotY;
    }
  }
}
