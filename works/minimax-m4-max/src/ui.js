// Sidebar UI: presets, parameter controls and the read-out panel.
// The DOM is generated from SCHEMA so that params.js stays the single source
// of truth for ranges, units and defaults.

import { SCHEMA, PRESETS } from './params.js';

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export class Sidebar {
  /**
   * @param {HTMLElement} root
   * @param {object} state  live parameter object (mutated in place)
   * @param {{onChange:(key:string)=>void, onPreset:(id:string)=>void, onReset:()=>void,
   *          onScreenshot:()=>void}} handlers
   */
  constructor(root, state, handlers) {
    this.root = root;
    this.state = state;
    this.handlers = handlers;
    this.controls = new Map();
    this._build();
    this.sync();
  }

  _build() {
    const root = this.root;

    const head = el('div', 'side-head');
    head.append(el('div', 'side-title', '参数'));
    const actions = el('div', 'side-actions');
    const btnShot = el('button', 'btn', '截图');
    btnShot.type = 'button';
    btnShot.title = '保存当前画面为 PNG';
    btnShot.addEventListener('click', () => this.handlers.onScreenshot());
    const btnReset = el('button', 'btn', '重置');
    btnReset.type = 'button';
    btnReset.title = '恢复默认参数与视角';
    btnReset.addEventListener('click', () => this.handlers.onReset());
    actions.append(btnShot, btnReset);
    head.append(actions);
    root.append(head);

    const body = el('div', 'side-body');
    root.append(body);

    // presets
    const presetSec = el('section', 'group');
    presetSec.append(el('h2', 'group-title', '预设'));
    const chips = el('div', 'chips');
    for (const p of PRESETS) {
      const b = el('button', 'chip', p.name);
      b.type = 'button';
      b.title = p.desc;
      b.dataset.preset = p.id;
      b.addEventListener('click', () => this.handlers.onPreset(p.id));
      chips.append(b);
    }
    presetSec.append(chips);
    body.append(presetSec);

    for (const group of SCHEMA) {
      const sec = el('section', 'group');
      sec.append(el('h2', 'group-title', group.group));
      for (const item of group.items) sec.append(this._control(item));
      body.append(sec);
    }

    // read-out
    const info = el('section', 'group info');
    info.append(el('h2', 'group-title', '实时数据'));
    this.infoList = el('dl', 'info-list');
    info.append(this.infoList);
    body.append(info);

    this.presetButtons = [...root.querySelectorAll('.chip')];
  }

  _control(item) {
    const s = this.state;
    const wrap = el('div', 'ctl');
    wrap.dataset.key = item.key;

    if (item.type === 'toggle') {
      const label = el('label', 'switch');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.id = `c-${item.key}`;
      input.addEventListener('change', () => {
        s[item.key] = input.checked;
        this.sync();
        this.handlers.onChange(item.key);
      });
      const knob = el('i');
      label.append(input, knob, el('span', 'switch-label', item.label));
      wrap.append(label);
      if (item.hint) wrap.append(el('p', 'ctl-hint', item.hint));
      this.controls.set(item.key, { item, input, wrap });
      return wrap;
    }

    if (item.type === 'select') {
      const head = el('div', 'ctl-head');
      head.append(el('span', 'ctl-label', item.label));
      wrap.append(head);
      const seg = el('div', 'seg');
      seg.setAttribute('role', 'radiogroup');
      const buttons = [];
      for (const opt of item.options) {
        const b = el('button', 'seg-btn', opt.label);
        b.type = 'button';
        b.dataset.value = opt.value;
        b.addEventListener('click', () => {
          s[item.key] = opt.value;
          this.sync();
          this.handlers.onChange(item.key);
        });
        buttons.push(b);
        seg.append(b);
      }
      wrap.append(seg);
      this.controls.set(item.key, { item, buttons, wrap });
      return wrap;
    }

    // range
    const head = el('div', 'ctl-head');
    const label = el('label', 'ctl-label', item.label);
    label.htmlFor = `c-${item.key}`;
    const out = el('output', 'ctl-value');
    out.htmlFor = `c-${item.key}`;
    head.append(label, out);
    const input = document.createElement('input');
    input.type = 'range';
    input.id = `c-${item.key}`;
    input.min = String(item.min);
    input.max = String(item.max);
    input.step = String(item.step);
    input.addEventListener('input', () => {
      s[item.key] = parseFloat(input.value);
      this.sync();
      this.handlers.onChange(item.key);
    });
    wrap.append(head, input);
    if (item.hint) wrap.append(el('p', 'ctl-hint', item.hint));
    this.controls.set(item.key, { item, input, out, wrap });
    return wrap;
  }

  /** Push the current state into every control. */
  sync() {
    const s = this.state;
    for (const [key, c] of this.controls) {
      const { item } = c;
      const enabled = item.enabledWhen ? item.enabledWhen(s) : true;
      c.wrap.classList.toggle('disabled', !enabled);
      if (item.type === 'toggle') {
        c.input.checked = !!s[key];
      } else if (item.type === 'select') {
        for (const b of c.buttons) {
          const on = b.dataset.value === String(s[key]);
          b.classList.toggle('on', on);
          b.setAttribute('aria-checked', on ? 'true' : 'false');
        }
      } else {
        const v = Number(s[key]);
        if (document.activeElement !== c.input || parseFloat(c.input.value) !== v) c.input.value = String(v);
        c.input.disabled = !enabled;
        c.out.textContent = item.fmt ? item.fmt(v) : v.toFixed(2);
        const p = ((v - item.min) / (item.max - item.min)) * 100;
        c.input.style.setProperty('--p', `${Math.min(100, Math.max(0, p))}%`);
      }
    }
  }

  setActivePreset(id) {
    for (const b of this.presetButtons) b.classList.toggle('on', b.dataset.preset === id);
  }

  /** @param {Array<[string,string]>} rows */
  setInfo(rows) {
    const list = this.infoList;
    if (list.childElementCount !== rows.length * 2) {
      list.replaceChildren();
      for (const [k] of rows) {
        list.append(el('dt', '', k), el('dd'));
      }
    }
    const dds = list.querySelectorAll('dd');
    rows.forEach(([, v], i) => {
      if (dds[i].textContent !== v) dds[i].textContent = v;
    });
  }
}
