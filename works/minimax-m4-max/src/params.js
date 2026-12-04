// Parameters, presets and the control schema for the sidebar.

/** Gravitational radius of 10^8 solar masses in AU (GM/c²). */
export const RG_AU = 0.987;

// step: RK4 step as a fraction of r; maxSteps must cover the rays that pass
// close to the spin axis (ten times smaller steps there).
export const QUALITY = {
  low: { label: '低', step: 0.14, maxSteps: 384, samples: 1 },
  medium: { label: '中', step: 0.11, maxSteps: 512, samples: 1 },
  high: { label: '高', step: 0.08, maxSteps: 768, samples: 1 },
  ultra: { label: '极致', step: 0.06, maxSteps: 1024, samples: 2 },
};

export const DEFAULTS = {
  // black hole
  mass: 1.0, // 10^8 solar masses
  spin: 0.94, // a/M
  lensing: true,
  // view
  distance: 46, // AU
  inclination: 84, // degrees from the spin axis
  azimuth: 0, // degrees
  roll: -8, // degrees
  fov: 45, // degrees
  autoRotate: false,
  // accretion disk
  disk: true,
  diskOuter: 20, // AU
  innerAuto: true, // inner edge at the ISCO
  diskInner: 6, // AU (used when innerAuto is off)
  diskThick: 0.035, // half-thickness / radius
  diskTemp: 4600, // K
  diskBright: 1.4,
  diskOpacity: 3,
  doppler: 0.35, // 0 = off (movie look), 1 = physical
  turbulence: 0.6,
  rotation: 1, // animation speed
  // sky
  starBright: 1,
  starDensity: 1,
  galaxy: 1,
  // rendering
  bloom: 0.1,
  exposure: 1,
  quality: 'high',
  renderScale: 1,
  autoScale: true,
  animate: true,
};

export const PRESETS = [
  { id: 'gargantua', name: '卡冈图雅', desc: '电影《星际穿越》风格', values: {} },
  { id: 'schwarzschild', name: '史瓦西', desc: '无自旋黑洞 (a = 0)', values: { spin: 0, inclination: 82 } },
  { id: 'extremal', name: '极端克尔', desc: 'a = 0.99，吸积盘内缘贴近视界', values: { spin: 0.99, inclination: 84 } },
  { id: 'retrograde', name: '逆行盘', desc: 'a = −0.9，盘与黑洞反向旋转', values: { spin: -0.9, inclination: 84 } },
  { id: 'thick', name: '厚盘', desc: '几何厚吸积盘', values: { spin: 0.9, diskThick: 0.2, inclination: 74, diskOpacity: 1.5 } },
  { id: 'topdown', name: '俯视', desc: '沿自转轴方向观察', values: { spin: 0.94, inclination: 12, roll: 0 } },
  { id: 'nolens', name: '无透镜', desc: '关闭引力透镜作为对比', values: { lensing: false, inclination: 84 } },
];

const deg = (v) => `${v.toFixed(0)}°`;

export const SCHEMA = [
  {
    group: '黑洞',
    items: [
      { key: 'mass', label: '质量', min: 0.4, max: 3, step: 0.05, fmt: (v) => `${v.toFixed(2)} ×10⁸ M☉`, hint: '盘的物理尺寸不变：质量越大，阴影与透镜效应越强' },
      { key: 'spin', label: '自旋 a/M', min: -0.99, max: 0.99, step: 0.01, fmt: (v) => v.toFixed(2), hint: '正值：盘与黑洞同向旋转；负值：反向' },
      { key: 'lensing', type: 'toggle', label: '引力透镜', hint: '关闭后光线沿直线传播，可对比看出透镜效应' },
    ],
  },
  {
    group: '视角',
    items: [
      { key: 'distance', label: '观测距离', min: 4, max: 150, step: 0.5, fmt: (v) => `${v.toFixed(1)} AU` },
      { key: 'inclination', label: '倾角', min: 1, max: 179, step: 1, fmt: deg, hint: '与自转轴的夹角：90° 为侧视' },
      { key: 'roll', label: '滚转', min: -180, max: 180, step: 1, fmt: deg },
      { key: 'fov', label: '视场角', min: 20, max: 90, step: 1, fmt: deg },
      { key: 'autoRotate', type: 'toggle', label: '自动环绕' },
    ],
  },
  {
    group: '吸积盘',
    items: [
      { key: 'disk', type: 'toggle', label: '显示吸积盘' },
      { key: 'diskOuter', label: '外半径', min: 6, max: 40, step: 0.5, fmt: (v) => `${v.toFixed(1)} AU` },
      { key: 'innerAuto', type: 'toggle', label: '内缘 = 最内稳定圆轨道', hint: 'ISCO 随自旋变化：a = 0 时为 6 r_g，a → 1 时趋近视界' },
      { key: 'diskInner', label: '内半径', min: 1, max: 20, step: 0.1, fmt: (v) => `${v.toFixed(1)} AU`, enabledWhen: (s) => !s.innerAuto },
      { key: 'diskThick', label: '厚度比', min: 0.01, max: 0.3, step: 0.005, fmt: (v) => v.toFixed(3) },
      { key: 'diskTemp', label: '温度', min: 2000, max: 12000, step: 100, fmt: (v) => `${v.toFixed(0)} K`, hint: '黑体辐射颜色：温度越高越蓝白' },
      { key: 'diskBright', label: '亮度', min: 0.5, max: 20, step: 0.1, fmt: (v) => v.toFixed(1) },
      { key: 'diskOpacity', label: '不透明度', min: 0.2, max: 10, step: 0.1, fmt: (v) => v.toFixed(1) },
      { key: 'turbulence', label: '湍流强度', min: 0, max: 1.5, step: 0.05, fmt: (v) => v.toFixed(2) },
      { key: 'doppler', label: '多普勒效应', min: 0, max: 1, step: 0.05, fmt: (v) => v.toFixed(2), hint: '0 = 关闭（电影中的处理）；1 = 物理真实' },
      { key: 'rotation', label: '旋转速度', min: 0, max: 4, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` },
    ],
  },
  {
    group: '星空',
    items: [
      { key: 'starBright', label: '星光亮度', min: 0, max: 3, step: 0.05, fmt: (v) => v.toFixed(2) },
      { key: 'starDensity', label: '恒星密度', min: 0, max: 2.5, step: 0.05, fmt: (v) => v.toFixed(2) },
      { key: 'galaxy', label: '银河亮度', min: 0, max: 3, step: 0.05, fmt: (v) => v.toFixed(2) },
    ],
  },
  {
    group: '渲染',
    items: [
      { key: 'quality', type: 'select', label: '画质', options: Object.entries(QUALITY).map(([value, q]) => ({ value, label: q.label })) },
      { key: 'autoScale', type: 'toggle', label: '动态分辨率', hint: '帧率不足时自动降低内部渲染分辨率' },
      { key: 'renderScale', label: '分辨率缩放', min: 0.3, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%`, enabledWhen: (s) => !s.autoScale },
      { key: 'bloom', label: '泛光', min: 0, max: 0.5, step: 0.01, fmt: (v) => v.toFixed(2) },
      { key: 'exposure', label: '曝光', min: 0.2, max: 3, step: 0.05, fmt: (v) => v.toFixed(2) },
      { key: 'animate', type: 'toggle', label: '吸积盘动画' },
    ],
  },
];
