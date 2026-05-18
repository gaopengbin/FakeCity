import type { FakeCityEngine } from '../FakeCityEngine';
import { type LayerType, type FieldMapping } from '../LayerManager';

export function getFieldMappingForType(engine: FakeCityEngine, type: LayerType): FieldMapping {
  const layers = engine.layerManager.getLayersByType(type);
  const merged: FieldMapping = {};
  for (const layer of layers) {
    if (layer.fieldMapping) {
      Object.assign(merged, layer.fieldMapping);
    }
  }
  return merged;
}

export function extractMappedAttrs(engine: FakeCityEngine, feature: any, mapping: FieldMapping): Record<string, any> {
  const props = feature?.properties || {};
  const attrs: Record<string, any> = {};

  if (mapping.heightField && props[mapping.heightField] !== undefined) {
    const rawValue = Number(props[mapping.heightField]) || 0;
    attrs.height = engine._convertToMeters(rawValue, mapping.heightUnit);
  }
  if (mapping.floorsField && props[mapping.floorsField] !== undefined) {
    attrs.floors = Number(props[mapping.floorsField]) || 1;
  }
  if (mapping.widthField && props[mapping.widthField] !== undefined) {
    const rawValue = Number(props[mapping.widthField]) || 0;
    attrs.width = engine._convertToMeters(rawValue, mapping.widthUnit);
  }
  if (mapping.diameterField && props[mapping.diameterField] !== undefined) {
    const rawValue = Number(props[mapping.diameterField]) || 0;
    attrs.diameter = engine._convertToMeters(rawValue, mapping.diameterUnit);
  }
  if (mapping.depthField && props[mapping.depthField] !== undefined) {
    const rawValue = Number(props[mapping.depthField]) || 0;
    attrs.depth = engine._convertToMeters(rawValue, mapping.depthUnit);
  }
  if (mapping.materialField && props[mapping.materialField] !== undefined) {
    attrs.material = String(props[mapping.materialField]);
  }
  if (mapping.nameField && props[mapping.nameField] !== undefined) {
    attrs.name = String(props[mapping.nameField]);
  }
  if (mapping.typeField && props[mapping.typeField] !== undefined) {
    attrs.type = String(props[mapping.typeField]);
  }

  return attrs;
}
