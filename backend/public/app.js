const {
  ADMIN_AVATAR_URL,
  CORRIDOR_BENCHMARKS,
  COUNTRY_RULES,
  SVG,
  DECK_12,
  NAV_PAGES,
} = window.NEXA_DATA;

const AUTH_STORAGE_KEY = 'nexamove_jwt_session_v1';

const DEPT_OVERVIEW_META = [
  { key: 'Technology', short: 'Tech', pct: 98, icon: SVG.deptTech },
  { key: 'Sales', short: 'Sales', pct: 96, icon: SVG.deptSales },
  { key: 'Marketing', short: 'Marketing', pct: 97, icon: SVG.deptMarketing },
  { key: 'HR & Mobility', short: 'HR', pct: 95, icon: SVG.deptHr },
];

function emptyState() {
  return {
    organization: null,
    users: [],
    expatriates: [],
    ops: {
      dailyActivities: [],
      departments: [],
      partners: [],
      tasks: [],
      issues: [],
      sops: [],
      cxTickets: [],
    },
    vault: { documents: [], checklist: [] },
    costProjections: [],
    notifications: [],
    auditLogs: [],
  };
}

let authSession = null;
let state = emptyState();
let liveLatencyMs = 120;
let oauthProviders = { google: false, apple: false };
let isRegisterMode = false;
let currentPage = 'dashboard';
let opsSubTab = 'DAILY_OPS';
let showAllActivities = false;
let partnerTab = 'Client';
let partnerSearch = '';
let taskSubTab = 'MY_TASKS';
let taskFilter = 'ALL';
let selectedExpatId = '';
let currentSlide = 0;
let pendingUploadDocId = null;
let serverWfaResult = null;
let wfaState = { targetCountry: 'Germany', plannedDays: 21, activity: 'REMOTE_WORK' };
let costState = { city: 'London (UK)', tier: 'LONG_TERM', family: 'COUPLE', baseSalary: 120000, taxEqualized: true };

function isAdmin() {
  return Boolean(authSession && authSession.user && authSession.user.role === 'ADMIN');
}

function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function showToast(msg, isError = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = `fixed bottom-20 lg:bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl text-xs font-bold shadow-xl anim-toast ${isError ? 'bg-rose-600 text-white' : 'bg-slate-900 text-white'}`;
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => t.classList.add('hidden'), 3000);
}

function setAuthError(msg) {
  const box = document.getElementById('authError');
  box.textContent = msg || '';
  box.classList.toggle('hidden', !msg);
}

async function apiCall(path, method = 'GET', body = null, skipAuthRedirect = false) {
  const headers = { 'Content-Type': 'application/json' };
  if (authSession && authSession.token) headers.Authorization = `Bearer ${authSession.token}`;
  const opts = { method, headers };
  if (body !== null) opts.body = JSON.stringify(body);

  const t0 = performance.now();
  const res = await fetch(path, opts);
  liveLatencyMs = Math.max(12, Math.round(performance.now() - t0));

  let data = null;
  try { data = await res.json(); } catch (_e) { data = {}; }

  if (res.status === 401 && !skipAuthRedirect) {
    handleLogout('Session expired. Please log in again.');
    throw new Error(data.error || 'Session expired');
  }
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
  return data;
}

async function checkBackendHealth() {
  const desktopBadge = document.getElementById('authApiBadge');
  const mobileBadge = document.getElementById('authApiBadgeMobile');
  try {
    const res = await fetch('/api/health');
    const data = await res.json();
    if (res.ok && data.status === 'ok') {
      if (data.latencyMs) liveLatencyMs = data.latencyMs;
      if (desktopBadge) {
        desktopBadge.textContent = `● PostgreSQL Live (${liveLatencyMs}ms)`;
        desktopBadge.className = 'font-bold text-emerald-300';
      }
      if (mobileBadge) mobileBadge.textContent = '● DB Online';
      return;
    }
  } catch (_e) {}
  if (desktopBadge) {
    desktopBadge.textContent = '● Database Setup Required';
    desktopBadge.className = 'font-bold text-amber-300';
  }
  if (mobileBadge) mobileBadge.textContent = '● Offline';
}

function saveSession() {
  try { localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(authSession)); } catch (_e) {}
}

async function loadWorkspace(animate = true) {
  try {
    const data = await apiCall('/api/state', 'GET');
    state = data || emptyState();
    if (state.expatriates.length > 0 && !state.expatriates.some((e) => e.id === selectedExpatId)) {
      selectedExpatId = state.expatriates[0].id;
    } else if (state.expatriates.length === 0) {
      selectedExpatId = '';
    }
    renderApp(animate);
  } catch (err) {
    showToast(err.message || 'Failed to sync workspace', true);
  }
}

function togglePasswordVisibility() {
  const inp = document.getElementById('authPassword');
  const slash = document.getElementById('eyeSlashLine');
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  slash.style.display = show ? 'none' : 'block';
}

function toggleRegisterMode() {
  isRegisterMode = !isRegisterMode;
  setAuthError('');
  document.getElementById('registerFields').classList.toggle('hidden', !isRegisterMode);
  document.getElementById('forgotRow').classList.toggle('hidden', isRegisterMode);
  document.getElementById('authCompany').required = isRegisterMode;
  document.getElementById('authFullName').required = isRegisterMode;
  document.getElementById('authHeading').textContent = isRegisterMode ? 'Create workspace' : 'Welcome back';
  document.getElementById('authSubheading').textContent = isRegisterMode ? 'Launch your isolated NexaMove organization' : 'Enter your details below';
  document.getElementById('authSubmitBtn').textContent = isRegisterMode ? 'Create Organization' : 'Log in';
  document.getElementById('authSwitchPrompt').textContent = isRegisterMode ? 'Already have an account?' : "Don't have an account?";
  document.getElementById('authSwitchLink').textContent = isRegisterMode ? 'Log in' : 'Register';
}

async function loadOAuthProviders() {
  try {
    const res = await fetch('/api/auth/providers');
    if (res.ok) oauthProviders = await res.json();
  } catch (_e) {}
}

function startOAuth(provider) {
  setAuthError('');
  if (!oauthProviders[provider]) {
    const name = provider === 'google' ? 'Google' : 'Apple';
    setAuthError(`${name} Sign-In is not configured yet. Add ${name.toUpperCase()} OAuth environment variables in Vercel.`);
    return;
  }
  window.location.href = `/api/auth/${provider}`;
}

async function handleAuthSubmit(e) {
  e.preventDefault();
  setAuthError('');
  const btn = document.getElementById('authSubmitBtn');
  const email = document.getElementById('authEmail').value.trim();
  const password = document.getElementById('authPassword').value;
  const companyName = document.getElementById('authCompany').value.trim();
  const fullName = document.getElementById('authFullName').value.trim();

  btn.disabled = true;
  btn.textContent = isRegisterMode ? 'Creating workspace...' : 'Signing in...';

  try {
    const endpoint = isRegisterMode ? '/api/auth/register' : '/api/auth/login';
    const payload = isRegisterMode ? { email, password, fullName, companyName } : { email, password };
    const result = await apiCall(endpoint, 'POST', payload, true);
    authSession = { token: result.token, user: result.user };
    saveSession();
    currentPage = isAdmin() ? 'dashboard' : 'employee_visa';
    document.getElementById('authView').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');
    await loadWorkspace(true);
    showToast(isRegisterMode ? 'Organization workspace created' : `Welcome back, ${result.user.fullName}`);
  } catch (err) {
    setAuthError(err.message || 'Authentication failed');
  } finally {
    btn.disabled = false;
    btn.textContent = isRegisterMode ? 'Create Organization' : 'Log in';
  }
}

function handleLogout(msg) {
  authSession = null;
  state = emptyState();
  selectedExpatId = '';
  try { localStorage.removeItem(AUTH_STORAGE_KEY); } catch (_e) {}
  document.getElementById('appShell').classList.add('hidden');
  document.getElementById('authView').classList.remove('hidden');
  if (msg) showToast(msg);
}

function getExpat() { return state.expatriates.find((e) => e.id === selectedExpatId) || state.expatriates[0] || null; }
function daysLeft(iso) { return iso ? Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000) : 0; }
function hostDaysFor(exp) { return (exp.travelRecords || []).filter((t) => String(t.country).toLowerCase() === String(exp.hostCountry).toLowerCase()).reduce((s, r) => s + Number(r.durationDays || 0), 0); }
function budgetFor(exp) { return Number(exp.budgetHousing || 0) + Number(exp.budgetFlights || 0) + Number(exp.budgetShipping || 0) + Number(exp.budgetSettling || 0); }
function spentFor(exp) { return (exp.expenseClaims || []).filter((c) => c.status !== 'REJECTED').reduce((s, c) => s + Number(c.amountInUSD || 0), 0); }

function normalizePriority(p) {
  const u = String(p || 'MEDIUM').toUpperCase();
  if (u === 'CRITICAL' || u === 'HIGH') return 'HIGH';
  if (u === 'LOW') return 'LOW';
  return 'MEDIUM';
}

function getPartnerLogo(name) {
  const n = String(name || '').toLowerCase();
  if (n.includes('microsoft')) return SVG.brandMicrosoft;
  if (n.includes('google')) return SVG.brandGoogle;
  if (n.includes('amazon')) return SVG.brandAmazon;
  if (n.includes('tata') || n.includes('tcs')) return SVG.brandTata;
  const initials = String(name || 'NM').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return `<div class="w-7 h-7 rounded-lg bg-nexa-tile text-nexa-blue font-extrabold text-[11px] flex items-center justify-center shrink-0">${esc(initials)}</div>`;
}

function downloadCsv(filename, headers, rows) {
  const escapeCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(`Exported ${filename}`);
}

function exportFleetCsv() {
  downloadCsv(
    'nexamove-expatriates.csv',
    ['Employee ID', 'Full Name', 'Email', 'Department', 'Origin', 'Host Country', 'City', 'Permit', 'Tax Days', 'Schengen Days'],
    state.expatriates.map((e) => [
      e.employeeId, e.fullName, e.email, e.department, e.originCountry, e.hostCountry, e.city,
      e.workPermits[0]?.permitType || '', hostDaysFor(e), e.schengenUsedDays,
    ])
  );
}

function exportClaimsCsv() {
  const claims = state.expatriates.flatMap((e) => e.expenseClaims.map((c) => ({ ...c, expatName: e.fullName })));
  downloadCsv(
    'nexamove-expense-claims.csv',
    ['Employee', 'Title', 'Vendor', 'Category', 'Currency', 'Amount', 'USD Value', 'Status'],
    claims.map((c) => [c.expatName, c.title, c.vendor, c.category, c.currency, c.amount, c.amountInUSD, c.status])
  );
}

function exportPartnersCsv() {
  downloadCsv(
    'nexamove-clients-vendors.csv',
    ['Organization', 'Type', 'Category', 'SLA', 'KYB Status'],
    state.ops.partners.map((p) => [p.name, p.type, p.category, p.sla, p.status])
  );
}

function exportTasksCsv() {
  downloadCsv(
    'nexamove-tasks.csv',
    ['Title', 'Assignee', 'Priority', 'Due', 'Completed'],
    state.ops.tasks.map((t) => [t.title, t.assignee, t.priority, t.due, t.done ? 'YES' : 'NO'])
  );
}

function handleGlobalSearch(raw) {
  const box = document.getElementById('globalSearchResults');
  const q = String(raw || '').trim().toLowerCase();
  if (!q) {
    box.classList.add('hidden');
    return;
  }
  const hits = [];
  state.expatriates.forEach((e) => {
    if (e.fullName.toLowerCase().includes(q) || e.hostCountry.toLowerCase().includes(q) || e.employeeId.toLowerCase().includes(q)) {
      hits.push({ type: 'Expat', label: `${e.fullName} (${e.hostCountry})`, action: `selectExpat('${esc(e.id)}');navigate('employee_visa')` });
    }
  });
  state.ops.partners.forEach((p) => {
    if (p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)) {
      hits.push({ type: p.type, label: `${p.name} — ${p.category}`, action: `partnerTab='${p.type === 'Client' ? 'Client' : 'Vendor'}';navigate('clients_vendors')` });
    }
  });
  state.ops.tasks.forEach((t) => {
    if (t.title.toLowerCase().includes(q) || t.assignee.toLowerCase().includes(q)) {
      hits.push({ type: 'Task', label: t.title, action: `navigate('tasks_kpis')` });
    }
  });
  state.ops.sops.forEach((s) => {
    if (s.title.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)) {
      hits.push({ type: 'SOP', label: `${s.code}: ${s.title}`, action: `navigate('sops_docs')` });
    }
  });

  box.innerHTML = hits.length
    ? hits.slice(0, 8).map((h) => `
        <button onclick="${h.action};document.getElementById('globalSearchResults').classList.add('hidden');document.getElementById('globalSearchInput').value='';" class="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 flex items-center justify-between gap-2 text-xs">
          <span class="font-semibold text-slate-800 truncate">${esc(h.label)}</span>
          <span class="px-2 py-0.5 rounded bg-blue-50 text-nexa-blue font-bold text-[10px] shrink-0">${esc(h.type)}</span>
        </button>
      `).join('')
    : '<div class="px-3.5 py-3 text-xs text-slate-500">No matching records found.</div>';
  box.classList.remove('hidden');
}

document.addEventListener('click', (e) => {
  const inp = document.getElementById('globalSearchInput');
  const box = document.getElementById('globalSearchResults');
  if (inp && box && !inp.contains(e.target) && !box.contains(e.target)) box.classList.add('hidden');
});

function selectExpat(id) {
  selectedExpatId = id;
  serverWfaResult = null;
  renderApp(false);
}

