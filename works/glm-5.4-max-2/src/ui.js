// 侧边栏参数面板：由 schema 驱动生成，无第三方 UI 依赖。

export const SECTIONS = ['预设', '黑洞', '视角', '吸积盘', '星空', '渲染'];

export const PARAMS = [
  { key: 'rs',          section: '黑洞',   label: '黑洞质量',        min: 0.4, max: 2,    step: 0.01, def: 1,    fmt: (v) => v.toFixed(2) + ' Rs', help: '以史瓦西半径 Rs 计。越大，阴影与光子环越大' },
  { key: 'inner',       section: '黑洞',   label: '吸积盘内半径',    min: 1.5, max: 6,    step: 0.05, def: 3,    fmt: (v) => v.toFixed(2) + ' Rs', help: '最内稳定圆轨道 ISCO = 3 Rs（默认）' },
  { key: 'outer',       section: '黑洞',   label: '吸积盘外半径',    min: 5,   max: 30,   step: 0.5,  def: 14,   fmt: (v) => v.toFixed(1) + ' Rs' },
  { key: 'fov',         section: '视角',   label: '视场角',          min: 25,  max: 100,  step: 1,    def: 60,   fmt: (v) => v.toFixed(0) + '°' },
  { key: 'autoRotate',  section: '视角',   label: '自动环绕',        type: 'toggle',      def: true },
  { key: 'rotateSpeed', section: '视角',   label: '环绕速度',        min: 0.1, max: 3,    step: 0.05, def: 0.5,  fmt: (v) => v.toFixed(2) + '×' },
  { key: 'temp',        section: '吸积盘', label: '吸积盘温度',      min: 2000, max: 12000, step: 100, def: 5800, fmt: (v) => v.toFixed(0) + ' K', help: '内缘温度，决定黑体配色（外缘按 r^-3/4 递减）' },
  { key: 'brightness',  section: '吸积盘', label: '吸积盘亮度',      min: 0.1, max: 4,    step: 0.05, def: 1,    fmt: (v) => v.toFixed(2) + '×' },
  { key: 'opacity',     section: '吸积盘', label: '不透明度',        min: 0,   max: 1,    step: 0.01, def: 0.85, fmt: pct, help: '越低，透过后方弯曲星光的条纹越薄' },
  { key: 'spin',        section: '吸积盘', label: '旋转速度',        min: 0,   max: 3,    step: 0.05, def: 1,    fmt: (v) => v.toFixed(2) + '×' },
  { key: 'doppler',     section: '吸积盘', label: '多普勒集束',      min: 0,   max: 1,    step: 0.01, def: 0,    fmt: pct, help: '接近一侧更亮更蓝、远离一侧更暗更红。电影为美观关闭了此效应' },
  { key: 'stars',       section: '星空',   label: '星光亮度',        min: 0,   max: 3,    step: 0.05, def: 1,    fmt: (v) => v.toFixed(2) + '×' },
  { key: 'bloom',       section: '渲染',   label: '泛光强度',        min: 0,   max: 2,    step: 0.05, def: 0.55, fmt: (v) => v.toFixed(2) },
  { key: 'exposure',    section: '渲染',   label: '曝光',            min: 0.3, max: 2.5,  step: 0.05, def: 1,    fmt: (v) => v.toFixed(2) + '×' },
  { key: 'quality',     section: '渲染',   label: '画质',            type: 'select', options: [['auto', '自动'], ['low', '低'], ['medium', '中'], ['high', '高'], ['ultra', '超高']], def: 'auto', help: '自动模式按帧时间动态调整渲染分辨率' },
  { key: 'showStats',   section: '渲染',   label: '性能统计',        type: 'toggle',      def: true },
];

function pct(v) { return (v * 100).toFixed(0) + '%'; }

export const PRESETS = [
  { key: 'movie', label: '电影风格',   values: { rs: 1, inner: 3, outer: 14, temp: 5800, brightness: 1, opacity: 0.85, spin: 1, doppler: 0, stars: 1, bloom: 0.55, exposure: 1, fov: 60 }, camera: { dist: 24, polar: 85 } },
  { key: 'real',  label: '真实物理',   values: { doppler: 1, temp: 7000, brightness: 1 }, camera: { dist: 24, polar: 75 } },
  { key: 'hot',   label: '炽热蓝盘',   values: { temp: 11000, doppler: 0.6, brightness: 1.2, exposure: 0.9 } },
  { key: 'cool',  label: '暗红盘',     values: { temp: 2600, brightness: 1.8, doppler: 0.3, exposure: 1.2 } },
  { key: 'close', label: '近距离特写', values: { fov: 75 }, camera: { dist: 8, polar: 82 } },
  { key: 'top',   label: '俯视全景',   camera: { dist: 32, polar: 20 } },
];

