const DARK = `
  color-scheme:dark;
  --bg:#161618;--surface:#1c1c1f;--field:#26262a;--hover:#303035;--border:#333338;--strong-border:#55555c;
  --ink:#ececee;--muted:#a2a2aa;--accent:#80b1ee;--action:#ececee;--action-ink:#161618;--action-hover:#fff;
  --positive:#75d69b;--negative:#ff9b92;--warning:#efbb70;
  --series-0:#9ab3f5;--series-1:#66c6a1;--series-2:#f4b777;--series-3:#da9fea;
  --series-4:#fa9292;--series-5:#70cce7;--series-6:#d8cd6d;--series-7:#b0bacb;
`

const SVG_PAINTS = {
  primary: 'ink', secondary: 'muted', success: 'positive', danger: 'negative', warning: 'warning', accent: 'accent',
  surface: 'field', 'surface-secondary': 'surface', 'surface-tertiary': 'hover',
}

// These rules only travel with the standalone document and the gallery it downloads.
export const EXPORT_THEME_CSS = `
:root{
  color-scheme:light;
  --bg:#fff;--surface:#fff;--field:#f4f4f5;--hover:#ebebed;--border:#e4e4e7;--strong-border:#c4c4c9;
  --ink:#1b1b1d;--muted:#5f5f66;--accent:#1a56a6;--action:#1b1b1d;--action-ink:#fff;--action-hover:#3a3a3d;
  --positive:#215e3f;--negative:#a32928;--warning:#825009;
  --series-0:#3457a4;--series-1:#167156;--series-2:#9b510e;--series-3:#8c408e;
  --series-4:#b82b3f;--series-5:#13667e;--series-6:#756508;--series-7:#5a6278;
}
:root[data-theme=dark]{${DARK}}
@media(prefers-color-scheme:dark){:root:not([data-theme]){${DARK}}}
:root{background:var(--bg);color:var(--ink);font:16px/1.65 system-ui,-apple-system,sans-serif}
:root{ ${Object.entries(SVG_PAINTS).map(([token, variable]) => `--dil-paint-${token}:var(--${variable});`).join('')} }
*{box-sizing:border-box}
body{margin:0}
button,select{font:inherit;color:inherit}
button,select{border:1px solid var(--strong-border);border-radius:6px;background:var(--surface);padding:6px 12px;font-size:.875rem;cursor:pointer}
button:hover:not(:disabled),select:hover:not(:disabled){background:var(--field)}
button:disabled,select:disabled{opacity:.62;cursor:wait}
:where(a,button,select,summary,input):focus-visible{outline:2px solid var(--accent);outline-offset:3px}
a{color:var(--accent);text-underline-offset:.2em}
.theme-picker{display:flex;align-items:center;gap:8px;color:var(--muted);font-size:.8rem}
.theme-picker select{padding:3px 8px;font-size:.8rem;color:var(--ink)}
.dil{color-scheme:inherit;color:var(--ink);background:var(--surface)}
.dil-card,.dil-code-block{background:var(--surface);border-color:var(--border)}
.dil-caption,.dil-label{color:var(--muted)}
.dil-badge,.dil-track{background:var(--field)}
.dil-quote,.dil-divider,.dil-cell{border-color:var(--border)}
.dil-slider{accent-color:var(--accent)}
.dil-track-fill{background:var(--accent)}
.dil-vector{color:var(--ink)}
${['fill', 'stroke', 'stop-color'].flatMap(paint => Object.keys(SVG_PAINTS).map(token =>
  `[data-dil-${paint}="${token}"]{${paint}:var(--dil-paint-${token})}`,
)).join('\n')}
.dil-chart text{fill:var(--muted)}
.dil-chart line{stroke:var(--border)}
.dil-chart path[fill=none]{stroke:var(--strong-border)}
.dil-point:focus,.dil-point:hover{stroke:var(--ink)}
[data-dil-background=surface]{background:var(--field)!important}
[data-dil-background=surface-secondary]{background:var(--surface)!important}
[data-dil-background=surface-tertiary]{background:var(--hover)!important}
[data-dil-border]{border-color:var(--border)!important}
[data-dil-ink=primary]{color:var(--ink)!important}
[data-dil-ink=secondary]{color:var(--muted)!important}
[data-dil-ink=success]{color:var(--positive)!important}
[data-dil-ink=danger]{color:var(--negative)!important}
[data-dil-ink=warning]{color:var(--warning)!important}
[data-dil-ink=accent]{color:var(--accent)!important}
${Array.from({ length: 8 }, (_, i) => `[data-dil-series="${i}"]{--plot-color:var(--series-${i})}`).join('\n')}
.dil-chart polyline[data-dil-series]{stroke:var(--plot-color)}
.dil-chart circle[data-dil-series]{fill:var(--plot-color)}
.dil-swatch[data-dil-series]{background:var(--plot-color)!important}
`

