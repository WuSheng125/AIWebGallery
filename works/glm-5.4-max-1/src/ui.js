import { QUALITY, PRESETS } from './params.js';

// 侧边栏控件定义
const SECTIONS = [
  {
    title: '视角',
    en: 'Camera',
    items: [
      { key: 'fov', label: '视场角', min: 20, max: 100, step: 1, unit: '°' },
      { key: 'autoOrbit', label: '自动环绕', type: 'toggle' },
      { key: 'orbitSpeed', label: '环绕速度', min: 0, max: 3, step: 0.01, unit: '×' },
    ],
  },
  {
    title: '吸积盘',
    en: 'Accretion Disk',
    items: [
      { key: 'diskInner', label: '内半径', min: 1.3, max: 8, step: 0.05, unit: ' rs' },
      { key: 'diskOuter', label: '外半径', min: 4, max: 30, step: 0.1, unit: ' rs' },
      { key: 'diskThickness', label: '盘面厚度', min: 0, max: 1, step: 0.01, unit: ' rs' },
      { key: 'diskBrightness', label: '亮度', min: 0.2, max: 8, step: 0.1, unit: '×' },
      { key: 'diskTemp', label: '色温', min: 1500, max: 12000, step: 50, unit: ' K' },
      { key: 'noiseScale', label: '纹理细节', min: 0.5, max: 10, step: 0.1, unit: '×' },
      { key: 'diskSpeed', label: '旋转速度', min: 0, max: 6, step: 0.05, unit: '×' },
    ],
  },
  {
    title: '相对论效应',
    en: 'Relativity',
    items: [
      { key: 'lensing', label: '引力透镜强度', min: 0, max: 1.5, step: 0.01, unit: '×', hint: '0 为直线传播，1 为物理正确' },
      { key: 'doppler', label: '多普勒集束', min: 0, max: 1, step: 0.01, unit: '×', hint: '电影中为美观关闭了此效果' },
    ],
  },
  {
    title: '背景星空',
    en: 'Starfield',
    items: [
      { key: 'starDensity', label: '恒星密度', min: 0, max: 1, step: 0.01, unit: '' },
      { key: 'starBrightness', label: '恒星亮度', min: 0, max: 3, step: 0.01, unit: '×' },
      { key: 'nebula', label: '银河星云', min: 0, max: 2, step: 0.01, unit: '×' },
    ],
  },
  {
    title: '画面',
    en: 'Rendering',
    items: [
      { key: 'bloom', label: '泛光强度', min: 0, max: 2.5, step: 0.01, unit: '×' },
      { key: 'exposure', label: '曝光', min: 0.2, max: 3, step: 0.01, unit: '×' },
      { key: 'quality', label: '画质档位', type: 'segment', options: QUALITY },
      { key: 'renderScale', label: '渲染分辨率上限', min: 0.25, max: 1, step: 0.05, percent: true },
      { key: 'adaptive', label: '自动调节分辨率', type: 'toggle', hint: 'GPU 负载过高时自动降低内部分辨率以保持流畅' },
    ],
  },
];

function fmt(value, item) {
  if (item.percent) return `${Math.round(value * 100)}%`;
  const decimals = item.step >= 1 ? 0 : item.step >= 0.1 ? 1 : 2;
  return value.toFixed(decimals) + (item.unit || '');
}

export function buildUI({ params, onChange, onPreset, onReset }) {
  const panel = document.getElementById('panel');
  const body = panel.querySelector('#panelBody');
  const controls = new Map();

  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  };

  // 预设按钮
  const presetRow = panel.querySelector('#presets');
  const presetButtons = [];
  for (const preset of PRESETS) {
    const btn = make('button', 'chip', preset.name);
    btn.title = preset.desc;
    btn.addEventListener('click', () => {
      onPreset(preset);
      presetButtons.forEach((b) => b.classList.toggle('active', b === btn));
    });
    presetRow.appendChild(btn);
    presetButtons.push(btn);
  }

  for (const section of SECTIONS) {
    const sec = make('section', 'section');
    const head = make('div', 'section-head');
    head.appendChild(make('span', 'section-title', section.title));
    head.appendChild(make('span', 'section-en', section.en));
    sec.appendChild(head);

    for (const item of section.items) {
      if (item.type === 'toggle') {
        const row = make('label', 'row row-toggle');
        const texts = make('div', 'row-texts');
        texts.appendChild(make('span', 'label', item.label));
        if (item.hint) texts.appendChild(make('span', 'hint', item.hint));
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = !!params[item.key];
        input.addEventListener('change', () => onChange(item.key, input.checked));
        const sw = make('span', 'switch');
        row.append(texts, input, sw);
        sec.appendChild(row);
        controls.set(item.key, {
          refresh() {
            input.checked = !!params[item.key];
          },
        });
        continue;
      }

      if (item.type === 'segment') {
        const row = make('div', 'row');
        const top = make('div', 'row-top');
        top.appendChild(make('span', 'label', item.label));
        const seg = make('div', 'segment');
        const buttons = [];
        for (const [value, q] of Object.entries(item.options)) {
          const b = make('button', 'seg-btn', q.label);
          b.type = 'button';
          b.addEventListener('click', () => onChange(item.key, value));
          seg.appendChild(b);
          buttons.push([value, b]);
        }
        row.append(top, seg);
        sec.appendChild(row);
        controls.set(item.key, {
          refresh() {
            for (const [value, b] of buttons) b.classList.toggle('active', value === params[item.key]);
          },
        });
        continue;
      }

      // 滑块
      const row = make('label', 'row');
      row.style.setProperty('--decimals', String(item.step >= 1 ? 0 : item.step >= 0.1 ? 1 : 2));
      const top = make('div', 'row-top');
      top.appendChild(make('span', 'label', item.label));
      const valueEl = make('span', 'value');
      top.appendChild(valueEl);
      const input = document.createElement('input');
      input.type = 'range';
      input.min = item.min;
      input.max = item.max;
      input.step = item.step;
      input.value = params[item.key];
      const paint = () => {
        const v = Number(input.value);
        valueEl.textContent = fmt(v, item);
        const pct = ((v - item.min) / (item.max - item.min)) * 100;
        row.style.setProperty('--pct', `${pct}%`);
      };
      input.addEventListener('input', () => {
        paint();
        onChange(item.key, Number(input.value));
      });
      paint();
      if (item.hint) {
        const hint = make('span', 'hint', item.hint);
        top.appendChild(hint);
      }
      row.append(top, input);
      sec.appendChild(row);
      controls.set(item.key, {
        refresh() {
          input.value = params[item.key];
          paint();
        },
      });
    }
    body.appendChild(sec);
  }

  const footer = make('div', 'footer');
  const resetBtn = make('button', 'ghost-btn', '恢复默认参数');
  resetBtn.type = 'button';
  resetBtn.addEventListener('click', () => {
    onReset();
    presetButtons.forEach((b) => b.classList.remove('active'));
  });
  footer.appendChild(resetBtn);
  body.appendChild(footer);

  // 折叠
  const toggle = document.getElementById('panelToggle');
  const setCollapsed = (c) => {
    panel.classList.toggle('collapsed', c);
    toggle.classList.toggle('collapsed', c);
    toggle.setAttribute('aria-expanded', String(!c));
  };
  toggle.addEventListener('click', () => setCollapsed(!panel.classList.contains('collapsed')));

  return {
    setCollapsed,
    toggleCollapsed() {
      setCollapsed(!panel.classList.contains('collapsed'));
    },
    refresh() {
      for (const c of controls.values()) c.refresh();
    },
  };
}