export function defaultState() {
  const s = {};
  for (const p of PARAMS) s[p.key] = p.def;
  return s;
}

/**
 * 构建面板。
 * @param {HTMLElement} root 面板容器
 * @param {object} state 当前参数值（对象引用，会被 UI 直接修改）
 * @param {(key:string, value:any)=>void} onChange
 */
export function createUI(root, state, onChange) {
  const inputs = {};

  const header = el('div', 'panel-head');
  header.innerHTML = `<div><div class="panel-title">参数控制</div><div class="panel-sub">GARGANTUA</div></div>`;
  const collapseBtn = el('button', 'icon-btn');
  collapseBtn.title = '收起面板';
  collapseBtn.setAttribute('aria-label', '收起面板');
  collapseBtn.textContent = '›';
  header.appendChild(collapseBtn);
  root.appendChild(header);

  collapseBtn.addEventListener('click', () => root.classList.add('collapsed'));

  const scroll = el('div', 'scroll');
  root.appendChild(scroll);

  for (const name of SECTIONS) {
    const sec = el('section', 'sec');
    const h = el('h3', '', name);
    sec.appendChild(h);

    if (name === '预设') {
      const wrap = el('div', 'chips');
      for (const p of PRESETS) {
        const b = el('button', 'chip', p.label);
        b.dataset.preset = p.key;
        b.addEventListener('click', () => onChange('__preset', p.key));
        wrap.appendChild(b);
      }
      const b = el('button', 'chip', '重置视角');
      b.addEventListener('click', () => onChange('__resetView', true));
      wrap.appendChild(b);
      sec.appendChild(wrap);
    }

    if (name === '视角') {
      const row = el('div', 'row row-inline');
      const b = el('button', 'btn', '重置视角');
      b.addEventListener('click', () => onChange('__resetView', true));
      row.appendChild(b);
      sec.appendChild(row);
    }

    for (const p of PARAMS.filter((q) => q.section === name)) {
      if (p.type === 'toggle') {
        const row = el('label', 'row toggle');
        row.innerHTML = `<span>${p.label}</span><input type="checkbox" ${state[p.key] ? 'checked' : ''}><i></i>`;
        const cb = row.querySelector('input');
        cb.addEventListener('change', () => { state[p.key] = cb.checked; onChange(p.key, cb.checked); });
        inputs[p.key] = { set: (v) => { cb.checked = !!v; } };
        sec.appendChild(row);
      } else if (p.type === 'select') {
        const row = el('div', 'row');
        row.innerHTML = `<div class="row-head"><label>${p.label}</label></div>`;
        const sel = el('select', 'select');
        for (const [v, l] of p.options) {
          const o = el('option', '', l);
          o.value = v;
          if (state[p.key] === v) o.selected = true;
          sel.appendChild(o);
        }
        sel.addEventListener('change', () => { state[p.key] = sel.value; onChange(p.key, sel.value); });
        row.appendChild(sel);
        if (p.help) row.appendChild(el('div', 'help', p.help));
        inputs[p.key] = { set: (v) => { sel.value = v; } };
        sec.appendChild(row);
      } else {
        const row = el('div', 'row');
        row.innerHTML = `<div class="row-head"><label>${p.label}</label><span class="val"></span></div>`;
        const input = el('input');
        input.type = 'range';
        input.min = p.min; input.max = p.max; input.step = p.step;
        input.value = state[p.key];
        const val = row.querySelector('.val');
        const paint = () => {
          const v = +input.value;
          val.textContent = p.fmt(v);
          input.style.setProperty('--p', ((v - p.min) / (p.max - p.min) * 100).toFixed(2) + '%');
        };
        input.addEventListener('input', () => {
          state[p.key] = +input.value;
          paint();
          onChange(p.key, +input.value);
        });
        paint();
        row.appendChild(input);
        if (p.help) row.appendChild(el('div', 'help', p.help));
        inputs[p.key] = { set: (v) => { input.value = v; paint(); } };
        sec.appendChild(row);
      }
    }
    scroll.appendChild(sec);
  }

  root.appendChild(el('div', 'panel-foot', '拖动旋转 · 滚轮缩放 · 双击复位 · H 面板 · R 复位 · 空格 暂停环绕'));

  return {
    /** 用外部值同步某个控件的显示（不触发 onChange） */
    sync(key, value) { inputs[key]?.set(value); },
    syncAll() { for (const p of PARAMS) inputs[p.key]?.set(state[p.key]); },
  };
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
