/**
 * Shapefile 加载器
 * 支持 .shp + .dbf 文件的解析，转换为 GeoJSON 格式
 */
import * as shapefile from 'shapefile';

export interface ShapefileLoadResult {
  geojson: GeoJSON.FeatureCollection;
  sourceName: string;
  bbox?: [number, number, number, number];
}

export interface ShapefileLoadProgress {
  loaded: number;
  sourceName: string;
}

/**
 * 从文件列表中加载 Shapefile（流式读取，支持大文件）
 * @param files - 包含 .shp 和可选 .dbf 文件的文件列表
 * @param onProgress - 进度回调
 * @returns GeoJSON FeatureCollection
 */
export async function loadShapefile(
  files: FileList | File[],
  onProgress?: (progress: ShapefileLoadProgress) => void
): Promise<ShapefileLoadResult> {
  const fileArray = Array.from(files);
  
  // 查找 .shp 和 .dbf 文件
  const shpFile = fileArray.find(f => f.name.toLowerCase().endsWith('.shp'));
  const dbfFile = fileArray.find(f => f.name.toLowerCase().endsWith('.dbf'));
  
  if (!shpFile) {
    throw new Error('未找到 .shp 文件');
  }
  
  const sourceName = shpFile.name.replace(/\.shp$/i, '');
  
  // 读取文件为 ArrayBuffer
  const shpBuffer = await readFileAsArrayBuffer(shpFile);
  const dbfBuffer = dbfFile ? await readFileAsArrayBuffer(dbfFile) : undefined;
  
  // 使用流式读取，避免大文件堆栈溢出
  const source = await shapefile.open(shpBuffer, dbfBuffer, {
    encoding: 'utf-8',
  });
  
  const features: GeoJSON.Feature[] = [];
  let result;
  let count = 0;
  
  // 逐条读取
  while (!(result = await source.read()).done) {
    features.push(result.value as GeoJSON.Feature);
    count++;
    
    // 每 1000 条报告一次进度
    if (count % 1000 === 0) {
      onProgress?.({ loaded: count, sourceName });
    }
  }
  
  const geojson: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features,
  };
  
  // bbox 从 source 获取
  const bbox = source.bbox as [number, number, number, number] | undefined;
  if (bbox) {
    (geojson as any).bbox = bbox;
  }
  
  return {
    geojson,
    sourceName,
    bbox,
  };
}

/**
 * 从单个 .shp 文件 URL 加载（用于远程文件）
 */
export async function loadShapefileFromUrl(shpUrl: string, dbfUrl?: string): Promise<ShapefileLoadResult> {
  const geojson = await shapefile.read(shpUrl, dbfUrl || undefined) as GeoJSON.FeatureCollection;
  
  const sourceName = shpUrl.split('/').pop()?.replace(/\.shp$/i, '') || 'shapefile';
  const bbox = (geojson as any).bbox as [number, number, number, number] | undefined;
  
  return {
    geojson,
    sourceName,
    bbox,
  };
}

/**
 * 辅助函数：读取 File 为 ArrayBuffer
 */
function readFileAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error(`读取文件失败: ${file.name}`));
    reader.readAsArrayBuffer(file);
  });
}
