// 所有可调参数的默认值、画质档位与预设

export const DEFAULTS = {
  // 视角
  fov: 50,
  autoOrbit: true,
  orbitSpeed: 0.5,

  // 吸积盘
  diskInner: 2.4,
  diskOuter: 12,
  diskThickness: 0.1,
  diskBrightness: 1.8,
  diskTemp: 4400,
  noiseScale: 3,
  diskSpeed: 1.2,

  // 相对论效应
  doppler: 0,
  lensing: 1,

  // 背景
  starDensity: 0.4,
  starBrightness: 1,
  nebula: 0.6,

  // 画面
  bloom: 0.75,
  exposure: 1,
  quality: 'high',
  renderScale: 1,
  adaptive: true,
};

// 画质档位：最大积分步数与每步允许偏转角（弧度，越小光子环越精确）
export const QUALITY = {
  low: { label: '低', steps: 140, bend: 0.16 },
  medium: { label: '中', steps: 200, bend: 0.1 },
  high: { label: '高', steps: 300, bend: 0.065 },
  ultra: { label: '极致', steps: 440, bend: 0.04 },
};

// full: true 表示在默认值基础上整体套用，否则只修改列出的参数
export const PRESETS = [
  {
    name: '电影原貌',
    desc: '《星际穿越》卡冈图雅：对称明亮、暖白色吸积盘',
    full: true,
    params: { diskTemp: 4400, diskBrightness: 1.8 },
    camera: { pitch: 0.08, dist: 19, yaw: 0.65 },
  },
  {
    name: '物理真实',
    desc: '开启相对论多普勒集束：朝向观察者的一侧更亮更蓝',
    full: true,
    params: { doppler: 1, diskTemp: 5200, diskBrightness: 2.0 },
    camera: { pitch: 0.08, dist: 19 },
  },
  {
    name: '俯视',
    desc: '从盘面上方俯瞰，观察透镜对背景星空的扭曲',
    params: { fov: 55 },
    camera: { pitch: 1.15, dist: 24 },
  },
  {
    name: '贴近视界',
    desc: '近距离观察光子环与强透镜',
    params: { fov: 65, diskOuter: 9 },
    camera: { pitch: 0.12, dist: 7.5 },
  },
];
