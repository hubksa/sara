// أدوات واجهة مشتركة: إنشاء العناصر، التنبيه العابر، ونافذة التأكيد.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}

let toastTimer;
export function toast(message, { error = false } = {}) {
  const t = document.getElementById('toast');
  t.textContent = message;
  t.classList.toggle('is-error', error);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, error ? 5000 : 3000);
}

// نافذة تأكيد بسيطة تعيد true عند الموافقة.
export function confirmDialog({ title, body = '', confirmText, danger = false }) {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'dialog', 'aria-labelledby': 'dlg-title' },
      h('h2', { id: 'dlg-title', class: 'dialog-title', text: title }),
      body ? h('p', { class: 'dialog-body', text: body }) : null,
      h('div', { class: 'dialog-actions' },
        h('button', { type: 'button', class: `btn ${danger ? 'btn-danger-solid' : 'btn-primary'}`, 'data-ok': true, text: confirmText }),
        h('button', { type: 'button', class: 'btn btn-quiet', 'data-cancel': true, text: 'إلغاء' })));
    const done = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    dlg.querySelector('[data-ok]').addEventListener('click', () => done(true));
    dlg.querySelector('[data-cancel]').addEventListener('click', () => done(false));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(false); });
    document.body.append(dlg);
    dlg.showModal();
  });
}

// نافذة إدخال نص تعيد القيمة الجديدة، أو null عند الإلغاء.
export function promptDialog({ title, label, value = '', confirmText, maxLength = 100 }) {
  return new Promise((resolve) => {
    const input = h('input', { id: 'prompt-input', type: 'text', value, maxlength: maxLength, autocomplete: 'off' });
    const ok = h('button', { type: 'submit', class: 'btn btn-primary', 'data-ok': true, text: confirmText });
    const form = h('form', { method: 'dialog', class: 'form' },
      h('label', { class: 'field' }, h('span', { class: 'field-label', text: label }), input),
      h('div', { class: 'dialog-actions' }, ok, h('button', { type: 'button', class: 'btn btn-quiet', 'data-cancel': true, text: 'إلغاء' })));
    const dlg = h('dialog', { class: 'dialog', 'aria-labelledby': 'dlg-title' }, h('h2', { id: 'dlg-title', class: 'dialog-title', text: title }), form);
    const sync = () => { ok.disabled = !input.value.trim(); };
    input.addEventListener('input', sync);
    sync();
    const done = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    form.addEventListener('submit', (e) => { e.preventDefault(); if (input.value.trim()) done(input.value.trim()); });
    form.querySelector('[data-cancel]').addEventListener('click', () => done(null));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); done(null); });
    document.body.append(dlg);
    dlg.showModal();
    input.select();
  });
}