function navigate(pageId) {
  const target = NAV_PAGES.find((p) => p.id === pageId);
  currentPage = target && target.adminOnly && !isAdmin() ? 'employee_visa' : pageId;
  toggleSidebar(false);
  renderApp(true);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function toggleSidebar(open) {
  document.getElementById('sidebar').classList.toggle('-translate-x-full', !open);
  document.getElementById('sidebarBackdrop').classList.toggle('hidden', !open);
}

function openExpatModal(expatId = null) {
  const existing = expatId ? state.expatriates.find((e) => e.id === expatId) : null;
  document.getElementById('inExpatId').value = existing ? existing.id : '';
  document.getElementById('expatModalTitle').textContent = existing ? `Edit ${existing.fullName}` : 'Onboard New Expatriate';
  document.getElementById('expatSubmitBtn').textContent = existing ? 'Save Changes' : 'Save Expatriate';
  document.getElementById('inExpatName').value = existing ? existing.fullName : '';
  document.getElementById('inExpatEmail').value = existing ? existing.email : '';
  document.getElementById('inExpatDept').value = existing ? existing.department : 'Engineering';
  document.getElementById('inExpatTitle').value = existing ? existing.jobTitle : 'Senior Specialist';
  document.getElementById('inExpatOrigin').value = existing ? existing.originCountry : 'India';
  document.getElementById('inExpatHost').value = existing ? existing.hostCountry : 'United Kingdom';
  document.getElementById('inExpatCity').value = existing ? existing.city : 'London';
  document.getElementById('inExpatPermit').value = existing ? (existing.workPermits[0]?.permitType || '') : 'Skilled Worker Visa';
  document.getElementById('inExpatPermit').disabled = Boolean(existing);
  document.getElementById('expatPasswordWrap').classList.toggle('hidden', Boolean(existing));
  document.getElementById('inExpatPassword').value = '';
  document.getElementById('expatModal').classList.remove('hidden');
}

function openPermitModal(permitId) {
  let found = null;
  state.expatriates.forEach((e) => {
    const p = e.workPermits.find((x) => x.id === permitId);
    if (p) found = p;
  });
  if (!found) return;
  document.getElementById('inPermitId').value = found.id;
  document.getElementById('inPermitType').value = found.permitType;
  document.getElementById('inPermitExpiry').value = found.expiryDate ? found.expiryDate.slice(0, 10) : '';
  document.getElementById('inPermitNotes').value = found.counselNotes || '';
  document.getElementById('permitModal').classList.remove('hidden');
}

function openModal(id) {
  if (id === 'travelModal' || id === 'expenseModal') {
    const exp = getExpat();
    if (!exp) {
      showToast('Onboard an expatriate first', true);
      return;
    }
    if (id === 'travelModal') document.getElementById('inTrCountry').value = exp.hostCountry;
  }
  if (id === 'partnerModal') {
    document.getElementById('partnerModalTitle').textContent = partnerTab === 'Client' ? 'Add Enterprise Client' : 'Add Relocation Vendor';
    document.getElementById('inPrtType').value = partnerTab === 'Client' ? 'Client' : 'Vendor';
  }
  document.getElementById(id).classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}

function renderShell() {
  const admin = isAdmin();
  document.getElementById('sidebarOrgName').textContent = (state.organization && state.organization.name) || 'NexaMove Org';
  document.getElementById('sidebarRoleBadge').textContent = admin ? 'ADMIN' : 'EXPAT';
  document.getElementById('sidebarRoleBadge').className = admin
    ? 'px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-50 text-nexa-blue'
    : 'px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-teal-50 text-nexa-teal';
  document.getElementById('sessionEmailText').textContent = authSession ? authSession.user.email : '';
  document.getElementById('syncStatusText').textContent = `● PostgreSQL (${liveLatencyMs}ms)`;
  document.getElementById('topNewExpatBtn').classList.toggle('sm:inline-flex', admin);
  document.getElementById('topNewExpatBtn').classList.toggle('hidden', !admin);

  const sel = document.getElementById('expatSelector');
  sel.innerHTML = state.expatriates.length
    ? state.expatriates.map((e) => `<option value="${esc(e.id)}" ${e.id === selectedExpatId ? 'selected' : ''}>${esc(e.fullName)} (${esc(e.hostCountry)})</option>`).join('')
    : '<option value="">No expatriates onboarded</option>';

  document.getElementById('unreadBadge').textContent = state.notifications.filter((n) => !n.read).length;

  const homePage = admin ? 'dashboard' : 'employee_visa';
  document.getElementById('headerBackBtn').classList.toggle('hidden', currentPage === homePage);
  document.getElementById('headerMenuBtn').classList.toggle('hidden', currentPage !== homePage);

  const visiblePages = admin ? NAV_PAGES : NAV_PAGES.filter((p) => !p.adminOnly);
  document.getElementById('sidebarNav').innerHTML = visiblePages.map((p) => `
    <button onclick="navigate('${p.id}')" class="nexa-press w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition ${currentPage === p.id ? 'bg-blue-50 text-nexa-blue border border-blue-100' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}">
      <span>${p.label}</span>
      <span class="text-[10px] font-mono ${currentPage === p.id ? 'text-nexa-blue' : 'text-slate-400'}">${p.num}</span>
    </button>
  `).join('');

  document.getElementById('mTabLabel-2').textContent = admin ? 'Team' : 'Vault';
  document.getElementById('mTabLabel-4').textContent = admin ? 'Tasks' : 'Support';

  const activeTabMap = admin
    ? { dashboard: 'dashboard', ops_team: 'ops_team', relocations: 'relocations', employee_visa: 'relocations', tasks_kpis: 'tasks_kpis' }
    : { employee_visa: 'dashboard', sops_docs: 'ops_team', escalations: 'tasks_kpis' };
  const mobileKey = activeTabMap[currentPage] || 'more';
  ['dashboard', 'ops_team', 'relocations', 'tasks_kpis', 'more'].forEach((k) => {
    const el = document.getElementById(`mTab-${k}`);
    if (!el) return;
    const active = mobileKey === k;
    el.className = `flex flex-col items-center gap-1 transition ${active ? 'text-nexa-blue font-bold' : 'text-slate-500'}`;
    const halo = el.querySelector('.mTab-halo');
    if (halo) halo.className = `mTab-halo px-3 py-1 rounded-xl transition ${active ? 'bg-blue-50' : ''}`;
  });

  const meta = NAV_PAGES.find((p) => p.id === currentPage) || visiblePages[0];
  document.getElementById('pageEyebrow').textContent = meta.eyebrow;
  document.getElementById('pageTitle').textContent = meta.title;
}

function renderApp(animate = true) {
  renderShell();
  const container = document.getElementById('pageContainer');
  const renderers = {
    dashboard: renderDashboard,
    ops_team: renderOpsTeam,
    sla: renderSla,
    clients_vendors: renderClientsVendors,
    tasks_kpis: renderTasksKpis,
    escalations: renderEscalations,
    sops_docs: renderSopsDocs,
    reports: renderReports,
    relocations: renderRelocations,
    employee_visa: renderEmployeeVisa,
    notifications: renderNotifications,
  };
  container.innerHTML = (renderers[currentPage] || renderDashboard)();
  if (animate) {
    container.classList.remove('anim-page');
    void container.offsetWidth;
    container.classList.add('anim-page');
  }
}

function renderDashboard() {
  const doneOps = state.ops.dailyActivities.filter((a) => a.done).length;
  const syncedDepts = state.ops.departments.filter((d) => d.status === 'SYNCED').length;
  const totalExpats = state.expatriates.length;
  const activeRelocations = state.expatriates.filter((e) => e.status !== 'COMPLETED').length;
  const totalTasks = state.ops.tasks.length;
  const doneTasks = state.ops.tasks.filter((t) => t.done).length;
  const slaCompliance = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 98;
  const displayName = (authSession && authSession.user.fullName) || 'Admin';
  const recentAudit = state.auditLogs[0];

  return `
    <div>
      <div class="nexa-wave-bg rounded-3xl px-6 pt-6 pb-16 text-white shadow-lg flex items-center justify-between">
        <div class="flex items-center gap-4">
          <img src="${ADMIN_AVATAR_URL}" alt="Profile" class="h-14 w-14 rounded-full object-cover border-2 border-white/85 shadow-md" />
          <div>
            <h3 class="text-2xl font-extrabold tracking-tight">Hello, ${esc(displayName)}!</h3>
            <p class="text-sm text-blue-100 mt-0.5">${esc((state.organization && state.organization.name) || 'Good Morning')}</p>
          </div>
        </div>
        <button onclick="navigate('notifications')" class="nexa-press p-2.5 rounded-full hover:bg-white/15 transition" aria-label="Notifications">
          ${SVG.bellWhite}
        </button>
      </div>

      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4 -mt-10 px-2 sm:px-4">
        <div onclick="navigate('employee_visa')" style="--d:40ms" class="anim-stagger nexa-lift nexa-press cursor-pointer nexa-card hover:border-nexa-blue rounded-2xl p-5">
          <div class="mb-3.5">${SVG.usersGroup}</div>
          <div class="text-2xl font-extrabold text-slate-900">${totalExpats}</div>
          <div class="text-xs font-medium text-slate-600 mt-1">Total Employees</div>
        </div>
        <div onclick="navigate('relocations')" style="--d:90ms" class="anim-stagger nexa-lift nexa-press cursor-pointer nexa-card hover:border-nexa-blue rounded-2xl p-5">
          <div class="mb-3.5">${SVG.usersGroup}</div>
          <div class="text-2xl font-extrabold text-slate-900">${activeRelocations}</div>
          <div class="text-xs font-medium text-slate-600 mt-1">In Relocation</div>
        </div>
        <div onclick="navigate('sla')" style="--d:140ms" class="anim-stagger nexa-lift nexa-press cursor-pointer nexa-card hover:border-emerald-400 rounded-2xl p-5">
          <div class="mb-3.5">${SVG.powerGreen}</div>
          <div class="text-2xl font-extrabold text-slate-900">99.96%</div>
          <div class="text-xs font-medium text-slate-600 mt-1">Platform Uptime</div>
        </div>
        <div onclick="navigate('sla')" style="--d:190ms" class="anim-stagger nexa-lift nexa-press cursor-pointer nexa-card hover:border-nexa-blue rounded-2xl p-5">
          <div class="mb-3.5">${SVG.slaShield}</div>
          <div class="text-2xl font-extrabold text-slate-900">${slaCompliance}%</div>
          <div class="text-xs font-medium text-slate-600 mt-1">SLA Compliance</div>
        </div>
      </div>
    </div>

    <div>
      <div class="flex justify-between items-center mb-3.5">
        <h3 class="text-base font-extrabold text-slate-900">Quick Actions</h3>
        <button onclick="navigate('tasks_kpis')" class="text-xs font-bold text-nexa-blue hover:underline">View All →</button>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <button onclick="openModal('taskModal')" style="--d:80ms" class="anim-stagger nexa-lift nexa-press nexa-card hover:border-nexa-blue rounded-2xl py-5 px-4 flex flex-col items-center gap-2.5">
          ${SVG.addTask}<span class="text-xs font-semibold text-slate-800">Add Task</span>
        </button>
        <button onclick="navigate('reports')" style="--d:130ms" class="anim-stagger nexa-lift nexa-press nexa-card hover:border-nexa-blue rounded-2xl py-5 px-4 flex flex-col items-center gap-2.5">
          ${SVG.viewReports}<span class="text-xs font-semibold text-slate-800">View Reports</span>
        </button>
        <button onclick="navigate('escalations')" style="--d:180ms" class="anim-stagger nexa-lift nexa-press nexa-card hover:border-nexa-blue rounded-2xl py-5 px-4 flex flex-col items-center gap-2.5">
          ${SVG.trackIssue}<span class="text-xs font-semibold text-slate-800">Track Issue</span>
        </button>
        <button onclick="opsSubTab='TEAM_SYNC';navigate('ops_team')" style="--d:230ms" class="anim-stagger nexa-lift nexa-press nexa-card hover:border-nexa-blue rounded-2xl py-5 px-4 flex flex-col items-center gap-2.5">
          ${SVG.teamSync}<span class="text-xs font-semibold text-slate-800">Team Sync</span>
        </button>
      </div>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div class="space-y-3">
        <h3 class="text-base font-extrabold text-slate-900">Recent Activity</h3>
        <div onclick="navigate('notifications')" class="nexa-lift nexa-press cursor-pointer nexa-card hover:border-nexa-blue rounded-2xl p-4 flex items-center gap-4">
          ${SVG.flightGreen}
          <div class="min-w-0">
            <div class="text-sm font-bold text-slate-900 truncate">${esc(recentAudit ? recentAudit.action.replace(/_/g, ' ') : 'Workspace initialized')}</div>
            <div class="text-xs text-slate-500 mt-0.5">${recentAudit ? new Date(recentAudit.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Just now'}</div>
          </div>
        </div>
        <div onclick="navigate('ops_team')" class="nexa-lift nexa-press cursor-pointer nexa-card hover:border-nexa-blue rounded-2xl p-4 flex items-center gap-4">
          ${SVG.checkBlue}
          <div>
            <div class="text-sm font-bold text-slate-900">${doneOps}/${state.ops.dailyActivities.length} shift ops • ${syncedDepts}/${state.ops.departments.length} synced</div>
            <div class="text-xs text-slate-500 mt-0.5">Live PostgreSQL state</div>
          </div>
        </div>
        <div onclick="navigate('reports')" class="nexa-lift nexa-press cursor-pointer nexa-card hover:border-nexa-blue rounded-2xl p-4 flex items-center gap-4">
          ${SVG.deckTeal}
          <div>
            <div class="text-sm font-bold text-slate-900">12-Pager Executive Deck ready</div>
            <div class="text-xs text-slate-500 mt-0.5">Updated live</div>
          </div>
        </div>
      </div>

      <div class="lg:col-span-2 nexa-card rounded-2xl p-6">
        <div class="flex flex-wrap justify-between items-center gap-2 mb-4">
          <h3 class="text-base font-extrabold text-slate-900">Active Global Mobility Fleet</h3>
          <div class="flex items-center gap-2">
            ${state.expatriates.length ? `<button onclick="exportFleetCsv()" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-700">Export CSV</button>` : ''}
            <button onclick="openExpatModal()" class="text-xs font-bold text-nexa-blue hover:underline">+ Onboard Expat</button>
          </div>
        </div>
        ${state.expatriates.length ? `
          <div class="space-y-3">
            ${state.expatriates.map((exp, i) => {
              const p = exp.workPermits[0] || {};
              const d = daysLeft(p.expiryDate);
              const hDays = hostDaysFor(exp);
              return `
                <div style="--d:${i * 55}ms" class="anim-stagger p-4 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-wrap justify-between items-center gap-3 hover:border-blue-200 transition">
                  <div>
                    <div class="flex items-center gap-2">
                      <span class="text-[11px] font-mono font-bold text-nexa-blue">${esc(exp.employeeId)}</span>
                      <span class="text-sm font-bold text-slate-900">${esc(exp.fullName)}</span>
                    </div>
                    <p class="text-xs text-slate-500 mt-0.5">${esc(exp.originCountry)} → ${esc(exp.hostCountry)} (${esc(exp.city)}) • ${esc(p.permitType || 'Permit')}</p>
                  </div>
                  <div class="flex items-center gap-1.5">
                    <span class="px-2.5 py-1 rounded-full text-[11px] font-bold ${d <= 30 ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}">${d}d Visa</span>
                    <span class="px-2.5 py-1 rounded-full text-[11px] font-bold ${hDays >= 183 ? 'bg-rose-100 text-rose-700' : 'bg-blue-100 text-blue-700'}">${hDays}/183d Tax</span>
                    <button onclick="openExpatModal('${esc(exp.id)}')" class="nexa-press px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-nexa-blue text-xs font-bold text-slate-700">Edit</button>
                    <button onclick="selectExpat('${esc(exp.id)}');navigate('employee_visa')" class="nexa-press px-2.5 py-1 rounded-lg bg-nexa-blue text-xs font-bold text-white">Open</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `
          <div class="rounded-2xl bg-slate-50 border border-dashed border-slate-300 p-8 text-center">
            <p class="text-sm font-bold text-slate-800">Workspace ready for your mobility fleet</p>
            <p class="text-xs text-slate-500 mt-1 mb-5">Onboard your first relocating employee, or load sample enterprise data (Microsoft, Google, Amazon, Tata Consultancy + 3 expats) straight into PostgreSQL.</p>
            <div class="flex flex-wrap justify-center gap-2.5">
              <button onclick="openExpatModal()" class="nexa-press px-4 py-2.5 rounded-xl bg-nexa-blue hover:bg-blue-700 text-white text-xs font-bold">+ Onboard Expatriate</button>
              <button onclick="seedEnterpriseDemoData()" class="nexa-press px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:border-nexa-blue text-slate-800 text-xs font-bold">Load Enterprise Demo Dataset</button>
            </div>
          </div>
        `}
      </div>
    </div>
  `;
}

function renderOpsTeam() {
  const visibleActivities = showAllActivities ? state.ops.dailyActivities : state.ops.dailyActivities.slice(0, 3);
  const deptCards = DEPT_OVERVIEW_META.map((meta) => {
    const match = state.ops.departments.find((d) => d.dept.toLowerCase().includes(meta.short.toLowerCase()));
    const synced = !match || match.status === 'SYNCED';
    return { ...meta, synced, score: synced ? meta.pct : Math.max(88, meta.pct - 3) };
  });

  return `
    <div class="max-w-4xl mx-auto space-y-6">
      <div class="grid grid-cols-2 gap-3 max-w-md mx-auto lg:mx-0">
        <button onclick="opsSubTab='DAILY_OPS';renderApp(true)" class="nexa-press py-3 px-5 rounded-xl text-sm font-bold transition ${opsSubTab === 'DAILY_OPS' ? 'bg-nexa-blue text-white shadow-md shadow-blue-600/20' : 'bg-nexa-soft text-slate-900 hover:bg-blue-100'}">Daily Ops</button>
        <button onclick="opsSubTab='TEAM_SYNC';renderApp(true)" class="nexa-press py-3 px-5 rounded-xl text-sm font-bold transition ${opsSubTab === 'TEAM_SYNC' ? 'bg-nexa-blue text-white shadow-md shadow-blue-600/20' : 'bg-nexa-soft text-slate-900 hover:bg-blue-100'}">Team Sync</button>
      </div>

      ${opsSubTab === 'DAILY_OPS' ? `
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div class="lg:col-span-7 space-y-3">
            <div class="flex items-center justify-between px-1">
              <h3 class="text-[16px] font-bold text-slate-900">Today's Activities</h3>
              <button onclick="showAllActivities=!showAllActivities;renderApp(false)" class="text-xs font-bold text-nexa-blue hover:underline">${showAllActivities ? 'Show Less' : 'View All →'}</button>
            </div>

            <div class="bg-white rounded-2xl border border-slate-100 shadow-sm divide-y divide-slate-100 overflow-hidden">
              ${visibleActivities.map((a, idx) => `
                <div style="--d:${idx * 55}ms" class="anim-stagger px-5 py-4 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition">
                  <button type="button" onclick="toggleActivity('${esc(a.id)}')" class="flex items-center gap-4 text-left flex-1 min-w-0">
                    ${a.done ? SVG.checkBoxOn : SVG.checkBoxOff}
                    <div class="flex-1 min-w-0">
                      <div class="text-[14px] font-medium ${a.done ? 'line-through text-slate-400' : 'text-slate-900'} truncate">${esc(a.title)}</div>
                      <div class="text-[12px] font-medium text-blue-900/80 mt-0.5">${esc(a.time || '09:30 AM')}</div>
                    </div>
                  </button>
                  <button onclick="deleteActivity('${esc(a.id)}')" class="text-slate-400 hover:text-rose-600 text-xs font-bold p-1" title="Remove activity">✕</button>
                </div>
              `).join('') || `<div class="p-6 text-center text-xs text-slate-500">No shift activities yet.</div>`}
            </div>

            <form onsubmit="addDailyActivity(event)" class="bg-white rounded-2xl border border-slate-100 shadow-sm p-3.5 flex flex-wrap sm:flex-nowrap gap-2">
              <input id="inActTitle" placeholder="Add new activity..." required class="flex-1 bg-nexa-input rounded-xl px-3.5 py-2.5 text-xs text-slate-900 outline-none focus:ring-2 focus:ring-nexa-blue" />
              <input id="inActTime" placeholder="03:30 PM" value="03:30 PM" class="w-28 bg-nexa-input rounded-xl px-3 py-2.5 text-xs text-slate-900 outline-none" />
              <button type="submit" class="nexa-press px-4 py-2.5 rounded-xl bg-nexa-blue hover:bg-blue-700 text-white text-xs font-bold">+ Add</button>
            </form>
          </div>

          <div class="lg:col-span-5 space-y-3.5">
            <h3 class="text-[16px] font-bold text-slate-900 px-1">Department Overview</h3>
            <div class="grid grid-cols-2 gap-3.5">
              ${deptCards.map((card, i) => `
                <button type="button" style="--d:${80 + i * 60}ms" onclick="opsSubTab='TEAM_SYNC';renderApp(true)" class="anim-stagger nexa-lift nexa-press bg-nexa-tile hover:bg-blue-100/80 rounded-2xl py-6 px-4 flex flex-col items-center justify-center text-center gap-2 transition">
                  <div>${card.icon}</div>
                  <div class="text-[13px] font-semibold text-nexa-blue leading-tight">${esc(card.short)}</div>
                  <div class="text-[16px] font-bold text-slate-900 leading-tight">${card.score}%</div>
                </button>
              `).join('')}
            </div>
          </div>
        </div>
      ` : `
        <div class="bg-white rounded-2xl border border-slate-100 shadow-sm p-6 space-y-4">
          <div class="flex flex-wrap justify-between items-center gap-3">
            <div>
              <h3 class="text-base font-bold text-slate-900">Cross-Department Team Sync</h3>
              <p class="text-xs text-slate-500 mt-0.5">Click any department status pill to persist alignment in PostgreSQL.</p>
            </div>
            <button onclick="syncAllDepts()" class="nexa-press px-4 py-2 rounded-xl bg-nexa-blue hover:bg-blue-700 text-white text-xs font-bold shadow-sm">Sync All Teams</button>
          </div>
          <div class="divide-y divide-slate-100">
            ${state.ops.departments.map((d, i) => `
              <div style="--d:${i * 50}ms" class="anim-stagger py-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div class="flex items-center gap-2">
                    <span class="text-sm font-bold text-slate-900">${esc(d.dept)}</span>
                    <span class="text-xs text-slate-500">Lead: ${esc(d.lead)}</span>
                    <span class="text-[11px] font-semibold text-nexa-blue bg-nexa-tile px-2 py-0.5 rounded-md">${esc(d.sla)}</span>
                  </div>
                  <p class="text-xs text-slate-500 mt-1">${esc(d.note)}</p>
                </div>
                <button onclick="toggleDept('${esc(d.id)}')" class="nexa-press px-3.5 py-1.5 rounded-full text-[11px] font-bold transition ${d.status === 'SYNCED' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}">
                  ${d.status === 'SYNCED' ? 'SYNCED' : 'ACTION NEEDED'}
                </button>
              </div>
            `).join('')}
          </div>
        </div>
      `}
    </div>
  `;
}

function renderSla() {
  const ringCircumference = 339.29;
  const ringOffset = ringCircumference * (1 - 0.996);
  const pts = [
    { day: 'mon', x: 18, y: 78 },
    { day: 'Tue', x: 64, y: 40 },
    { day: 'Wed', x: 110, y: 48 },
    { day: 'Thu', x: 156, y: 54 },
    { day: 'Fri', x: 202, y: 34 },
    { day: 'Sat', x: 248, y: 40 },
    { day: 'Sun', x: 294, y: 22 },
  ];
  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ');
  const areaPath = `${linePath} L294 106 L18 106 Z`;

  return `
    <div class="max-w-5xl mx-auto space-y-6">
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div class="lg:col-span-5 nexa-card rounded-3xl p-6 flex flex-col justify-between gap-6">
          <div class="flex items-center justify-around gap-4">
            <div class="relative w-36 h-36 flex items-center justify-center">
              <svg class="w-36 h-36 -rotate-90" viewBox="0 0 132 132">
                <circle cx="66" cy="66" r="54" fill="none" stroke="#E8EEFF" stroke-width="11" />
                <circle cx="66" cy="66" r="54" fill="none" stroke="#2563EB" stroke-width="11" stroke-linecap="round"
                  stroke-dasharray="${ringCircumference}"
                  style="--ring-total:${ringCircumference};--ring-offset:${ringOffset.toFixed(2)}"
                  class="anim-ring" />
              </svg>
              <div class="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span class="text-xl font-extrabold text-slate-900">99.96%</span>
                <span class="text-[11px] font-semibold text-nexa-blue mt-0.5">Platform Uptime</span>
              </div>
            </div>
            <div class="space-y-5">
              <div class="flex items-start gap-2.5">
                <span class="w-4 h-4 rounded-full bg-green-700 mt-0.5 shrink-0"></span>
                <div><div class="text-xs font-bold text-slate-900">Target</div><div class="text-xs font-medium text-slate-700">99.9%</div></div>
              </div>
              <div class="flex items-start gap-2.5">
                <span class="w-4 h-4 rounded-full bg-slate-800 mt-0.5 shrink-0"></span>
                <div><div class="text-xs font-bold text-slate-900">Current</div><div class="text-xs font-medium text-slate-700">99.96%</div></div>
              </div>
            </div>
          </div>

          <div class="space-y-4">
            <div>
              <h4 class="text-sm font-extrabold text-slate-900 mb-2.5">Service Status</h4>
              <div class="flex items-center gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-100">
                <span class="w-5 h-5 rounded-full bg-green-700 anim-pulse shrink-0"></span>
                <div>
                  <div class="text-xs font-bold text-green-700">All Systems Operational</div>
                  <div class="text-[11px] text-slate-500 mt-0.5">Last synced: ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
                </div>
              </div>
            </div>

            <div>
              <h4 class="text-sm font-extrabold text-slate-900 mb-2.5">Key Metrics</h4>
              <div class="grid grid-cols-2 gap-3">
                <div class="p-4 rounded-2xl bg-slate-50 border border-slate-100">
                  <div class="text-xs font-medium text-slate-600">Response Time</div>
                  <div class="text-lg font-extrabold text-slate-900 mt-1">${liveLatencyMs}ms</div>
                </div>
                <div class="p-4 rounded-2xl bg-slate-50 border border-slate-100">
                  <div class="text-xs font-medium text-slate-600">Error Rate</div>
                  <div class="text-lg font-extrabold text-slate-900 mt-1">0.01%</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="lg:col-span-7 nexa-card rounded-3xl p-6 flex flex-col justify-between">
          <div class="flex items-center justify-between mb-4">
            <div>
              <h3 class="text-base font-extrabold text-slate-900">Weekly Uptime Trend</h3>
              <p class="text-xs text-slate-500">Rolling 7-day SLA telemetry</p>
            </div>
            <span class="px-3 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700">Above 99.9% Target</span>
          </div>
          <div class="flex items-stretch gap-3 my-auto">
            <div class="flex flex-col justify-between text-[11px] font-bold text-slate-800 py-2">
              <span>100%</span><span>99.5%</span><span>99.0%</span>
            </div>
            <div class="flex-1">
              <svg class="w-full h-48 overflow-visible" viewBox="0 0 312 126">
                <defs>
                  <linearGradient id="slaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#2563EB" stop-opacity="0.16" />
                    <stop offset="100%" stop-color="#2563EB" stop-opacity="0.02" />
                  </linearGradient>
                </defs>
                ${pts.map((p) => `<line x1="${p.x}" y1="12" x2="${p.x}" y2="106" stroke="#E5E7EB" stroke-width="1" />`).join('')}
                <line x1="12" y1="106" x2="302" y2="106" stroke="#CBD5E1" stroke-width="1" />
                <path d="${areaPath}" fill="url(#slaFill)" class="anim-area" />
                <path d="${linePath}" fill="none" stroke="#2563EB" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="anim-line" />
                ${pts.map((p, i) => `
                  <circle cx="${p.x}" cy="${p.y}" r="3.6" fill="#2563EB" stroke="#FFFFFF" stroke-width="1.5" style="--d:${260 + i * 65}ms" class="anim-stagger" />
                  <text x="${p.x}" y="122" text-anchor="middle" fill="#1E3A8A" font-size="9.5" font-weight="600">${p.day}</text>
                `).join('')}
              </svg>
            </div>
          </div>
        </div>
      </div>

      <div>
        <h3 class="text-base font-extrabold text-slate-900 mb-3">Active Visa Renewal SLA Workflows</h3>
        ${state.expatriates.length ? `
          <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
            ${state.expatriates.map((exp, idx) => {
              const p = exp.workPermits[0];
              if (!p) return '';
              const d = daysLeft(p.expiryDate);
              const steps = [
                { k: 'cosAssigned', label: '1. CoS Assigned', v: p.cosAssigned },
                { k: 'medicalCompleted', label: '2. Medical Cleared', v: p.medicalCompleted },
                { k: 'biometricsDone', label: '3. Biometrics Done', v: p.biometricsDone },
                { k: 'submittedToGovt', label: '4. Govt Submitted', v: p.submittedToGovt },
              ];
              return `
                <div style="--d:${idx * 70}ms" class="anim-stagger nexa-card rounded-2xl p-5 flex flex-col justify-between">
                  <div>
                    <div class="flex justify-between items-start mb-3">
                      <div>
                        <span class="text-[10px] font-mono font-bold text-nexa-blue">${esc(exp.employeeId)} • ${esc(p.permitNumber)}</span>
                        <h4 class="text-base font-extrabold text-slate-900">${esc(exp.fullName)}</h4>
                        <p class="text-xs text-slate-500">${esc(p.permitType)}</p>
                      </div>
                      <span class="px-2.5 py-1 rounded-full text-[11px] font-bold ${d <= 30 ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}">${d}d left</span>
                    </div>
                    <div class="grid grid-cols-2 gap-2 my-4">
                      ${steps.map((st) => `
                        <button onclick="toggleVisaStep('${esc(exp.id)}','${esc(p.id)}','${st.k}')" class="nexa-press p-2.5 rounded-xl border text-left text-xs font-bold transition ${st.v ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-nexa-blue'}">
                          ${st.v ? '✓ ' : '○ '}${st.label}
                        </button>
                      `).join('')}
                    </div>
                  </div>
                  <div class="flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <p class="text-[11px] text-slate-500 italic truncate">"${esc(p.counselNotes)}"</p>
                    <button onclick="openPermitModal('${esc(p.id)}')" class="text-[11px] font-bold text-nexa-blue hover:underline shrink-0">Edit</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : `<div class="nexa-card rounded-2xl p-6 text-center text-xs text-slate-500">Onboard an expatriate to track 4-step work permit SLAs.</div>`}
      </div>
    </div>
  `;
}

function renderClientsVendors() {
  const filtered = state.ops.partners.filter((p) => {
    const isClient = p.type === 'Client';
    const matchTab = partnerTab === 'Client' ? isClient : !isClient;
    const q = partnerSearch.trim().toLowerCase();
    const matchSearch = !q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
    return matchTab && matchSearch;
  });

  return `
    <div class="max-w-3xl mx-auto space-y-5">
      <div class="nexa-wave-bg rounded-3xl px-6 py-6 text-white shadow-md flex items-center justify-between">
        <button onclick="navigate('dashboard')" class="nexa-press p-2 rounded-xl hover:bg-white/15 transition" aria-label="Back">
          <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
        </button>
        <h3 class="text-lg font-extrabold tracking-tight">Clients & Vendors</h3>
        <button onclick="exportPartnersCsv()" class="nexa-press px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold text-white transition">CSV</button>
      </div>

      <div class="relative flex items-center bg-nexa-soft rounded-2xl px-4 py-3.5 focus-within:ring-2 focus-within:ring-nexa-blue transition">
        ${SVG.searchIcon}
        <input value="${esc(partnerSearch)}" oninput="partnerSearch=this.value;renderApp(false)" placeholder="Search..." class="w-full bg-transparent pl-3 text-sm text-slate-900 placeholder:text-slate-600 outline-none" />
      </div>

      <div class="grid grid-cols-2 gap-3">
        <button onclick="partnerTab='Client';renderApp(true)" class="nexa-press py-3 rounded-xl text-sm font-bold transition ${partnerTab === 'Client' ? 'bg-nexa-blue text-white shadow-md shadow-blue-600/20' : 'bg-nexa-soft text-slate-900 hover:bg-blue-100'}">Clients</button>
        <button onclick="partnerTab='Vendor';renderApp(true)" class="nexa-press py-3 rounded-xl text-sm font-bold transition ${partnerTab === 'Vendor' ? 'bg-nexa-blue text-white shadow-md shadow-blue-600/20' : 'bg-nexa-soft text-slate-900 hover:bg-blue-100'}">Vendors</button>
      </div>

      <div class="space-y-3">
        ${filtered.map((p, i) => {
          const verified = p.status === 'VERIFIED';
          const statusText = p.type === 'Client'
            ? (verified ? 'Active Client' : 'KYB Pending — Click to Verify')
            : (verified ? `Verified Vendor • SLA ${p.sla}` : 'KYB Pending — Click to Verify');
          return `
            <div style="--d:${i * 55}ms" class="anim-stagger nexa-lift bg-white rounded-2xl border border-slate-100 shadow-sm px-5 py-4 flex items-center justify-between gap-3">
              <button type="button" onclick="togglePartner('${esc(p.id)}')" class="flex items-center gap-4 flex-1 text-left min-w-0">
                ${getPartnerLogo(p.name)}
                <div class="min-w-0">
                  <div class="text-[15px] font-bold text-slate-900 truncate">${esc(p.name)}</div>
                  <div class="text-xs font-semibold mt-0.5 ${verified ? 'text-green-600' : 'text-amber-600'}">${esc(statusText)}</div>
                </div>
              </button>
              <div class="flex items-center gap-2">
                <button onclick="deletePartner('${esc(p.id)}')" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 text-xs font-bold" title="Delete">✕</button>
                <button onclick="togglePartner('${esc(p.id)}')" aria-label="Toggle KYB">${SVG.chevronRight}</button>
              </div>
            </div>
          `;
        }).join('') || `<div class="bg-white rounded-2xl p-8 text-center text-xs text-slate-500 border border-slate-100">No ${partnerTab.toLowerCase()}s onboarded yet. Add one below (try Microsoft, Google, Amazon, or Tata Consultancy).</div>`}
      </div>

      <button onclick="openModal('partnerModal')" class="nexa-press w-full py-3.5 rounded-xl bg-nexa-blue hover:bg-blue-700 text-white text-sm font-bold shadow-md shadow-blue-600/25 transition">
        + Add ${partnerTab === 'Client' ? 'Client' : 'Vendor'}
      </button>
    </div>
  `;
}

function renderTasksKpis() {
  const normalized = state.ops.tasks.map((t) => ({ ...t, normPriority: normalizePriority(t.priority) }));
  const visible = normalized.filter((t) => taskFilter === 'ALL' || t.normPriority === taskFilter);
  const completedCount = normalized.filter((t) => t.done).length;
  const totalCount = normalized.length;
  const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const ringCirc = 163.36;
  const ringOffset = ringCirc * (1 - pct / 100);

  return `
    <div class="max-w-3xl mx-auto space-y-5">
      <div class="grid grid-cols-2 gap-3">
        <button onclick="taskSubTab='MY_TASKS';renderApp(true)" class="nexa-press py-3 rounded-xl text-sm font-bold transition ${taskSubTab === 'MY_TASKS' ? 'bg-nexa-blue text-white shadow-md shadow-blue-600/20' : 'bg-nexa-soft text-slate-900 hover:bg-blue-100'}">My Tasks</button>
        <button onclick="taskSubTab='KPIS';renderApp(true)" class="nexa-press py-3 rounded-xl text-sm font-bold transition ${taskSubTab === 'KPIS' ? 'bg-nexa-blue text-white shadow-md shadow-blue-600/20' : 'bg-nexa-soft text-slate-900 hover:bg-blue-100'}">KPIs</button>
      </div>

      ${taskSubTab === 'MY_TASKS' ? `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap gap-2">
            ${[{ id: 'ALL', label: 'All' }, { id: 'HIGH', label: 'High' }, { id: 'MEDIUM', label: 'Medium' }, { id: 'LOW', label: 'Low' }].map((f) => `
              <button onclick="taskFilter='${f.id}';renderApp(false)" class="nexa-press px-4 py-1.5 rounded-full text-xs font-bold transition ${taskFilter === f.id ? 'bg-nexa-blue text-white shadow-sm' : 'bg-nexa-soft text-slate-900 hover:bg-blue-100'}">${f.label}</button>
            `).join('')}
          </div>
          <div class="flex items-center gap-2">
            ${totalCount ? `<button onclick="exportTasksCsv()" class="px-3 py-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">CSV</button>` : ''}
            <button onclick="openModal('taskModal')" class="nexa-press px-3.5 py-1.5 rounded-full bg-nexa-blue hover:bg-blue-700 text-white text-xs font-bold">+ Add Task</button>
          </div>
        </div>

        <div class="space-y-3">
          ${visible.map((t, i) => {
            const icon = t.normPriority === 'HIGH' ? SVG.taskHigh : t.normPriority === 'MEDIUM' ? SVG.taskMedium : SVG.taskLow;
            const subColor = t.normPriority === 'HIGH' ? 'text-slate-800' : t.normPriority === 'MEDIUM' ? 'text-amber-500' : 'text-green-600';
            return `
              <div style="--d:${i * 60}ms" class="anim-stagger nexa-lift bg-white rounded-2xl border ${t.done ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-100'} shadow-sm px-5 py-4 flex items-center justify-between gap-4">
                <button type="button" onclick="toggleTask('${esc(t.id)}')" class="flex items-center gap-4 flex-1 text-left min-w-0">
                  ${icon}
                  <div class="min-w-0">
                    <div class="text-[14px] font-bold ${t.done ? 'line-through text-slate-400' : 'text-slate-900'} leading-snug">${esc(t.title)}</div>
                    <div class="text-xs font-semibold ${subColor} mt-0.5">${esc(t.subtitle || t.normPriority)} • ${esc(t.assignee)}</div>
                    <div class="text-[11px] font-medium text-blue-900/80 mt-0.5">Due: ${esc(t.due)}</div>
                  </div>
                </button>
                <div class="flex items-center gap-2">
                  <button onclick="deleteTask('${esc(t.id)}')" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 text-xs font-bold" title="Delete task">✕</button>
                  <button onclick="toggleTask('${esc(t.id)}')" aria-label="Toggle task">${SVG.chevronRight}</button>
                </div>
              </div>
            `;
          }).join('') || `<div class="bg-white rounded-2xl p-8 text-center text-xs text-slate-500 border border-slate-100">No tasks in this queue. Click <b>+ Add Task</b> to create one.</div>`}
        </div>

        <div class="pt-2 space-y-3">
          <h3 class="text-[16px] font-extrabold text-slate-900">My Progress</h3>
          <div class="nexa-card rounded-2xl p-5 flex items-center justify-between gap-4">
            <div class="flex items-center gap-4">
              <div class="relative w-16 h-16 flex items-center justify-center shrink-0">
                <svg class="w-16 h-16 -rotate-90" viewBox="0 0 64 64">
                  <circle cx="32" cy="32" r="26" fill="none" stroke="#E5E7EB" stroke-width="5.5" />
                  <circle cx="32" cy="32" r="26" fill="none" stroke="#16A34A" stroke-width="5.5" stroke-linecap="round"
                    stroke-dasharray="${ringCirc}" style="--ring-total:${ringCirc};--ring-offset:${ringOffset.toFixed(2)}" class="anim-ring" />
                </svg>
                <span class="absolute text-xs font-extrabold text-slate-900">${pct}%</span>
              </div>
              <div>
                <div class="text-sm font-extrabold text-slate-900">${completedCount} / ${totalCount} Tasks</div>
                <div class="text-xs font-semibold text-blue-900/80 mt-0.5">Completed</div>
              </div>
            </div>
            <div class="flex items-end gap-1.5 h-12 pr-1">
              ${[18, 28, 36, 44, 52].map((h, idx) => `<div style="height:${h}px;--bd:${idx * 70}ms" class="anim-bar w-2 rounded-t-sm bg-nexa-blue"></div>`).join('')}
            </div>
          </div>
        </div>
      ` : `
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          ${[
            { label: 'Task Completion Rate', val: `${pct}%`, bar: pct, color: 'bg-emerald-500', sub: `${completedCount} of ${totalCount} closed` },
            { label: 'Verified Partners', val: `${state.ops.partners.filter((p) => p.status === 'VERIFIED').length}/${state.ops.partners.length}`, bar: state.ops.partners.length ? Math.round((state.ops.partners.filter((p) => p.status === 'VERIFIED').length / state.ops.partners.length) * 100) : 0, color: 'bg-nexa-blue', sub: 'KYB compliance ratio' },
            { label: 'Shift Ops Completion', val: `${state.ops.dailyActivities.filter((a) => a.done).length}/${state.ops.dailyActivities.length}`, bar: state.ops.dailyActivities.length ? Math.round((state.ops.dailyActivities.filter((a) => a.done).length / state.ops.dailyActivities.length) * 100) : 0, color: 'bg-nexa-blue', sub: 'Daily execution cadence' },
            { label: 'Open CX Tickets', val: `${state.ops.cxTickets.filter((c) => c.status !== 'RESOLVED').length}`, bar: 92, color: 'bg-nexa-teal', sub: 'Target SLA under 1 hour' },
          ].map((k, i) => `
            <div style="--d:${i * 65}ms" class="anim-stagger nexa-card rounded-2xl p-5 space-y-2.5">
              <div class="flex justify-between items-baseline">
                <span class="text-xs font-bold text-slate-600">${k.label}</span>
                <span class="text-lg font-extrabold text-slate-900">${k.val}</span>
              </div>
              <div class="w-full h-2 rounded-full bg-slate-100 overflow-hidden"><div class="${k.color} h-full rounded-full transition-all duration-700" style="width:${k.bar}%"></div></div>
              <p class="text-[11px] text-slate-500">${k.sub}</p>
            </div>
          `).join('')}
        </div>
      `}
    </div>
  `;
}

function renderEscalations() {
  const admin = isAdmin();
  return `
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div class="nexa-card rounded-2xl p-6">
        <p class="text-[10px] font-extrabold uppercase tracking-wider text-rose-600">Mandate 06 • Incident Command</p>
        <h3 class="text-base font-extrabold text-slate-900 mb-4">P0 / P1 / P2 Operational Escalations</h3>
        <form onsubmit="addIssue(event)" class="flex flex-wrap gap-2 mb-4">
          <input id="inIncTitle" placeholder="Log issue or critical blocker..." required class="flex-1 min-w-[180px] bg-nexa-input rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none" />
          <select id="inIncSev" class="bg-nexa-input rounded-xl px-2.5 py-2 text-xs text-slate-900 outline-none"><option value="P0">P0</option><option value="P1" selected>P1</option><option value="P2">P2</option></select>
          <button type="submit" class="nexa-press px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold">Escalate</button>
        </form>
        <div class="space-y-2.5">
          ${state.ops.issues.map((i, idx) => `
            <div style="--d:${idx * 50}ms" class="anim-stagger p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex justify-between items-center gap-3">
              <div>
                <div class="flex items-center gap-2">
                  <span class="px-1.5 py-0.5 rounded text-[10px] font-black ${i.severity === 'P0' ? 'bg-rose-600 text-white' : i.severity === 'P1' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}">${esc(i.severity)}</span>
                  <span class="text-xs font-bold text-slate-900">${esc(i.title)}</span>
                </div>
                <p class="text-[11px] text-slate-500 mt-0.5">${esc(i.code || i.id)} • ${esc(i.owner)} • ${esc(i.status)}</p>
              </div>
              <div class="flex items-center gap-1.5">
                ${admin ? `<button onclick="toggleIssue('${esc(i.id)}')" class="nexa-press px-3 py-1 rounded-lg text-[11px] font-bold ${i.status === 'RESOLVED' ? 'bg-emerald-100 text-emerald-700' : 'bg-white border border-slate-200 hover:border-nexa-blue text-slate-700'}">${i.status === 'RESOLVED' ? '✓ Resolved' : 'Resolve'}</button><button onclick="deleteIssue('${esc(i.id)}')" class="text-slate-400 hover:text-rose-600 text-xs font-bold px-1">✕</button>` : `<span class="text-[11px] font-bold text-slate-500">${esc(i.status)}</span>`}
              </div>
            </div>
          `).join('') || `<div class="text-xs text-slate-500 py-4 text-center">No active incidents.</div>`}
        </div>
      </div>

      <div class="nexa-card rounded-2xl p-6">
        <div class="flex justify-between items-center mb-4">
          <div>
            <p class="text-[10px] font-extrabold uppercase tracking-wider text-nexa-teal">Mandate 08 • CX & After-Sales</p>
            <h3 class="text-base font-extrabold text-slate-900">Customer Support & Tickets</h3>
          </div>
          <span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-teal-50 text-nexa-teal">Live Support</span>
        </div>
        <form onsubmit="addCxTicket(event)" class="flex gap-2 mb-4">
          <input id="inCxTopic" placeholder="Raise support or after-sales ticket..." required class="flex-1 bg-nexa-input rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none" />
          <button type="submit" class="nexa-press px-3.5 py-2 rounded-xl bg-nexa-teal hover:bg-teal-700 text-white text-xs font-bold">+ Ticket</button>
        </form>
        <div class="space-y-2.5">
          ${state.ops.cxTickets.map((c, idx) => `
            <div style="--d:${idx * 50}ms" class="anim-stagger p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex justify-between items-center gap-3">
              <div>
                <div class="text-xs font-bold text-slate-900">${esc(c.client)} <span class="text-slate-400 font-normal">(${esc(c.code || c.id)})</span></div>
                <p class="text-[11px] text-slate-500 mt-0.5">${esc(c.topic)}</p>
              </div>
              <div class="flex items-center gap-1.5">
                ${admin ? `<button onclick="toggleCxTicket('${esc(c.id)}')" class="nexa-press px-3 py-1 rounded-lg text-[11px] font-bold ${c.status === 'RESOLVED' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}">${esc(c.status)}</button><button onclick="deleteCxTicket('${esc(c.id)}')" class="text-slate-400 hover:text-rose-600 text-xs font-bold px-1">✕</button>` : `<span class="text-[11px] font-bold text-slate-500">${esc(c.status)}</span>`}
              </div>
            </div>
          `).join('') || `<div class="text-xs text-slate-500 py-4 text-center">No support tickets logged yet.</div>`}
        </div>
      </div>
    </div>
  `;
}

function renderSopsDocs() {
  const exp = getExpat();
  const admin = isAdmin();
  const expDocs = exp ? state.vault.documents.filter((d) => d.expatriateId === exp.id) : [];
  const expChecklist = exp ? state.vault.checklist.filter((c) => c.expatriateId === exp.id) : [];

  return `
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div class="nexa-card rounded-2xl p-6">
        <p class="text-[10px] font-extrabold uppercase tracking-wider text-nexa-teal">Mandate 07 • Process Standardization</p>
        <h3 class="text-base font-extrabold text-slate-900 mb-4">Living SOP Repository</h3>
        ${admin ? `
          <form onsubmit="addSop(event)" class="flex gap-2 mb-4">
            <input id="inSopTitle" placeholder="Publish new SOP title..." required class="flex-1 bg-nexa-input rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none" />
            <button type="submit" class="nexa-press px-3.5 py-2 rounded-xl bg-nexa-teal hover:bg-teal-700 text-white text-xs font-bold">+ Publish</button>
          </form>
        ` : ''}
        <div class="space-y-2.5">
          ${state.ops.sops.map((s, i) => `
            <div style="--d:${i * 50}ms" class="anim-stagger p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex justify-between items-center gap-2">
              <div>
                <span class="text-[10px] font-mono font-bold text-nexa-teal">${esc(s.code)} (${esc(s.version)})</span>
                <div class="text-xs font-bold text-slate-900 mt-0.5">${esc(s.title)}</div>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <span class="px-2.5 py-1 rounded-full text-[10px] font-bold bg-teal-50 text-nexa-teal">${esc(s.compliance)}</span>
                ${admin ? `<button onclick="deleteSop('${esc(s.id)}')" class="text-slate-400 hover:text-rose-600 text-xs font-bold">✕</button>` : ''}
              </div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="space-y-6">
        <div class="nexa-card rounded-2xl p-6">
          <p class="text-[10px] font-extrabold uppercase tracking-wider text-nexa-blue">Supabase Private Storage • Document Vault</p>
          <h3 class="text-base font-extrabold text-slate-900 mb-4">${exp ? `${esc(exp.fullName)}'s Mobility Documents` : 'Mobility Document Vault'}</h3>
          ${exp ? `
            <form onsubmit="addVaultDocSlot(event)" class="flex gap-2 mb-4">
              <input id="inVaultDocName" placeholder="Add custom document requirement (e.g. Lease Agreement)..." required class="flex-1 bg-nexa-input rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none" />
              <button type="submit" class="nexa-press px-3 py-2 rounded-xl bg-nexa-blue hover:bg-blue-700 text-white text-xs font-bold">+ Slot</button>
            </form>
            <div class="space-y-2.5">
              ${expDocs.map((doc) => `
                <div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-wrap justify-between items-center gap-2">
                  <div>
                    <div class="text-xs font-bold text-slate-900">${esc(doc.name)}</div>
                    <div class="text-[11px] text-slate-500">${esc(doc.meta)}</div>
                  </div>
                  <div class="flex items-center gap-1.5">
                    ${doc.storagePath ? `<button onclick="downloadVaultDoc('${esc(doc.id)}')" class="nexa-press px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-nexa-blue text-slate-700 text-[11px] font-bold">Download</button>` : ''}
                    <button onclick="triggerVaultUpload('${esc(doc.id)}')" class="nexa-press px-3 py-1 rounded-lg ${doc.status === 'VERIFIED' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-nexa-blue hover:bg-blue-700 text-white'} text-[11px] font-bold">
                      ${doc.status === 'VERIFIED' ? '✓ Replace' : 'Upload'}
                    </button>
                    ${admin ? `<button onclick="deleteVaultDoc('${esc(doc.id)}')" class="text-slate-400 hover:text-rose-600 text-xs font-bold px-1">✕</button>` : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `<p class="text-xs text-slate-500">Onboard an expatriate to provision their private document vault.</p>`}
        </div>

        <div class="nexa-card rounded-2xl p-6">
          <p class="text-[10px] font-extrabold uppercase tracking-wider text-emerald-600">City Settling-In Playbook</p>
          <h3 class="text-base font-extrabold text-slate-900 mb-3">${exp ? `Settling Into ${esc(exp.city)}, ${esc(exp.hostCountry)}` : 'Settling-In Checklist'}</h3>
          ${exp ? `
            <form onsubmit="addChecklistStep(event)" class="flex gap-2 mb-3">
              <input id="inChecklistTask" placeholder="Add settling-in milestone..." required class="flex-1 bg-nexa-input rounded-xl px-3.5 py-2 text-xs text-slate-900 outline-none" />
              <button type="submit" class="nexa-press px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">+ Step</button>
            </form>
            <div class="space-y-2">
              ${expChecklist.map((c) => `
                <label class="flex items-center gap-2.5 p-2.5 rounded-xl bg-slate-50 border ${c.done ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200'} cursor-pointer">
                  <input type="checkbox" ${c.done ? 'checked' : ''} onchange="toggleVaultCheck('${esc(c.id)}')" class="accent-emerald-600 h-4 w-4" />
                  <span class="text-xs ${c.done ? 'line-through text-emerald-700' : 'text-slate-700 font-medium'}">${esc(c.task)}</span>
                </label>
              `).join('')}
            </div>
          ` : `<p class="text-xs text-slate-500">Checklist items appear automatically when an expatriate is onboarded.</p>`}
        </div>
      </div>
    </div>
  `;
}

function buildDailyReportText() {
  const doneOps = state.ops.dailyActivities.filter((a) => a.done).length;
  const doneTasks = state.ops.tasks.filter((t) => t.done).length;
  const openInc = state.ops.issues.filter((i) => i.status !== 'RESOLVED').length;
  const pendingClaims = state.expatriates.reduce((s, e) => s + e.expenseClaims.filter((c) => c.status === 'PENDING').length, 0);
  return [
    `=== ${(state.organization && state.organization.name ? state.organization.name.toUpperCase() : 'NEXAMOVE')} OPERATIONAL REPORT (${new Date().toLocaleString()}) ===`,
    `• Daily Execution: ${doneOps}/${state.ops.dailyActivities.length} checkpoints completed`,
    `• Cross-Dept Sync: ${state.ops.departments.filter((d) => d.status === 'SYNCED').length}/${state.ops.departments.length} departments synced`,
    `• Platform SLA: 99.96% uptime | ${liveLatencyMs}ms response | 0.01% error rate`,
    `• Clients & Vendors: ${state.ops.partners.filter((p) => p.status === 'VERIFIED').length}/${state.ops.partners.length} verified`,
    `• Tasks & KPIs: ${doneTasks}/${state.ops.tasks.length} tasks closed`,
    `• Open Escalations: ${openInc} open incident(s)`,
    `• SOP Governance: ${state.ops.sops.length} active SOPs`,
    `• CX Support: ${state.ops.cxTickets.filter((c) => c.status !== 'RESOLVED').length} open ticket(s)`,
    `• Global Mobility Fleet: ${state.expatriates.length} assignees | ${pendingClaims} pending claim(s)`,
  ].join('\n');
}

function renderReports() {
  const slide = DECK_12[currentSlide];
  return `
    <div class="nexa-card rounded-2xl p-6">
      <div class="flex flex-wrap justify-between items-center gap-3 mb-4">
        <div>
          <p class="text-[10px] font-extrabold uppercase tracking-wider text-nexa-blue">Mandate 09 • Daily Executive Digest</p>
          <h3 class="text-base font-extrabold text-slate-900">Live PostgreSQL Operational Report</h3>
        </div>
        <div class="flex flex-wrap gap-2">
          <button onclick="exportFleetCsv()" class="nexa-press px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">Fleet CSV</button>
          <button onclick="exportClaimsCsv()" class="nexa-press px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">Claims CSV</button>
          <button onclick="copyReport()" class="nexa-press px-3.5 py-2 rounded-xl bg-nexa-blue hover:bg-blue-700 text-white text-xs font-bold">Copy Report</button>
          <button onclick="window.print()" class="nexa-press px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold">Print / PDF</button>
        </div>
      </div>
      <pre id="dailyReportBox" class="bg-slate-50 border border-slate-200 rounded-xl p-4 font-mono text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">${esc(buildDailyReportText())}</pre>
    </div>

    <div class="nexa-card rounded-2xl p-6 space-y-5">
      <div class="flex flex-wrap justify-between items-center gap-3">
        <div>
          <p class="text-[10px] font-extrabold uppercase tracking-wider text-nexa-teal">Executive Presentation Suite</p>
          <h3 class="text-lg font-extrabold text-slate-900">12-Pager NexaMove Business Deck</h3>
        </div>
        <div class="flex items-center gap-2">
          <button onclick="currentSlide=(currentSlide-1+12)%12;renderApp(true)" class="nexa-press px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700">← Prev</button>
          <span class="px-3 py-1.5 rounded-xl bg-blue-50 text-nexa-blue text-xs font-mono font-bold">Page ${slide.page} / 12</span>
          <button onclick="currentSlide=(currentSlide+1)%12;renderApp(true)" class="nexa-press px-3 py-1.5 rounded-xl bg-nexa-blue hover:bg-blue-700 text-xs font-bold text-white">Next →</button>
        </div>
      </div>

      <div class="nexa-wave-bg rounded-2xl p-6 text-white shadow-md">
        <div class="flex justify-between items-center mb-3">
          <span class="px-3 py-1 rounded-full text-xs font-bold bg-white/15 text-blue-100">Slide ${slide.page} of 12 • ${esc(slide.tag)}</span>
          <span class="text-xs font-mono font-bold text-emerald-300">${esc(slide.metric)}</span>
        </div>
        <h4 class="text-xl md:text-2xl font-extrabold mb-4">${esc(slide.title)}</h4>
        <ul class="space-y-2.5 text-sm text-blue-50">
          ${slide.points.map((pt) => `<li class="flex items-start gap-2.5"><span class="text-teal-300 font-bold">✦</span><span>${esc(pt)}</span></li>`).join('')}
        </ul>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        ${DECK_12.map((s, idx) => `
          <button onclick="currentSlide=${idx};renderApp(true)" class="nexa-press p-2.5 rounded-xl border text-left transition ${idx === currentSlide ? 'bg-blue-50 border-nexa-blue text-nexa-blue' : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'}">
            <div class="text-[10px] font-mono font-bold">Page ${s.page}</div>
            <div class="text-xs font-bold truncate mt-0.5">${esc(s.tag)}</div>
          </button>
        `).join('')}
      </div>
    </div>
  `;
}

function computeCostModel() {
  const bench = CORRIDOR_BENCHMARKS[costState.city];
  const salary = Math.max(30000, Number(costState.baseSalary) || 100000);
  const famMult = costState.family === 'SINGLE' ? 1 : costState.family === 'COUPLE' ? 1.25 : 1.55;
  const housingMonths = costState.tier === 'SHORT_TERM' ? 3 : costState.tier === 'LONG_TERM' ? 6 : 2;
  const housingCost = Math.round(bench.housingMonthly * housingMonths * famMult);
  const colaAllowance = costState.tier === 'PERMANENT' ? 0 : Math.round(salary * bench.colaIndex * (costState.tier === 'SHORT_TERM' ? 0.5 : 1));
  const flightsAndFreight = Math.round((costState.tier === 'SHORT_TERM' ? 3500 : 11500) * famMult);
  const legalAndVisa = Math.round(bench.legalFee * (costState.family === 'SINGLE' ? 1 : 1.35));
  const directSubtotal = housingCost + colaAllowance + flightsAndFreight + legalAndVisa;
  const taxGrossUp = costState.taxEqualized ? Math.round((directSubtotal * bench.taxRate) / Math.max(0.25, 1 - bench.taxRate)) : 0;
  return { bench, housingMonths, housingCost, colaAllowance, flightsAndFreight, legalAndVisa, directSubtotal, taxGrossUp, grandTotal: directSubtotal + taxGrossUp };
}

function renderRelocations() {
  const m = computeCostModel();
  const allClaims = state.expatriates.flatMap((e) => (e.expenseClaims || []).map((c) => ({ ...c, expatId: e.id, expatName: e.fullName })));

  return `
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div class="nexa-card rounded-2xl p-6">
        <div class="flex flex-wrap justify-between items-center gap-2 mb-4">
          <div>
            <p class="text-[10px] font-extrabold uppercase tracking-wider text-nexa-blue">Expense Approval Desk</p>
            <h3 class="text-base font-extrabold text-slate-900">Multi-Currency Relocation Claims</h3>
          </div>
          <div class="flex gap-2">
            ${allClaims.length ? `<button onclick="exportClaimsCsv()" class="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">CSV</button>` : ''}
            <button onclick="openModal('expenseModal')" class="nexa-press px-3.5 py-2 rounded-xl bg-nexa-teal hover:bg-teal-700 text-white text-xs font-bold">+ File Claim</button>
          </div>
        </div>
        <div class="space-y-2.5">
          ${allClaims.map((c, i) => `
            <div style="--d:${i * 50}ms" class="anim-stagger p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-wrap justify-between items-center gap-3">
              <div>
                <div class="text-xs font-bold text-slate-900">${esc(c.title)} <span class="text-emerald-600">($${Number(c.amountInUSD).toLocaleString()})</span></div>
                <div class="text-[11px] text-slate-500">${esc(c.expatName)} • ${esc(c.vendor)} • ${esc(c.currency)} ${Number(c.amount).toLocaleString()}</div>
              </div>
              <div class="flex items-center gap-1.5">
                <span class="px-2 py-0.5 rounded text-[10px] font-bold ${c.status === 'REIMBURSED' ? 'bg-emerald-100 text-emerald-700' : c.status === 'APPROVED' ? 'bg-blue-100 text-blue-700' : c.status === 'REJECTED' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'}">${esc(c.status)}</span>
                ${c.status === 'PENDING' ? `<button onclick="updateClaimStatus('${esc(c.expatId)}','${esc(c.id)}','APPROVED')" class="nexa-press px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold">Approve</button>` : ''}
                ${c.status !== 'REIMBURSED' && c.status !== 'REJECTED' ? `<button onclick="updateClaimStatus('${esc(c.expatId)}','${esc(c.id)}','REIMBURSED')" class="nexa-press px-2 py-1 rounded-lg bg-nexa-blue text-white text-[10px] font-bold">Reimburse</button>` : ''}
                ${c.status === 'PENDING' ? `<button onclick="updateClaimStatus('${esc(c.expatId)}','${esc(c.id)}','REJECTED')" class="nexa-press px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold">Reject</button>` : ''}
                <button onclick="deleteClaim('${esc(c.expatId)}','${esc(c.id)}')" class="text-slate-400 hover:text-rose-600 text-xs font-bold px-1">✕</button>
              </div>
            </div>
          `).join('') || `<div class="text-xs text-slate-500 py-6 text-center">No relocation expense claims submitted yet.</div>`}
        </div>
      </div>

      <div class="nexa-card rounded-2xl p-6">
        <p class="text-[10px] font-extrabold uppercase tracking-wider text-nexa-teal">Cost & Tax Modeling</p>
        <h3 class="text-base font-extrabold text-slate-900 mb-4">Cost & Tax Gross-Up Simulator</h3>
        <div class="space-y-3 text-xs">
          <div>
            <label class="block text-[10px] font-bold text-slate-500 mb-1.5">HOST DESTINATION</label>
            <div class="flex flex-wrap gap-1.5">
              ${Object.keys(CORRIDOR_BENCHMARKS).map((c) => `<button onclick="costState.city='${c}';renderApp(false)" class="nexa-press px-2.5 py-1.5 rounded-lg font-bold transition ${costState.city === c ? 'bg-nexa-blue text-white' : 'bg-slate-100 text-slate-600'}">${c}</button>`).join('')}
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-[10px] font-bold text-slate-500 mb-1">POLICY TIER</label>
              <select onchange="costState.tier=this.value;renderApp(false)" class="w-full bg-nexa-input rounded-xl px-2.5 py-2 text-slate-900 outline-none">
                <option value="SHORT_TERM" ${costState.tier === 'SHORT_TERM' ? 'selected' : ''}>Short-Term</option>
                <option value="LONG_TERM" ${costState.tier === 'LONG_TERM' ? 'selected' : ''}>Long-Term</option>
                <option value="PERMANENT" ${costState.tier === 'PERMANENT' ? 'selected' : ''}>Permanent</option>
              </select>
            </div>
            <div>
              <label class="block text-[10px] font-bold text-slate-500 mb-1">HOUSEHOLD</label>
              <select onchange="costState.family=this.value;renderApp(false)" class="w-full bg-nexa-input rounded-xl px-2.5 py-2 text-slate-900 outline-none">
                <option value="SINGLE" ${costState.family === 'SINGLE' ? 'selected' : ''}>Single</option>
                <option value="COUPLE" ${costState.family === 'COUPLE' ? 'selected' : ''}>Couple</option>
                <option value="FAMILY" ${costState.family === 'FAMILY' ? 'selected' : ''}>Family</option>
              </select>
            </div>
          </div>
          <div class="flex items-center gap-3">
            <div class="flex-1">
              <label class="block text-[10px] font-bold text-slate-500 mb-1">BASE SALARY (USD)</label>
              <input type="number" value="${costState.baseSalary}" onchange="costState.baseSalary=Number(this.value)||100000;renderApp(false)" class="w-full bg-nexa-input rounded-xl px-3 py-2 text-slate-900 outline-none" />
            </div>
            <label class="flex items-center gap-2 pt-4 cursor-pointer">
              <input type="checkbox" ${costState.taxEqualized ? 'checked' : ''} onchange="costState.taxEqualized=this.checked;renderApp(false)" class="accent-nexa-blue h-4 w-4" />
              <span class="font-bold text-slate-700">Tax Gross-Up (${Math.round(m.bench.taxRate * 100)}%)</span>
            </label>
          </div>
        </div>

        <div class="mt-4 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
          <div class="flex justify-between"><span class="text-slate-500">Temporary Housing (${m.housingMonths} mos)</span><span class="font-bold text-slate-900">$${m.housingCost.toLocaleString()}</span></div>
          <div class="flex justify-between"><span class="text-slate-500">COLA Differential</span><span class="font-bold text-slate-900">$${m.colaAllowance.toLocaleString()}</span></div>
          <div class="flex justify-between"><span class="text-slate-500">Flights & Household Freight</span><span class="font-bold text-slate-900">$${m.flightsAndFreight.toLocaleString()}</span></div>
          <div class="flex justify-between"><span class="text-slate-500">Immigration & Legal Fees</span><span class="font-bold text-slate-900">$${m.legalAndVisa.toLocaleString()}</span></div>
          <div class="flex justify-between"><span class="text-slate-500">Estimated Tax Gross-Up</span><span class="font-bold text-amber-600">+$${m.taxGrossUp.toLocaleString()}</span></div>
          <div class="flex justify-between pt-2 border-t border-slate-200 text-sm">
            <span class="font-extrabold text-nexa-blue">TOTAL BUDGET</span>
            <span class="font-black text-nexa-blue">$${m.grandTotal.toLocaleString()}</span>
          </div>
        </div>
        <button onclick="lockCostProjection()" class="nexa-press mt-4 w-full py-2.5 rounded-xl bg-nexa-blue hover:bg-blue-700 text-white text-xs font-bold">Approve & Lock Budget Projection</button>

        ${state.costProjections.length ? `
          <div class="mt-4 pt-4 border-t border-slate-100 space-y-1.5">
            <p class="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Locked Projections (${state.costProjections.length})</p>
            ${state.costProjections.slice(0, 5).map((cp) => `
              <div class="flex justify-between items-center text-xs bg-slate-50 px-3 py-2 rounded-lg">
                <span class="font-semibold text-slate-700">${esc(cp.city)} • ${esc(cp.tier)} (${esc(cp.family)})</span>
                <div class="flex items-center gap-2">
                  <span class="font-bold text-nexa-blue">$${Number(cp.grandTotal).toLocaleString()}</span>
                  <button onclick="deleteCostProjection('${esc(cp.id)}')" class="text-slate-400 hover:text-rose-600 font-bold">✕</button>
                </div>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    </div>
  `;
}

function renderEmployeeVisa() {
  const exp = getExpat();
  if (!exp) {
    return `
      <div class="nexa-card rounded-2xl p-10 text-center max-w-lg mx-auto">
        <h3 class="text-lg font-extrabold text-slate-900">No Expatriate Profile Selected</h3>
        <p class="text-xs text-slate-500 mt-2 mb-5">Onboard your first expatriate to track 183-day OECD tax presence, Schengen 90/180 rolling limits, WFA compliance, and work permit stages.</p>
        ${isAdmin() ? `<button onclick="openExpatModal()" class="nexa-press px-5 py-2.5 rounded-xl bg-nexa-blue hover:bg-blue-700 text-white text-xs font-bold">+ Onboard Expatriate</button>` : ''}
      </div>
    `;
  }

  const admin = isAdmin();
  const p = exp.workPermits[0] || {};
  const dLeft = daysLeft(p.expiryDate);
  const hDays = hostDaysFor(exp);
  const cap = budgetFor(exp);
  const spent = spentFor(exp);
  const schengen = Number(exp.schengenUsedDays || 0);
  const rule = COUNTRY_RULES[wfaState.targetCountry] || { schengen: false, visaFreeBusinessDays: 30, peRiskDays: 60 };
  const planned = Math.max(1, Number(wfaState.plannedDays) || 1);
  const projSchengen = serverWfaResult ? serverWfaResult.projectedSchengen : (rule.schengen ? schengen + planned : schengen);
  const projTax = serverWfaResult ? serverWfaResult.projectedTaxDays : (wfaState.targetCountry === exp.hostCountry ? hDays + planned : planned);
  const isSchengenBreach = serverWfaResult ? serverWfaResult.isSchengenBreach : (rule.schengen && projSchengen > 90);
  const isTaxBreach = serverWfaResult ? serverWfaResult.isTaxBreach : (projTax >= 183);
  const isPermitRisk = serverWfaResult ? serverWfaResult.isWorkPermitRisk : (wfaState.activity === 'CLIENT_DELIVERY' || (wfaState.activity === 'REMOTE_WORK' && planned > 14) || planned > rule.visaFreeBusinessDays);
  const isPeRisk = serverWfaResult ? serverWfaResult.isPeRisk : (wfaState.activity === 'CLIENT_DELIVERY' && planned >= rule.peRiskDays);
  const verdict = serverWfaResult ? serverWfaResult.verdict : ((isSchengenBreach || isTaxBreach || isPeRisk) ? 'RED' : (isPermitRisk || projSchengen > 75 || projTax > 150) ? 'AMBER' : 'GREEN');

  return `
    <div class="nexa-card rounded-2xl p-6">
      <div class="flex flex-wrap justify-between items-start gap-4">
        <div>
          <span class="text-[11px] font-mono font-bold text-nexa-blue">${esc(exp.employeeId)} • ${esc(exp.department)}</span>
          <h3 class="text-2xl font-extrabold text-slate-900">${esc(exp.fullName)}</h3>
          <p class="text-xs text-slate-500">${esc(exp.jobTitle)} • ${esc(exp.originCountry)} → ${esc(exp.hostCountry)} (${esc(exp.city)})</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button onclick="openModal('travelModal')" class="nexa-press px-3.5 py-2 rounded-xl bg-nexa-blue hover:bg-blue-700 text-white text-xs font-bold">+ Log Stay Days</button>
          <button onclick="openModal('expenseModal')" class="nexa-press px-3.5 py-2 rounded-xl bg-nexa-teal hover:bg-teal-700 text-white text-xs font-bold">+ File Expense</button>
          ${admin ? `<button onclick="openExpatModal('${esc(exp.id)}')" class="nexa-press px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold">Edit</button><button onclick="deleteExpat('${esc(exp.id)}')" class="nexa-press px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold">Delete</button>` : ''}
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mt-5">
        <div class="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
          <div class="flex justify-between text-xs mb-1.5">
            <span class="text-slate-600 font-medium">183-Day OECD Tax Presence</span>
            <span class="font-bold ${hDays >= 183 ? 'text-rose-600' : 'text-nexa-blue'}">${hDays} / 183d</span>
          </div>
          <div class="w-full bg-slate-200 h-2 rounded-full overflow-hidden"><div class="${hDays >= 183 ? 'bg-rose-500' : 'bg-nexa-blue'} h-full transition-all duration-700" style="width:${Math.min(100, Math.round((hDays / 183) * 100))}%"></div></div>
          <p class="text-[11px] text-slate-500 mt-2">${hDays >= 183 ? 'Shadow payroll active' : `${183 - hDays}d safe buffer remaining`}</p>
        </div>

        <div class="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
          <div class="flex justify-between text-xs mb-1.5">
            <span class="text-slate-600 font-medium">Schengen 90/180 Rolling</span>
            <span class="font-bold ${schengen > 75 ? 'text-rose-600' : 'text-nexa-blue'}">${schengen} / 90d</span>
          </div>
          <div class="w-full bg-slate-200 h-2 rounded-full overflow-hidden"><div class="${schengen > 75 ? 'bg-rose-500' : 'bg-nexa-blue'} h-full transition-all duration-700" style="width:${Math.min(100, Math.round((schengen / 90) * 100))}%"></div></div>
          <div class="flex justify-between items-center mt-2">
            <span class="text-[11px] text-slate-500">${Math.max(0, 90 - schengen)}d remaining</span>
            <div class="flex gap-1">
              <button onclick="adjustSchengen(-5)" class="nexa-press px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-bold text-slate-700">-5d</button>
              <button onclick="adjustSchengen(5)" class="nexa-press px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-bold text-slate-700">+5d</button>
            </div>
          </div>
        </div>

        <div class="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
          <div class="flex justify-between text-xs mb-1.5">
            <span class="text-slate-600 font-medium">Relocation Stipend Pool</span>
            <span class="font-bold text-emerald-600">$${spent.toLocaleString()} / $${cap.toLocaleString()}</span>
          </div>
          <div class="w-full bg-slate-200 h-2 rounded-full overflow-hidden"><div class="bg-emerald-500 h-full transition-all duration-700" style="width:${Math.min(100, Math.round((spent / (cap || 1)) * 100))}%"></div></div>
          <p class="text-[11px] text-slate-500 mt-2">$${Math.max(0, cap - spent).toLocaleString()} allowance available</p>
        </div>
      </div>

      ${exp.travelRecords.length ? `
        <div class="mt-5 pt-4 border-t border-slate-100">
          <p class="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2">Logged Travel Presence History (${exp.travelRecords.length})</p>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
            ${exp.travelRecords.map((tr) => `
              <div class="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/70 flex justify-between items-center text-xs">
                <div>
                  <span class="font-bold text-slate-800">${esc(tr.country)}</span>
                  <span class="text-slate-500 ml-1">(${esc(tr.entryDate)} → ${esc(tr.exitDate)})</span>
                  <div class="text-[11px] text-slate-500">${esc(tr.purpose)} • ${tr.durationDays}d</div>
                </div>
                <button onclick="deleteTravelLog('${esc(exp.id)}','${esc(tr.id)}')" class="text-slate-400 hover:text-rose-600 font-bold px-1.5">✕</button>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div class="nexa-card rounded-2xl p-6">
        <div class="flex justify-between items-center mb-4">
          <div>
            <p class="text-[10px] font-extrabold uppercase tracking-wider text-nexa-blue">WFA Risk Engine</p>
            <h3 class="text-base font-extrabold text-slate-900">Pre-Travel & Remote Work Risk Check</h3>
          </div>
          <button onclick="runServerWfaCheck()" class="nexa-press px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-nexa-blue text-[11px] font-bold">Verify via API</button>
        </div>
        <div class="space-y-3 text-xs">
          <div>
            <label class="block text-[10px] font-bold text-slate-500 mb-1.5">DESTINATION COUNTRY</label>
            <div class="flex flex-wrap gap-1.5">
              ${Object.keys(COUNTRY_RULES).map((c) => `<button onclick="wfaState.targetCountry='${c}';serverWfaResult=null;renderApp(false)" class="nexa-press px-2.5 py-1.5 rounded-lg font-bold transition ${wfaState.targetCountry === c ? 'bg-nexa-blue text-white' : 'bg-slate-100 text-slate-600'}">${c}</button>`).join('')}
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-[10px] font-bold text-slate-500 mb-1">ACTIVITY TYPE</label>
              <select onchange="wfaState.activity=this.value;serverWfaResult=null;renderApp(false)" class="w-full bg-nexa-input rounded-xl px-2.5 py-2 text-slate-900 outline-none">
                <option value="MEETINGS" ${wfaState.activity === 'MEETINGS' ? 'selected' : ''}>Business Meetings</option>
                <option value="REMOTE_WORK" ${wfaState.activity === 'REMOTE_WORK' ? 'selected' : ''}>Remote Work (WFA)</option>
                <option value="CLIENT_DELIVERY" ${wfaState.activity === 'CLIENT_DELIVERY' ? 'selected' : ''}>On-Site Delivery</option>
              </select>
            </div>
            <div>
              <label class="block text-[10px] font-bold text-slate-500 mb-1">PLANNED DAYS</label>
              <input type="number" min="1" value="${wfaState.plannedDays}" onchange="wfaState.plannedDays=Number(this.value)||1;serverWfaResult=null;renderApp(false)" class="w-full bg-nexa-input rounded-xl px-3 py-2 text-slate-900 outline-none" />
            </div>
          </div>
        </div>
        <div class="mt-4 p-4 rounded-xl border transition ${verdict === 'RED' ? 'bg-rose-50 border-rose-200' : verdict === 'AMBER' ? 'bg-amber-50 border-amber-200' : 'bg-emerald-50 border-emerald-200'} text-xs space-y-1.5">
          <div class="font-extrabold ${verdict === 'RED' ? 'text-rose-800' : verdict === 'AMBER' ? 'text-amber-800' : 'text-emerald-800'}">
            ${verdict === 'RED' ? 'HIGH RISK — COMPLIANCE APPROVAL REQUIRED' : verdict === 'AMBER' ? 'CAUTION — PERMIT OR PAYROLL REVIEW' : 'AUTO-APPROVED — LOW COMPLIANCE RISK'}
          </div>
          <p class="text-slate-700">• Immigration: ${isPermitRisk ? 'Short-term Work Permit / A1 Certificate required.' : 'Covered under business visitor waiver.'}</p>
          <p class="text-slate-700">• Tax Residency: ${isTaxBreach ? `Exceeds 183-day threshold (${projTax}d projected).` : `Safe (${projTax}/183 days projected).`}</p>
          <p class="text-slate-700">• Corporate PE Risk: ${isPeRisk ? 'Permanent Establishment exposure flagged for Legal.' : 'No Permanent Establishment trigger detected.'}</p>
        </div>
      </div>

      <div class="nexa-card rounded-2xl p-6">
        <div class="flex justify-between items-center mb-3">
          <div>
            <p class="text-[10px] font-extrabold uppercase tracking-wider text-nexa-teal">Active Work Permit</p>
            <h3 class="text-base font-extrabold text-slate-900">${esc(p.permitType || 'Work Permit')}</h3>
          </div>
          <div class="flex items-center gap-2">
            <span class="px-2.5 py-1 rounded-full text-xs font-bold ${dLeft <= 30 ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}">${dLeft}d left</span>
            ${p.id ? `<button onclick="openPermitModal('${esc(p.id)}')" class="text-xs font-bold text-nexa-blue hover:underline">Edit</button>` : ''}
          </div>
        </div>
        <div class="space-y-2 my-4">
          ${[
            { k: 'cosAssigned', label: '1. Certificate of Sponsorship (CoS) Assigned', v: p.cosAssigned },
            { k: 'medicalCompleted', label: '2. Medical & Police Clearances Verified', v: p.medicalCompleted },
            { k: 'biometricsDone', label: '3. Biometrics Consulate Appointment Done', v: p.biometricsDone },
            { k: 'submittedToGovt', label: '4. Submitted to Host Government Authorities', v: p.submittedToGovt },
          ].map((st) => `
            <button onclick="toggleVisaStep('${esc(exp.id)}','${esc(p.id)}','${st.k}')" class="nexa-press w-full p-3 rounded-xl border text-left text-xs font-bold transition ${st.v ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-nexa-blue'}">
              ${st.v ? '✓ ' : '○ '}${st.label}
            </button>
          `).join('')}
        </div>
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 italic">Counsel Note: "${esc(p.counselNotes || 'Active monitoring.')}"</div>
      </div>
    </div>
  `;
}

function renderNotifications() {
  const admin = isAdmin();
  return `
    <div class="space-y-6">
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div class="lg:col-span-2 nexa-card rounded-2xl p-6">
          <div class="flex justify-between items-center mb-4">
            <div>
              <p class="text-[10px] font-extrabold uppercase tracking-wider text-rose-600">Compliance & Ops Alerts</p>
              <h3 class="text-base font-extrabold text-slate-900">Notification Center</h3>
            </div>
            <button onclick="markAllRead()" class="nexa-press px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700">Mark All Read</button>
          </div>
          <div class="space-y-2.5">
            ${state.notifications.map((n, i) => `
              <div style="--d:${i * 50}ms" class="anim-stagger p-4 rounded-xl bg-slate-50 border ${n.read ? 'border-slate-200 opacity-65' : 'border-blue-200 bg-blue-50/40'} flex justify-between items-start gap-3">
                <div>
                  <div class="flex items-center gap-2">
                    <span class="px-2 py-0.5 rounded text-[10px] font-extrabold ${n.type === 'CRITICAL' ? 'bg-rose-100 text-rose-700' : n.type === 'WARNING' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-nexa-blue'}">${esc(n.type)}</span>
                    <span class="text-xs font-bold text-slate-900">${esc(n.title)}</span>
                  </div>
                  <p class="text-xs text-slate-600 mt-1">${esc(n.body)}</p>
                </div>
                <span class="text-[10px] font-bold ${n.read ? 'text-slate-400' : 'text-nexa-blue'}">${n.read ? 'Read' : 'New'}</span>
              </div>
            `).join('') || `<div class="text-xs text-slate-500 py-4 text-center">No notifications.</div>`}
          </div>
        </div>

        <div class="nexa-card rounded-2xl p-6 space-y-4">
          <div>
            <p class="text-[10px] font-extrabold uppercase tracking-wider text-nexa-blue">Account & Security</p>
            <h3 class="text-base font-extrabold text-slate-900">Workspace Settings</h3>
          </div>
          ${admin ? `
            <form onsubmit="updateOrgName(event)" class="space-y-2">
              <label class="block text-[10px] font-bold text-slate-500 uppercase">Organization Name</label>
              <div class="flex gap-2">
                <input id="inOrgName" value="${esc((state.organization && state.organization.name) || '')}" required class="flex-1 bg-nexa-input rounded-xl px-3 py-2 text-xs text-slate-900 outline-none" />
                <button type="submit" class="nexa-press px-3 py-2 rounded-xl bg-nexa-blue text-white text-xs font-bold">Save</button>
              </div>
            </form>
          ` : ''}
          <form onsubmit="changePassword(event)" class="space-y-2 pt-2 border-t border-slate-100">
            <label class="block text-[10px] font-bold text-slate-500 uppercase">Change Password</label>
            <input id="inCurPwd" type="password" placeholder="Current password" required class="w-full bg-nexa-input rounded-xl px-3 py-2 text-xs text-slate-900 outline-none" />
            <input id="inNewPwd" type="password" minlength="8" placeholder="New password (8+ chars)" required class="w-full bg-nexa-input rounded-xl px-3 py-2 text-xs text-slate-900 outline-none" />
            <button type="submit" class="nexa-press w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold">Update Password</button>
          </form>
          ${admin && state.expatriates.length === 0 ? `<button onclick="seedEnterpriseDemoData()" class="nexa-press w-full py-2.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-nexa-blue text-xs font-bold">Load Enterprise Demo Dataset</button>` : ''}
          <button onclick="handleLogout('Signed out safely')" class="nexa-press w-full py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold">Sign Out</button>
        </div>
      </div>

      ${admin ? `
        <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div class="lg:col-span-5 nexa-card rounded-2xl p-6 space-y-4">
            <div>
              <p class="text-[10px] font-extrabold uppercase tracking-wider text-nexa-blue">RBAC Access Control</p>
              <h3 class="text-base font-extrabold text-slate-900">Team Members (${state.users.length})</h3>
            </div>
            <form onsubmit="inviteTeamUser(event)" class="space-y-2.5 text-xs">
              <input id="inUsrName" placeholder="Full Name *" required class="w-full bg-nexa-input rounded-xl px-3 py-2 text-slate-900 outline-none" />
              <input id="inUsrEmail" type="email" placeholder="Work Email *" required class="w-full bg-nexa-input rounded-xl px-3 py-2 text-slate-900 outline-none" />
              <div class="grid grid-cols-2 gap-2">
                <input id="inUsrPwd" type="password" minlength="8" placeholder="Temp Password *" required class="bg-nexa-input rounded-xl px-3 py-2 text-slate-900 outline-none" />
                <select id="inUsrRole" class="bg-nexa-input rounded-xl px-3 py-2 text-slate-900 outline-none">
                  <option value="ADMIN">Admin</option>
                  <option value="USER">Expat User</option>
                </select>
              </div>
              <button type="submit" class="nexa-press w-full py-2.5 rounded-xl bg-nexa-blue hover:bg-blue-700 text-white font-bold">+ Provision Account</button>
            </form>
            <div class="divide-y divide-slate-100">
              ${state.users.map((u) => `
                <div class="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div class="min-w-0">
                    <div class="font-bold text-slate-900 truncate">${esc(u.fullName)}</div>
                    <div class="text-[11px] text-slate-500 truncate">${esc(u.email)}</div>
                  </div>
                  <div class="flex items-center gap-2 shrink-0">
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${u.role === 'ADMIN' ? 'bg-blue-50 text-nexa-blue' : 'bg-teal-50 text-nexa-teal'}">${esc(u.role)}</span>
                    ${authSession && u.id !== authSession.user.sub ? `<button onclick="removeTeamUser('${esc(u.id)}')" class="text-slate-400 hover:text-rose-600 font-bold">✕</button>` : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="lg:col-span-7 nexa-card rounded-2xl p-6">
            <div class="flex justify-between items-center mb-4">
              <div>
                <p class="text-[10px] font-extrabold uppercase tracking-wider text-nexa-teal">SOC 2 Compliance Trail</p>
                <h3 class="text-base font-extrabold text-slate-900">Immutable Audit Logs</h3>
              </div>
              <span class="text-xs font-bold text-slate-500">${state.auditLogs.length} events</span>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full text-left text-xs">
                <thead>
                  <tr class="border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-500">
                    <th class="py-2 pr-4">Timestamp</th>
                    <th class="py-2 pr-4">Actor</th>
                    <th class="py-2 pr-4">Action</th>
                    <th class="py-2">Entity</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  ${state.auditLogs.slice(0, 20).map((log) => `
                    <tr>
                      <td class="py-2.5 pr-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">${new Date(log.created_at).toLocaleString()}</td>
                      <td class="py-2.5 pr-4 font-semibold text-slate-800">${esc(log.actor_email)}</td>
                      <td class="py-2.5 pr-4"><span class="px-2 py-0.5 rounded bg-blue-50 text-nexa-blue font-bold text-[10px]">${esc(log.action)}</span></td>
                      <td class="py-2.5 text-slate-600">${esc(log.entity_type)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

async function seedEnterpriseDemoData() {
  try {
    showToast('Seeding enterprise records into PostgreSQL...');
    state = await apiCall('/api/org/seed-demo', 'POST');
    if (state.expatriates.length) selectedExpatId = state.expatriates[0].id;
    renderApp(true);
    showToast('Enterprise demo dataset live in PostgreSQL');
  } catch (err) { showToast(err.message, true); }
}

async function updateOrgName(e) {
  e.preventDefault();
  const name = document.getElementById('inOrgName').value.trim();
  if (!name) return;
  try {
    const updated = await apiCall('/api/organization', 'PATCH', { name });
    state.organization = updated;
    renderApp(false);
    showToast('Organization updated');
  } catch (err) { showToast(err.message, true); }
}

async function changePassword(e) {
  e.preventDefault();
  try {
    await apiCall('/api/auth/change-password', 'POST', {
      currentPassword: document.getElementById('inCurPwd').value,
      newPassword: document.getElementById('inNewPwd').value,
    });
    e.target.reset();
    showToast('Password updated securely');
  } catch (err) { showToast(err.message, true); }
}

async function inviteTeamUser(e) {
  e.preventDefault();
  try {
    const created = await apiCall('/api/users', 'POST', {
      fullName: document.getElementById('inUsrName').value.trim(),
      email: document.getElementById('inUsrEmail').value.trim(),
      password: document.getElementById('inUsrPwd').value,
      role: document.getElementById('inUsrRole').value,
    });
    state.users.unshift(created);
    e.target.reset();
    renderApp(false);
    showToast(`Provisioned ${created.email}`);
  } catch (err) { showToast(err.message, true); }
}

async function removeTeamUser(id) {
  if (!confirm('Revoke access for this user?')) return;
  try {
    await apiCall(`/api/users/${id}`, 'DELETE');
    state.users = state.users.filter((u) => u.id !== id);
    renderApp(false);
    showToast('User access revoked');
  } catch (err) { showToast(err.message, true); }
}

async function addDailyActivity(e) {
  e.preventDefault();
  const title = document.getElementById('inActTitle').value.trim();
  const time = (document.getElementById('inActTime')?.value || '03:30 PM').trim();
  if (!title) return;
  try {
    const created = await apiCall('/api/ops/activities', 'POST', { title, time, owner: authSession.user.fullName });
    state.ops.dailyActivities.push(created);
    renderApp(false);
    showToast('Activity saved');
  } catch (err) { showToast(err.message, true); }
}

async function toggleActivity(id) {
  try {
    const updated = await apiCall(`/api/ops/activities/${id}`, 'PATCH');
    const idx = state.ops.dailyActivities.findIndex((a) => a.id === id);
    if (idx !== -1) state.ops.dailyActivities[idx] = updated;
    renderApp(false);
  } catch (err) { showToast(err.message, true); }
}

async function deleteActivity(id) {
  try {
    await apiCall(`/api/ops/activities/${id}`, 'DELETE');
    state.ops.dailyActivities = state.ops.dailyActivities.filter((a) => a.id !== id);
    renderApp(false);
    showToast('Activity removed');
  } catch (err) { showToast(err.message, true); }
}

async function syncAllDepts() {
  try {
    await apiCall('/api/ops/departments/sync-all', 'POST');
    state.ops.departments.forEach((d) => { d.status = 'SYNCED'; });
    renderApp(false);
    showToast('All departments synchronized');
  } catch (err) { showToast(err.message, true); }
}

async function toggleDept(id) {
  try {
    const updated = await apiCall(`/api/ops/departments/${id}`, 'PATCH');
    const idx = state.ops.departments.findIndex((d) => d.id === id);
    if (idx !== -1) state.ops.departments[idx].status = updated.status;
    renderApp(false);
  } catch (err) { showToast(err.message, true); }
}

async function toggleVisaStep(expatId, permitId, field) {
  const exp = state.expatriates.find((e) => e.id === expatId);
  const permit = exp && exp.workPermits.find((p) => p.id === permitId);
  if (!permit) return;
  try {
    const updated = await apiCall(`/api/visas/${permitId}/renewal-workflow`, 'PATCH', { [field]: !permit[field] });
    Object.assign(permit, updated);
    renderApp(false);
    showToast('Visa SLA stage saved');
  } catch (err) { showToast(err.message, true); }
}

async function submitPermitEdit(e) {
  e.preventDefault();
  const permitId = document.getElementById('inPermitId').value;
  try {
    const updated = await apiCall(`/api/visas/${permitId}/renewal-workflow`, 'PATCH', {
      permitType: document.getElementById('inPermitType').value.trim(),
      expiryDate: document.getElementById('inPermitExpiry').value,
      counselNotes: document.getElementById('inPermitNotes').value.trim(),
    });
    state.expatriates.forEach((ex) => {
      const p = ex.workPermits.find((x) => x.id === permitId);
      if (p) Object.assign(p, updated);
    });
    closeModal('permitModal');
    renderApp(false);
    showToast('Work permit updated');
  } catch (err) { showToast(err.message, true); }
}

async function addPartner(e) {
  e.preventDefault();
  const payload = {
    name: document.getElementById('inPrtName').value.trim(),
    type: document.getElementById('inPrtType').value,
    category: document.getElementById('inPrtCat').value.trim(),
  };
  try {
    const created = await apiCall('/api/ops/partners', 'POST', payload);
    state.ops.partners.unshift(created);
    closeModal('partnerModal');
    e.target.reset();
    partnerTab = payload.type === 'Client' ? 'Client' : 'Vendor';
    renderApp(true);
    showToast(`${created.name} onboarded`);
  } catch (err) { showToast(err.message, true); }
}

async function togglePartner(id) {
  try {
    const updated = await apiCall(`/api/ops/partners/${id}`, 'PATCH');
    const idx = state.ops.partners.findIndex((p) => p.id === id);
    if (idx !== -1) state.ops.partners[idx].status = updated.status;
    renderApp(false);
    showToast(`${updated.name}: ${updated.status === 'VERIFIED' ? 'Verified' : 'In KYB'}`);
  } catch (err) { showToast(err.message, true); }
}

async function deletePartner(id) {
  try {
    await apiCall(`/api/ops/partners/${id}`, 'DELETE');
    state.ops.partners = state.ops.partners.filter((p) => p.id !== id);
    renderApp(false);
    showToast('Partner removed');
  } catch (err) { showToast(err.message, true); }
}

async function addTask(e) {
  e.preventDefault();
  const priority = document.getElementById('inTaskPriority').value;
  const payload = {
    title: document.getElementById('inTaskTitle').value.trim(),
    subtitle: priority === 'MEDIUM' ? 'Medium' : priority === 'LOW' ? 'Low' : 'High',
    assignee: document.getElementById('inTaskAssignee').value.trim(),
    priority,
    due: document.getElementById('inTaskDue').value.trim(),
  };
  try {
    const created = await apiCall('/api/ops/tasks', 'POST', payload);
    state.ops.tasks.unshift(created);
    closeModal('taskModal');
    e.target.reset();
    if (currentPage !== 'tasks_kpis') navigate('tasks_kpis');
    else renderApp(false);
    showToast('Task saved');
  } catch (err) { showToast(err.message, true); }
}

async function toggleTask(id) {
  try {
    const updated = await apiCall(`/api/ops/tasks/${id}`, 'PATCH');
    const idx = state.ops.tasks.findIndex((t) => t.id === id);
    if (idx !== -1) state.ops.tasks[idx].done = updated.done;
    renderApp(false);
  } catch (err) { showToast(err.message, true); }
}

async function deleteTask(id) {
  try {
    await apiCall(`/api/ops/tasks/${id}`, 'DELETE');
    state.ops.tasks = state.ops.tasks.filter((t) => t.id !== id);
    renderApp(false);
    showToast('Task deleted');
  } catch (err) { showToast(err.message, true); }
}

async function addIssue(e) {
  e.preventDefault();
  const payload = { title: document.getElementById('inIncTitle').value.trim(), severity: document.getElementById('inIncSev').value, owner: authSession.user.fullName };
  try {
    const created = await apiCall('/api/ops/issues', 'POST', payload);
    state.ops.issues.unshift(created);
    e.target.reset();
    renderApp(false);
    showToast('Incident escalated');
  } catch (err) { showToast(err.message, true); }
}

async function toggleIssue(id) {
  try {
    const updated = await apiCall(`/api/ops/issues/${id}`, 'PATCH');
    const idx = state.ops.issues.findIndex((i) => i.id === id);
    if (idx !== -1) state.ops.issues[idx].status = updated.status;
    renderApp(false);
  } catch (err) { showToast(err.message, true); }
}

async function deleteIssue(id) {
  try {
    await apiCall(`/api/ops/issues/${id}`, 'DELETE');
    state.ops.issues = state.ops.issues.filter((i) => i.id !== id);
    renderApp(false);
    showToast('Incident deleted');
  } catch (err) { showToast(err.message, true); }
}

async function addCxTicket(e) {
  e.preventDefault();
  const exp = getExpat();
  const payload = { client: exp ? exp.fullName : authSession.user.fullName, topic: document.getElementById('inCxTopic').value.trim() };
  try {
    const created = await apiCall('/api/ops/cx-tickets', 'POST', payload);
    state.ops.cxTickets.unshift(created);
    e.target.reset();
    renderApp(false);
    showToast('Support ticket logged');
  } catch (err) { showToast(err.message, true); }
}

async function toggleCxTicket(id) {
  try {
    const updated = await apiCall(`/api/ops/cx-tickets/${id}`, 'PATCH');
    const idx = state.ops.cxTickets.findIndex((c) => c.id === id);
    if (idx !== -1) state.ops.cxTickets[idx].status = updated.status;
    renderApp(false);
  } catch (err) { showToast(err.message, true); }
}

async function deleteCxTicket(id) {
  try {
    await apiCall(`/api/ops/cx-tickets/${id}`, 'DELETE');
    state.ops.cxTickets = state.ops.cxTickets.filter((c) => c.id !== id);
    renderApp(false);
    showToast('Ticket deleted');
  } catch (err) { showToast(err.message, true); }
}

async function addSop(e) {
  e.preventDefault();
  const title = document.getElementById('inSopTitle').value.trim();
  try {
    const created = await apiCall('/api/ops/sops', 'POST', { title, version: 'v1.0' });
    state.ops.sops.unshift(created);
    e.target.reset();
    renderApp(false);
    showToast('SOP published');
  } catch (err) { showToast(err.message, true); }
}

async function deleteSop(id) {
  try {
    await apiCall(`/api/ops/sops/${id}`, 'DELETE');
    state.ops.sops = state.ops.sops.filter((s) => s.id !== id);
    renderApp(false);
    showToast('SOP deleted');
  } catch (err) { showToast(err.message, true); }
}

async function addVaultDocSlot(e) {
  e.preventDefault();
  const exp = getExpat();
  if (!exp) return;
  try {
    const created = await apiCall('/api/vault/documents', 'POST', {
      expatriateId: exp.id,
      name: document.getElementById('inVaultDocName').value.trim(),
    });
    state.vault.documents.unshift(created);
    e.target.reset();
    renderApp(false);
    showToast('Document slot added');
  } catch (err) { showToast(err.message, true); }
}

async function deleteVaultDoc(id) {
  try {
    await apiCall(`/api/vault/documents/${id}`, 'DELETE');
    state.vault.documents = state.vault.documents.filter((d) => d.id !== id);
    renderApp(false);
    showToast('Document slot deleted');
  } catch (err) { showToast(err.message, true); }
}

function triggerVaultUpload(docId) {
  pendingUploadDocId = docId;
  const input = document.getElementById('vaultFileInput');
  input.value = '';
  input.click();
}

async function handleVaultFileSelected(e) {
  const file = e.target.files && e.target.files[0];
  const docId = pendingUploadDocId;
  if (!file || !docId) return;
  showToast(`Uploading ${file.name}...`);
  try {
    const signed = await apiCall('/api/vault/upload-url', 'POST', { documentId: docId, fileName: file.name });
    if (!signed || !signed.signedUrl) throw new Error('Could not generate storage upload URL. Ensure private "vault" bucket exists.');
    const upRes = await fetch(signed.signedUrl, {
      method: 'PUT',
      headers: { 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'true' },
      body: file,
    });
    if (!upRes.ok) throw new Error('Storage upload failed');

    const updated = await apiCall(`/api/vault/documents/${docId}`, 'PATCH', {
      meta: `${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)`,
      storagePath: signed.path,
    });
    const idx = state.vault.documents.findIndex((d) => d.id === docId);
    if (idx !== -1) state.vault.documents[idx] = updated;
    renderApp(false);
    showToast('Document uploaded & encrypted');
  } catch (err) {
    showToast(err.message || 'Upload failed', true);
  } finally {
    pendingUploadDocId = null;
  }
}

async function downloadVaultDoc(docId) {
  try {
    const res = await apiCall(`/api/vault/documents/${docId}/download`, 'GET');
    if (res && res.url) window.open(res.url, '_blank', 'noopener');
  } catch (err) { showToast(err.message, true); }
}

async function addChecklistStep(e) {
  e.preventDefault();
  const exp = getExpat();
  if (!exp) return;
  try {
    const created = await apiCall('/api/vault/checklist', 'POST', {
      expatriateId: exp.id,
      task: document.getElementById('inChecklistTask').value.trim(),
    });
    state.vault.checklist.push(created);
    e.target.reset();
    renderApp(false);
    showToast('Checklist step added');
  } catch (err) { showToast(err.message, true); }
}

async function toggleVaultCheck(id) {
  try {
    const updated = await apiCall(`/api/vault/checklist/${id}`, 'PATCH');
    const idx = state.vault.checklist.findIndex((c) => c.id === id);
    if (idx !== -1) state.vault.checklist[idx].done = updated.done;
    renderApp(false);
  } catch (err) { showToast(err.message, true); }
}

async function submitExpatForm(e) {
  e.preventDefault();
  const editId = document.getElementById('inExpatId').value;
  const payload = {
    fullName: document.getElementById('inExpatName').value.trim(),
    email: document.getElementById('inExpatEmail').value.trim(),
    department: document.getElementById('inExpatDept').value.trim(),
    jobTitle: document.getElementById('inExpatTitle').value.trim(),
    originCountry: document.getElementById('inExpatOrigin').value.trim(),
    hostCountry: document.getElementById('inExpatHost').value.trim(),
    city: document.getElementById('inExpatCity').value.trim(),
  };

  try {
    if (editId) {
      await apiCall(`/api/expatriates/${editId}`, 'PATCH', payload);
      closeModal('expatModal');
      await loadWorkspace(false);
      showToast('Expatriate profile updated');
    } else {
      const portalPassword = document.getElementById('inExpatPassword').value;
      payload.permitType = document.getElementById('inExpatPermit').value.trim() || 'Skilled Worker Visa';
      if (portalPassword) payload.portalPassword = portalPassword;
      const created = await apiCall('/api/expatriates', 'POST', payload);
      selectedExpatId = created.id;
      closeModal('expatModal');
      e.target.reset();
      await loadWorkspace(false);
      showToast(`${created.fullName} onboarded${portalPassword ? ' with portal login' : ''}`);
    }
  } catch (err) { showToast(err.message, true); }
}

async function deleteExpat(id) {
  if (!confirm('Delete this expatriate and all associated permits, claims, and vault entries?')) return;
  try {
    await apiCall(`/api/expatriates/${id}`, 'DELETE');
    await loadWorkspace(false);
    showToast('Expatriate deleted');
  } catch (err) { showToast(err.message, true); }
}

async function submitNewExpense(e) {
  e.preventDefault();
  const exp = getExpat();
  if (!exp) return;
  try {
    const created = await apiCall('/api/expenses', 'POST', {
      expatriateId: exp.id,
      title: document.getElementById('inExpTitle').value.trim(),
      vendor: document.getElementById('inExpVendor').value.trim(),
      category: document.getElementById('inExpCategory').value,
      currency: document.getElementById('inExpCurrency').value,
      amount: Number(document.getElementById('inExpAmount').value),
    });
    exp.expenseClaims.unshift(created);
    closeModal('expenseModal');
    e.target.reset();
    renderApp(false);
    showToast('Expense claim filed');
  } catch (err) { showToast(err.message, true); }
}

async function updateClaimStatus(expatId, claimId, status) {
  try {
    const updated = await apiCall(`/api/expenses/${claimId}/status`, 'PATCH', { status });
    const exp = state.expatriates.find((e) => e.id === expatId);
    const claim = exp && exp.expenseClaims.find((c) => c.id === claimId);
    if (claim) claim.status = updated.status;
    renderApp(false);
    showToast(`Claim marked ${updated.status}`);
  } catch (err) { showToast(err.message, true); }
}

async function deleteClaim(expatId, claimId) {
  try {
    await apiCall(`/api/expenses/${claimId}`, 'DELETE');
    const exp = state.expatriates.find((e) => e.id === expatId);
    if (exp) exp.expenseClaims = exp.expenseClaims.filter((c) => c.id !== claimId);
    renderApp(false);
    showToast('Expense claim deleted');
  } catch (err) { showToast(err.message, true); }
}

async function submitTravelLog(e) {
  e.preventDefault();
  const exp = getExpat();
  if (!exp) return;
  try {
    const created = await apiCall('/api/travel-logs', 'POST', {
      expatriateId: exp.id,
      country: document.getElementById('inTrCountry').value.trim(),
      entryDate: document.getElementById('inTrEntry').value,
      exitDate: document.getElementById('inTrExit').value,
      purpose: document.getElementById('inTrPurpose').value.trim(),
    });
    exp.travelRecords.push(created);
    closeModal('travelModal');
    renderApp(false);
    showToast(`Logged +${created.durationDays} presence days`);
  } catch (err) { showToast(err.message, true); }
}

async function deleteTravelLog(expatId, logId) {
  try {
    await apiCall(`/api/travel-logs/${logId}`, 'DELETE');
    const exp = state.expatriates.find((e) => e.id === expatId);
    if (exp) exp.travelRecords = exp.travelRecords.filter((t) => t.id !== logId);
    renderApp(false);
    showToast('Travel stay deleted');
  } catch (err) { showToast(err.message, true); }
}

async function adjustSchengen(delta) {
  const exp = getExpat();
  if (!exp) return;
  const next = Math.max(0, Math.min(180, Number(exp.schengenUsedDays || 0) + delta));
  try {
    const updated = await apiCall(`/api/expatriates/${exp.id}/schengen`, 'PATCH', { schengenUsedDays: next });
    exp.schengenUsedDays = updated.schengenUsedDays;
    serverWfaResult = null;
    renderApp(false);
  } catch (err) { showToast(err.message, true); }
}

async function runServerWfaCheck() {
  const exp = getExpat();
  if (!exp) return;
  try {
    serverWfaResult = await apiCall('/api/compliance/check', 'POST', {
      targetCountry: wfaState.targetCountry,
      plannedDays: Number(wfaState.plannedDays) || 1,
      activity: wfaState.activity,
      schengenUsed: Number(exp.schengenUsedDays) || 0,
      currentHostDays: hostDaysFor(exp),
      hostCountry: exp.hostCountry,
    });
    renderApp(false);
    showToast(`Compliance Engine Verdict: ${serverWfaResult.verdict}`);
  } catch (err) { showToast(err.message, true); }
}

async function lockCostProjection() {
  const m = computeCostModel();
  try {
    const created = await apiCall('/api/cost-projections', 'POST', {
      ...costState,
      directSubtotal: m.directSubtotal,
      taxGrossUp: m.taxGrossUp,
      grandTotal: m.grandTotal,
    });
    state.costProjections.unshift(created);
    renderApp(false);
    showToast(`Locked $${m.grandTotal.toLocaleString()} budget projection`);
  } catch (err) { showToast(err.message, true); }
}

async function deleteCostProjection(id) {
  try {
    await apiCall(`/api/cost-projections/${id}`, 'DELETE');
    state.costProjections = state.costProjections.filter((c) => c.id !== id);
    renderApp(false);
    showToast('Projection removed');
  } catch (err) { showToast(err.message, true); }
}

async function markAllRead() {
  try {
    await apiCall('/api/notifications/read-all', 'POST');
    state.notifications.forEach((n) => { n.read = true; });
    renderApp(false);
    showToast('All alerts marked read');
  } catch (err) { showToast(err.message, true); }
}

function copyReport() {
  navigator.clipboard.writeText(document.getElementById('dailyReportBox').textContent);
  showToast('Daily report copied');
}

async function boot() {
  checkBackendHealth();
  loadOAuthProviders();

  const hash = window.location.hash || '';
  if (hash.startsWith('#oauth_token=') || hash.startsWith('#oauth_error=')) {
    const params = new URLSearchParams(hash.slice(1));
    window.history.replaceState(null, '', window.location.pathname + window.location.search);

    const oauthErr = params.get('oauth_error');
    if (oauthErr) {
      setAuthError(`Sign-in cancelled or failed: ${oauthErr}`);
      return;
    }

    const oauthToken = params.get('oauth_token');
    if (oauthToken) {
      try {
        authSession = { token: oauthToken, user: null };
        const me = await apiCall('/api/auth/me', 'GET', null, true);
        authSession = { token: oauthToken, user: me.user };
        saveSession();
        currentPage = isAdmin() ? 'dashboard' : 'employee_visa';
        document.getElementById('authView').classList.add('hidden');
        document.getElementById('appShell').classList.remove('hidden');
        await loadWorkspace(true);
        showToast(`Signed in as ${me.user.email}`);
        return;
      } catch (err) {
        authSession = null;
        setAuthError(err.message || 'OAuth session verification failed');
        return;
      }
    }
  }

  try {
    const saved = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || 'null');
    if (saved && saved.token && saved.user) {
      authSession = saved;
      currentPage = isAdmin() ? 'dashboard' : 'employee_visa';
      document.getElementById('authView').classList.add('hidden');
      document.getElementById('appShell').classList.remove('hidden');
      await loadWorkspace(true);
    }
  } catch (_e) {}
}

boot();