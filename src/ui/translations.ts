export type Lang = 'zh' | 'en';

export const translations = {
  zh: {
    title: 'FakeCity',
    subtitle: '程序化城市生成器',
    // 数据导入
    import: '导入数据',
    chooseFile: '选择 GeoJSON 文件',
    dropFile: '拖拽文件到此处',
    urlPlaceholder: '输入 GeoJSON URL...',
    load: '加载',
    // 图层类型
    layers: '图层管理',
    building: '建筑',
    road: '道路',
    facility: '设施',
    vegetation: '植被',
    unknown: '其他',
    // 操作
    generate: '生成',
    generateAll: '全部生成',
    clear: '清除',
    clearAll: '清除全部',
    reset: '重置',
    export: '导出 GLB',
    // 状态
    empty: '无数据',
    features: '个要素',
    generated: '已生成',
    notGenerated: '未生成',
  },
  en: {
    title: 'FakeCity',
    subtitle: 'Procedural Generator',
    // Data import
    import: 'Import Data',
    chooseFile: 'Choose GeoJSON File',
    dropFile: 'Drop file here',
    urlPlaceholder: 'Enter GeoJSON URL...',
    load: 'Load',
    // Layer types
    layers: 'Layer Management',
    building: 'Buildings',
    road: 'Roads',
    facility: 'Facilities',
    vegetation: 'Vegetation',
    unknown: 'Other',
    // Actions
    generate: 'Generate',
    generateAll: 'Generate All',
    clear: 'Clear',
    clearAll: 'Clear All',
    reset: 'Reset',
    export: 'Export GLB',
    // Status
    empty: 'No data',
    features: 'features',
    generated: 'Generated',
    notGenerated: 'Not generated',
  }
};
