import type { FakeCityEngine } from '../FakeCityEngine';
import { type LayerType } from '../LayerManager';

export async function getRpkAttributes(engine: FakeCityEngine, rpkId: string): Promise<Record<string, any>> {
  if (!rpkId) return {};
  if (engine.rpkAttributesCache.has(rpkId)) {
    return engine.rpkAttributesCache.get(rpkId)!;
  }
  try {
    const res = await fetch(`${engine.backendUrl}/rpk/${encodeURIComponent(rpkId)}/info`);
    if (res.ok) {
      const info = await res.json();
      const attrs = info.attributes || {};
      engine.rpkAttributesCache.set(rpkId, attrs);
      return attrs;
    }
  } catch (e) {
    console.warn('Failed to load RPK attributes:', e);
  }
  return {};
}

export async function loadAvailableRpks(engine: FakeCityEngine) {
  try {
    const res = await fetch(`${engine.backendUrl}/rpk`);
    if (res.ok) {
      const list = await res.json();
      engine.availableRpks = list.filter((r: any) =>
        r.id.toLowerCase().endsWith('.rpk')
      ).map((r: any) => {
        const id = r.id.toLowerCase();
        let category: string = 'building';
        if (id.includes('street') || id.includes('road')) category = 'road';
        else if (id.includes('tree') || id.includes('vegetation') || id.includes('plant')) category = 'vegetation';
        return { ...r, category };
      });
      for (const rpk of engine.availableRpks) {
        const cat = rpk.category as LayerType;
        if (!engine.rpkByType[cat]) {
          engine.rpkByType[cat] = rpk.id;
        }
      }
    }
  } catch (e) {
    console.warn('Backend not available, using frontend rules only');
  }
}

export function getRpksForType(engine: FakeCityEngine, type: LayerType): { id: string; name: string }[] {
  if (type === 'road' || type === 'pipeline' || type === 'pipePoint') {
    return [];
  }
  return engine.availableRpks;
}

export function setRpkForType(engine: FakeCityEngine, type: LayerType, rpkId: string) {
  engine.rpkByType[type] = rpkId;
  engine.onStatusChange?.(`${engine.layerManager.getTypeLabel(type)} RPK: ${rpkId}`);
}

export function setRpk(engine: FakeCityEngine, rpkId: string) {
  engine.rpkByType.building = rpkId;
  engine.onStatusChange?.(`RPK: ${rpkId}`);
}