export const EXPORT_PAGE_CSS = `
main{width:min(100%,57rem);margin:auto;padding:0 clamp(16px,4.7vw,44px) 64px;overflow-wrap:anywhere}
.page-header{padding:16px 0 24px;border-bottom:1px solid var(--border)}
.page-top{display:flex;justify-content:flex-end}
.page-header h1{margin:8px 0 8px;line-height:1.25;font-size:clamp(1.5rem,4vw,2rem);text-wrap:balance}
.page-meta{display:flex;flex-wrap:wrap;gap:3px 16px;margin:0;color:var(--muted);font-size:.86rem}
.export-note,.omissions,.attachments,#export-status{color:var(--muted);font-size:.85rem}
.export-note{margin:8px 0 0}.export-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
.export-actions .primary{color:var(--action-ink);background:var(--action);border-color:transparent}
.export-actions .primary:hover:not(:disabled){background:var(--action-hover)}
#export-status{margin:0}#export-status:not(:empty),.omissions{margin-top:10px}.omissions summary{cursor:pointer}
.turn{padding:24px 0;scroll-margin-top:12px}.turn+.turn{border-top:1px solid var(--border)}
.turn-role{margin:0 0 8px;color:var(--muted);font-size:.85rem;font-weight:600}
.turn-user .turn-content{padding:12px 16px;background:var(--field);border-radius:8px}
.turn-content>:first-child{margin-top:0}.turn-content>:last-child{margin-bottom:0}
.turn-content :where(h1,h2,h3,h4,h5,h6):not(.export-figure *){line-height:1.3;text-wrap:balance}
.turn-content h1{font-size:1.45rem}.turn-content h2{font-size:1.27rem}.turn-content h3{font-size:1.1rem}
.turn-content pre:not(.export-figure *){overflow:auto;padding:12px 14px;background:var(--field);border:1px solid var(--border);border-radius:8px}
.turn-content code:not(.export-figure *){font:85% ui-monospace,monospace}
.turn-content :where(:not(pre)>code):not(.export-figure *){background:var(--field);border-radius:4px;padding:.12em .3em}
.turn-content blockquote:not(.export-figure *){margin-inline:0;padding-left:13px;border-left:3px solid var(--strong-border);color:var(--muted)}
.widget-omission{margin-block:24px;padding:16px 20px;border:1px solid var(--warning);border-radius:10px;background:color-mix(in srgb,var(--warning) 10%,var(--surface));color:var(--ink);scroll-margin-top:24px}
.widget-omission p{margin:0}
.widget-omission p:first-child{margin-bottom:4px;color:var(--warning);font-size:1.125rem}
.widget-omission a{display:inline-flex;align-items:center;min-height:44px;margin-top:12px;padding:4px 12px;border:1px solid var(--warning);border-radius:6px;background:var(--surface);color:var(--ink);font-weight:600;text-decoration:none}
.widget-omission a:hover{text-decoration:underline}
.turn-content hr:not(.export-figure *),.footnotes{border:0;border-top:1px solid var(--border)}
.footnotes{font-size:.9em}.turn-content .task-list-item{list-style:none}.turn-content .task-list-item input{margin-inline-end:.5em}
.table-scroll{overflow:auto}.table-scroll table{border-collapse:collapse}.table-scroll :is(th,td){border:1px solid var(--border);padding:5px 10px}
.table-scroll th{background:var(--field)}.turn-content math[display=block]{overflow-x:auto;max-width:100%;padding-block:.35em}
.export-figure{margin:24px 0;padding:12px max(8px,2%);background:var(--surface);border:1px solid var(--border);border-radius:8px;scroll-margin-top:12px}
.export-figure h3,.attachments h3{margin:0 0 8px;color:var(--muted);font-size:.85rem;line-height:1.4;font-weight:600}
.export-figure [data-export-figure-body]{overflow:auto}.export-figure button{margin-top:9px;padding:3px 8px;font-size:.75rem}
.attachments{margin-top:14px}.attachments ul{margin:0;padding-inline-start:20px}
`

export const EXPORT_THEME_SCRIPT = `
(() => {
  const root = document.documentElement;
  const key = 'kona-export-theme';
  const valid = value => value === 'system' || value === 'light' || value === 'dark';
  let theme = root.dataset.theme || 'system';
  try {
    const stored = localStorage.getItem(key);
    if (valid(stored)) theme = stored;
  } catch { /* Local files may not have storage access. */ }
  const apply = value => {
    if (value === 'system') root.removeAttribute('data-theme');
    else root.dataset.theme = value;
  };
  apply(theme);
  document.addEventListener('DOMContentLoaded', () => {
    const control = document.getElementById('export-theme');
    control.value = theme;
    control.disabled = false;
    control.addEventListener('change', () => {
      if (!valid(control.value)) return;
      apply(control.value);
      try { localStorage.setItem(key, control.value); } catch { /* Storage is optional. */ }
    });
  }, { once: true });
})();
`
