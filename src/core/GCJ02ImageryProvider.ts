/**
 * GCJ-02坐标系底图纠偏Provider
 * 用于在Cesium中正确显示高德、天地图等使用GCJ-02坐标系的底图
 */

import * as Cesium from 'cesium';
import { wgs84ToGcj02, gcj02ToWgs84 } from './coordTransform';

/**
 * 自定义GCJ02纠偏的TilingScheme
 * 通过重写projection的project和unproject方法实现坐标转换
 */
class GCJ02WebMercatorTilingScheme extends Cesium.WebMercatorTilingScheme {
  constructor(options?: any) {
    super(options);
    
    const projection = new Cesium.WebMercatorProjection(this.ellipsoid);
    
    // 重写project方法：将WGS84坐标转换为GCJ02后再进行墨卡托投影
    (this as any)._projection.project = function(
      cartographic: Cesium.Cartographic,
      result?: Cesium.Cartesian3
    ): Cesium.Cartesian3 {
      const lng = Cesium.Math.toDegrees(cartographic.longitude);
      const lat = Cesium.Math.toDegrees(cartographic.latitude);
      
      // WGS84 转 GCJ02
      const [gcjLng, gcjLat] = wgs84ToGcj02(lng, lat);
      
      // 使用转换后的坐标进行墨卡托投影
      const gcjCartographic = Cesium.Cartographic.fromDegrees(gcjLng, gcjLat, cartographic.height);
      return projection.project(gcjCartographic, result);
    };
    
    // 重写unproject方法：将墨卡托坐标转换回来后，从GCJ02转为WGS84
    (this as any)._projection.unproject = function(
      cartesian: Cesium.Cartesian3,
      result?: Cesium.Cartographic
    ): Cesium.Cartographic {
      const cartographic = projection.unproject(cartesian, result);
      
      const lng = Cesium.Math.toDegrees(cartographic.longitude);
      const lat = Cesium.Math.toDegrees(cartographic.latitude);
      
      // GCJ02 转 WGS84
      const [wgsLng, wgsLat] = gcj02ToWgs84(lng, lat);
      
      return Cesium.Cartographic.fromDegrees(wgsLng, wgsLat, cartographic.height);
    };
  }
}

/**
 * 创建GCJ02纠偏的ImageryProvider
 */
export function createGCJ02ImageryProvider(options: {
  url: string;
  subdomains?: string[];
  credit?: string;
}): Cesium.UrlTemplateImageryProvider {
  const { url, subdomains, credit } = options;
  
  // 使用自定义的GCJ02纠偏TilingScheme
  const tilingScheme = new GCJ02WebMercatorTilingScheme();
  
  return new Cesium.UrlTemplateImageryProvider({
    url: url,
    subdomains: subdomains,
    credit: credit,
    tilingScheme: tilingScheme,
  });
}

/**
 * 高德地图Provider（带纠偏）
 */
export function createAmapImageryProvider(style: 'map' | 'satellite' = 'map'): Cesium.UrlTemplateImageryProvider {
  if (style === 'satellite') {
    return createGCJ02ImageryProvider({
      url: 'https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}',
      subdomains: ['1', '2', '3', '4'],
      credit: '© 高德地图',
    });
  }
  return createGCJ02ImageryProvider({
    url: 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
    subdomains: ['1', '2', '3', '4'],
    credit: '© 高德地图',
  });
}

/**
 * 谷歌地图Provider（带纠偏）
 * 注意：谷歌地图/地形在中国区域使用GCJ02，卫星图使用WGS84
 */
export function createGoogleImageryProvider(
  style: 'map' | 'satellite' | 'terrain' = 'map'
): Cesium.UrlTemplateImageryProvider {
  const lyrs = style === 'satellite' ? 's' : style === 'terrain' ? 'p' : 'm';
  
  // 卫星图无需纠偏
  if (style === 'satellite') {
    return new Cesium.UrlTemplateImageryProvider({
      url: 'https://mt{s}.google.com/vt/lyrs=' + lyrs + '&x={x}&y={y}&z={z}',
      subdomains: ['0', '1', '2', '3'],
      credit: '© Google',
    });
  }
  
  // 地图和地形需要纠偏
  return createGCJ02ImageryProvider({
    url: 'https://mt{s}.google.com/vt/lyrs=' + lyrs + '&x={x}&y={y}&z={z}',
    subdomains: ['0', '1', '2', '3'],
    credit: '© Google',
  });
}

/**
 * 天地图Provider（带纠偏）
 * 注意：天地图矢量图是GCJ02，卫星图是WGS84
 */
export function createTiandituImageryProvider(
  style: 'vec' | 'img' = 'vec',
  key: string = 'cf7c0b94d43b4d5e1f27a5712b147c70'
): Cesium.UrlTemplateImageryProvider {
  const layer = style === 'vec' ? 'vec' : 'img';
  const needsTransform = style === 'vec'; // 只有矢量图需要纠偏
  
  if (needsTransform) {
    return createGCJ02ImageryProvider({
      url: `https://t{s}.tianditu.gov.cn/${layer}_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILECOL={x}&TILEROW={y}&TILEMATRIX={z}&tk=${key}`,
      subdomains: ['0', '1', '2', '3', '4', '5', '6', '7'],
      credit: '© 天地图',
    });
  }
  
  // 卫星图无需纠偏
  return new Cesium.UrlTemplateImageryProvider({
    url: `https://t{s}.tianditu.gov.cn/${layer}_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILECOL={x}&TILEROW={y}&TILEMATRIX={z}&tk=${key}`,
    subdomains: ['0', '1', '2', '3', '4', '5', '6', '7'],
    credit: '© 天地图',
  });
}
