// Shared frontend helpers for SmartScribe

const SESSION_LABELS = {
  morning: 'Morning (09:30 AM – 12:30 PM)',
  afternoon: 'Afternoon (02:00 PM – 05:00 PM)',
  evening: 'Evening (05:30 PM – 08:00 PM)'
};

const SESSION_SHORT = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening'
};

const ASSISTANCE_LABELS = {
  writing: 'Writing only',
  reading: 'Reading only',
  both: 'Both (Write & Read)'
};

const LEVEL_LABELS = {
  secondary: 'Secondary (SSC / Class 10)',
  higher_secondary: 'Higher Secondary (HSC / Class 12)',
  undergraduate: 'Undergraduate (Degree)',
  postgraduate: 'Postgraduate / Competitive'
};

const QUAL_LABELS = {
  higher_secondary: 'Higher Secondary (HSC / Class 12)',
  graduate: 'Graduate (B.A. / B.Sc. / B.Com)',
  postgraduate: 'Postgraduate (M.A. / M.Sc. / M.Com)'
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateDisplay(dateStr) {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d).padStart(2, '0')} ${months[m - 1]} ${y}`;
}

function formatDateTimeDisplay(dtStr) {
  if (!dtStr) return '';
  const d = new Date(dtStr);
  if (Number.isNaN(d.getTime())) return dtStr;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function statusBadgeHtml(status) {
  const map = {
    Accepted: { cls: 'ss-badge-success', icon: 'check_circle', text: 'Accepted' },
    Completed: { cls: 'ss-badge-info', icon: 'task_alt', text: 'Completed' },
    Offered: { cls: 'ss-badge-warning', icon: 'schedule', text: 'Offered' },
    Pending: { cls: 'ss-badge-warning', icon: 'pending', text: 'Pending' },
    Cancelled: { cls: 'ss-badge-neutral', icon: 'cancel', text: 'Cancelled' },
    'No Volunteer Found': { cls: 'ss-badge-error', icon: 'error', text: 'No Volunteer Found' }
  };
  const info = map[status] || { cls: 'ss-badge-neutral', icon: 'info', text: status };
  return `<span class="ss-badge ${info.cls}" role="status"><span class="material-symbols-outlined icon-sm" aria-hidden="true">${info.icon}</span><span>${escapeHtml(info.text)}</span></span>`;
}

function showBanner(elId, message, type = 'info') {
  const el = document.getElementById(elId);
  if (!el) return;
  const icons = { info: 'info', success: 'check_circle', warning: 'warning', error: 'error' };
  el.className = `ss-alert ss-alert-${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `<span class="material-symbols-outlined shrink-0 mt-1" aria-hidden="true">${icons[type] || 'info'}</span><div>${escapeHtml(message)}</div>`;
  el.classList.remove('d-none');
}

function hideBanner(elId) {
  const el = document.getElementById(elId);
  if (el) el.classList.add('d-none');
}

async function apiFetch(url, options = {}) {
  const opts = { credentials: 'same-origin', ...options };
  if (opts.body && !(opts.body instanceof FormData) && !opts.headers?.['Content-Type']) {
    opts.headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    opts.body = JSON.stringify(opts.body);
  }
  const res = await fetch(url, opts);
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function loadCurrentUser() {
  try {
    const data = await apiFetch('/api/auth/me');
    const userNameEl = document.getElementById('nav-user-name');
    if (userNameEl && data.user) {
      userNameEl.textContent = data.user.full_name;
    }
    return data.user;
  } catch {
    return null;
  }
}

async function signOut() {
  try {
    const data = await apiFetch('/api/auth/logout', { method: 'POST' });
    window.location.href = data.redirect || '/';
  } catch {
    window.location.href = '/';
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const logoutBtns = document.querySelectorAll('[data-logout-btn]');
  logoutBtns.forEach((btn) => btn.addEventListener('click', signOut));
});
