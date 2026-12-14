import { icon, type IconName } from './icons';

export type Option<V> = readonly [V, string, IconName?];
type Key<T, Value> = { [K in keyof T]: T[K] extends Value ? K : never }[keyof T] & string;

export function button(parent: HTMLElement, label: string, run: () => void, symbol?: IconName) {
  const btn = document.createElement('button');
  btn.type = 'button';
  if (symbol) btn.innerHTML = icon(symbol);
  btn.append(label);
  btn.onclick = run;
  parent.append(btn);
  return btn;
}

// All controls, including the bottom shortcuts, read from the same scene
// parameters. Presets and resets can update several values in one refresh.
export class ControlPanel {
  private readonly fields: (() => void)[] = [];
  constructor(
    readonly body: HTMLElement, readonly dock: HTMLElement,
    readonly quick: HTMLElement, private readonly invalidate: () => void,
  ) {}

  refresh() {
    for (const sync of this.fields) sync();
    this.invalidate();
  }

  button(label: string, action: () => void, symbol?: IconName, parent = this.body) {
    return button(parent, label, () => { action(); this.refresh(); }, symbol);
  }

  bind<T extends object>(params: T, change: (key: keyof T) => void) {
    let group = this.body;
    const set = <K extends keyof T>(key: K, value: T[K]) => {
      params[key] = value;
      change(key);
      this.refresh();
    };
    const row = (key: string, label: string, kind: string) => {
      const line = document.createElement('label');
      line.className = 'lab-row lab-' + kind;
      line.append(label);
      const input = document.createElement('input');
      input.type = kind;
      input.name = input.dataset.param = key;
      input.setAttribute('aria-label', label);
      line.append(input);
      group.append(line);
      return { input, line };
    };
    return {
      group: (label: string, open = true) => {
        const section = document.createElement('details');
        section.open = open;
        const summary = document.createElement('summary');
        summary.textContent = label;
        summary.insertAdjacentHTML('beforeend', icon('arrow'));
        section.append(summary);
        this.body.append(section);
        group = section;
      },
      range: <K extends Key<T, number>>(key: K, label: string, min: number, max: number, step: number, unit = '') => {
        const { input, line } = row(key, label, 'range');
        input.min = String(min);
        input.max = String(max);
        input.step = String(step);
        const decimals = String(step).split('.')[1]?.length ?? 0;
        const output = document.createElement('output');
        line.append(output);
        this.fields.push(() => {
          const value = Number(params[key]);
          const text = value.toFixed(decimals) + unit;
          input.value = String(value);
          input.setAttribute('aria-valuetext', text);
          output.value = text;
        });
        input.oninput = () => set(key, input.valueAsNumber as T[K]);
        return input;
      },
      toggle: <K extends Key<T, boolean>>(key: K, label: string) => {
        const { input } = row(key, label, 'checkbox');
        this.fields.push(() => { input.checked = Boolean(params[key]); });
        input.onchange = () => set(key, input.checked as T[K]);
        return input;
      },
      color: <K extends Key<T, string>>(key: K, label: string) => {
        const { input, line } = row(key, label, 'color');
        const output = document.createElement('output');
        line.insertBefore(output, input);
        this.fields.push(() => { output.value = input.value = String(params[key]); });
        input.oninput = () => set(key, input.value as T[K]);
      },
      select: <K extends keyof T & string>(
        key: K, label: string, options: readonly Option<T[K]>[], stepLabels?: [string, string],
      ) => {
        const line = document.createElement('div');
        line.className = 'lab-row';
        const title = document.createElement('label');
        title.textContent = label;
        const select = document.createElement('select');
        select.id = title.htmlFor = 'lab-' + key;
        select.name = select.dataset.param = key;
        for (const [value, text] of options) select.add(new Option(text, String(value)));
        this.fields.push(() => { select.value = String(params[key]); });
        select.onchange = () => set(key, options[select.selectedIndex][0]);
        line.append(title);
        if (stepLabels) {
          const stepper = document.createElement('div');
          stepper.className = 'lab-stepper';
          const step = (by: number) => set(key, options[select.selectedIndex + by][0]);
          const lower = button(stepper, '−', () => step(-1));
          stepper.append(select);
          const higher = button(stepper, '+', () => step(1));
          lower.setAttribute('aria-label', stepLabels[0]);
          higher.setAttribute('aria-label', stepLabels[1]);
          this.fields.push(() => {
            lower.disabled = select.selectedIndex === 0;
            higher.disabled = select.selectedIndex === options.length - 1;
          });
          line.append(stepper);
        } else line.append(select);
        group.append(line);
        return select;
      },
      presets: <K extends keyof T & string>(key: K, label: string, options: readonly Option<T[K]>[]) => {
        this.dock.setAttribute('aria-label', label);
        this.dock.dataset.param = key;
        for (const [value, text, symbol] of options) {
          const btn = button(this.dock, text, () => set(key, value), symbol);
          btn.dataset.choice = String(value);
          this.fields.push(() => btn.setAttribute('aria-pressed', String(params[key] === value)));
        }
      },
      shortcut: <K extends Key<T, boolean>>(key: K, label: string, symbol: IconName) => {
        const btn = button(this.quick, label, () => set(key, !params[key] as T[K]), symbol);
        btn.dataset.toggle = key;
        this.fields.push(() => btn.setAttribute('aria-pressed', String(params[key])));
        return btn;
      },
    };
  }
}
