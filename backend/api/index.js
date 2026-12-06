const fs = require('fs');
const path = require('path');
const db = require('./db');
const { hashPassword, verifyPassword, signToken, getBearerUser } = require('./auth');
const oauth = require('./oauth');

const FX_TO_USD = {
  USD: 1,
  GBP: 1.27,
  EUR: 1.08,
  SGD: 0.74,
  INR: 0.012,
  JPY: 0.0067,
};

const COUNTRY_RULES = {
  'United Kingdom': { schengen: false, visaFreeBusinessDays: 30, peRiskDays: 90 },
  Germany: { schengen: true, visaFreeBusinessDays: 90, peRiskDays: 60 },
  'United States': { schengen: false, visaFreeBusinessDays: 14, peRiskDays: 45 },
  Singapore: { schengen: false, visaFreeBusinessDays: 30, peRiskDays: 60 },
  France: { schengen: true, visaFreeBusinessDays: 90, peRiskDays: 60 },
  UAE: { schengen: false, visaFreeBusinessDays: 30, peRiskDays: 60 },
};

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function enc(val) {
  return encodeURIComponent(String(val));
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function resolvePublicDir() {
  const candidates = [
    path.join(process.cwd(), 'public'),
    path.join(__dirname, '..', 'public'),
    path.join(process.cwd(), 'backend', 'public'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) return dir;
  }
  return null;
}

function serveStatic(res, pathname) {
  const publicDir = resolvePublicDir();
  if (!publicDir) {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain');
    res.end('public/index.html not found');
    return;
  }

  const safeRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolved = path.resolve(publicDir, safeRel);
  const target = resolved.startsWith(publicDir) && fs.existsSync(resolved) && fs.statSync(resolved).isFile()
    ? resolved
    : path.join(publicDir, 'index.html');

  const ext = path.extname(target).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
  res.setHeader('Cache-Control', ext === '.html' ? 'no-cache' : 'public, max-age=300');
  res.end(fs.readFileSync(target));
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === 'object') return resolve(req.body);
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1048576) {
        const err = new Error('Payload too large');
        err.statusCode = 413;
        reject(err);
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      if (contentType.includes('application/x-www-form-urlencoded')) {
        return resolve(Object.fromEntries(new URLSearchParams(raw)));
      }
      try {
        resolve(JSON.parse(raw));
      } catch (_e) {
        const err = new Error('Invalid request body');
        err.statusCode = 400;
        reject(err);
      }
    });
  });
}

function fail(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  throw err;
}

function requireAuth(req) {
  const user = getBearerUser(req);
  if (!user || !user.sub || !user.orgId) fail(401, 'Authentication required');
  return user;
}

function requireAdmin(req) {
  const user = requireAuth(req);
  if (user.role !== 'ADMIN') fail(403, 'Admin privileges required');
  return user;
}

async function audit(user, action, entityType, entityId = null, metadata = {}) {
  try {
    await db.insert('audit_logs', {
      org_id: user.orgId,
      actor_id: user.sub,
      actor_email: user.email,
      action,
      entity_type: entityType,
      entity_id: entityId ? String(entityId) : null,
      metadata,
    });
  } catch (_e) {}
}

function mapPermit(p) {
  return {
    id: p.id,
    expatriateId: p.expatriate_id,
    permitType: p.permit_type,
    permitNumber: p.permit_number,
    issuingCountry: p.issuing_country,
    expiryDate: p.expiry_date,
    status: p.status,
    cosAssigned: p.cos_assigned,
    medicalCompleted: p.medical_completed,
    biometricsDone: p.biometrics_done,
    submittedToGovt: p.submitted_to_govt,
    counselNotes: p.counsel_notes,
  };
}

function mapTravel(t) {
  return {
    id: t.id,
    expatriateId: t.expatriate_id,
    country: t.country,
    entryDate: t.entry_date,
    exitDate: t.exit_date,
    durationDays: t.duration_days,
    taxYear: t.tax_year,
    purpose: t.purpose,
  };
}

function mapClaim(c) {
  return {
    id: c.id,
    expatriateId: c.expatriate_id,
    title: c.title,
    category: c.category,
    vendor: c.vendor,
    currency: c.currency,
    amount: Number(c.amount),
    amountInUSD: Number(c.amount_usd),
    status: c.status,
    receiptPath: c.receipt_path,
  };
}

function mapExpat(e, permits, travels, claims) {
  return {
    id: e.id,
    employeeId: e.employee_id,
    fullName: e.full_name,
    email: e.email,
    originCountry: e.origin_country,
    hostCountry: e.host_country,
    city: e.city,
    department: e.department,
    jobTitle: e.job_title,
    status: e.status,
    schengenUsedDays: e.schengen_used_days,
    budgetHousing: Number(e.budget_housing),
    budgetFlights: Number(e.budget_flights),
    budgetShipping: Number(e.budget_shipping),
    budgetSettling: Number(e.budget_settling),
    workPermits: permits.filter((p) => p.expatriate_id === e.id).map(mapPermit),
    travelRecords: travels.filter((t) => t.expatriate_id === e.id).map(mapTravel),
    expenseClaims: claims.filter((c) => c.expatriate_id === e.id).map(mapClaim),
  };
}

async function seedNewOrganization(orgId) {
  await Promise.all([
    db.insert('departments', [
      { org_id: orgId, dept: 'Technology', lead: 'Engineering Lead', sla: '99.96% Uptime', note: 'Core API and infrastructure healthy.', status: 'SYNCED' },
      { org_id: orgId, dept: 'Sales', lead: 'Enterprise Sales', sla: '4h Deal Desk', note: 'Active client relocation intake.', status: 'SYNCED' },
      { org_id: orgId, dept: 'Marketing', lead: 'Growth Lead', sla: 'Deck Synced', note: 'Partner collateral aligned.', status: 'SYNCED' },
      { org_id: orgId, dept: 'HR & Mobility', lead: 'Mobility Lead', sla: 'Visa Desk', note: 'Active permit monitoring.', status: 'SYNCED' },
      { org_id: orgId, dept: 'Customer Support', lead: 'CX Lead', sla: '15m First Reply', note: 'Support queue active.', status: 'SYNCED' },
    ]),
    db.insert('daily_activities', [
      { org_id: orgId, title: 'Update team status', scheduled_time: '09:30 AM', owner: 'Ops Lead', done: true },
      { org_id: orgId, title: 'Review escalations', scheduled_time: '10:00 AM', owner: 'Support Ops', done: true },
      { org_id: orgId, title: 'Prepare daily reports', scheduled_time: '11:00 AM', owner: 'Ops Lead', done: false },
    ]),
    db.insert('sops', [
      { org_id: orgId, code: 'SOP-OPS-01', title: 'Daily Platform Health & Queue Execution Standard', version: 'v3.2', compliance: '100%' },
      { org_id: orgId, code: 'SOP-MOB-04', title: '183-Day OECD Tax Residency Alert & Mitigation Protocol', version: 'v2.1', compliance: '100%' },
    ]),
    db.insert('notifications', [
      { org_id: orgId, type: 'INFO', title: 'NexaMove Workspace Live', body: 'Your isolated PostgreSQL tenant is ready. Onboard expatriates or load sample enterprise data from Settings.', read: false },
    ]),
  ]);
}

async function seedEnterpriseDemo(user) {
  const orgId = user.orgId;
  const existingExpats = await db.select('expatriates', `org_id=eq.${enc(orgId)}&select=id&limit=1`);
  if (existingExpats.length > 0) {
    fail(409, 'Demo data can only be loaded into a workspace with no expatriates yet');
  }

  const createdExpats = await db.insert('expatriates', [
    {
      org_id: orgId,
      employee_id: 'EXP-1042',
      full_name: 'Elena Rostova',
      email: 'elena.rostova@nexamove.io',
      origin_country: 'Estonia',
      host_country: 'United Kingdom',
      city: 'London',
      department: 'Platform Engineering',
      job_title: 'Principal Cloud Architect',
      status: 'CRITICAL',
      schengen_used_days: 64,
      budget_housing: 18000,
      budget_flights: 4500,
      budget_shipping: 9000,
      budget_settling: 3500,
    },
    {
      org_id: orgId,
      employee_id: 'EXP-2091',
      full_name: 'Kenji Sato',
      email: 'kenji.sato@nexamove.io',
      origin_country: 'Japan',
      host_country: 'United States',
      city: 'San Francisco',
      department: 'Product Design',
      job_title: 'Lead UX Researcher',
      status: 'ACTIVE',
      schengen_used_days: 18,
      budget_housing: 25000,
      budget_flights: 6000,
      budget_shipping: 12000,
      budget_settling: 5000,
    },
    {
      org_id: orgId,
      employee_id: 'EXP-3108',
      full_name: 'Priya Sharma',
      email: 'priya.sharma@nexamove.io',
      origin_country: 'India',
      host_country: 'Germany',
      city: 'Munich',
      department: 'Data Engineering',
      job_title: 'Senior ML Specialist',
      status: 'ACTIVE',
      schengen_used_days: 72,
      budget_housing: 16000,
      budget_flights: 3500,
      budget_shipping: 8000,
      budget_settling: 3000,
    },
  ]);

  const [elena, kenji, priya] = createdExpats;

  await Promise.all([
    db.insert('work_permits', [
      {
        org_id: orgId,
        expatriate_id: elena.id,
        permit_type: 'Skilled Worker Visa (Tier 2)',
        permit_number: 'GBR-9928104',
        issuing_country: 'United Kingdom',
        expiry_date: new Date(Date.now() + 24 * 86400000).toISOString(),
        status: 'CRITICAL',
        cos_assigned: true,
        medical_completed: true,
        biometrics_done: false,
        submitted_to_govt: false,
        counsel_notes: 'Sponsorship assigned. Book biometrics at Croydon VAC.',
      },
      {
        org_id: orgId,
        expatriate_id: kenji.id,
        permit_type: 'L-1A Intra-Company Transferee',
        permit_number: 'USA-7719280',
        issuing_country: 'United States',
        expiry_date: new Date(Date.now() + 210 * 86400000).toISOString(),
        status: 'VALID',
        cos_assigned: true,
        medical_completed: true,
        biometrics_done: true,
        submitted_to_govt: true,
        counsel_notes: 'I-797 approval active through 2027.',
      },
      {
        org_id: orgId,
        expatriate_id: priya.id,
        permit_type: 'EU Blue Card',
        permit_number: 'DEU-4401928',
        issuing_country: 'Germany',
        expiry_date: new Date(Date.now() + 55 * 86400000).toISOString(),
        status: 'EXPIRING_SOON',
        cos_assigned: true,
        medical_completed: true,
        biometrics_done: false,
        submitted_to_govt: false,
        counsel_notes: 'Munich Immigration Office renewal filed; biometrics pending.',
      },
    ]),
    db.insert('travel_logs', [
      { org_id: orgId, expatriate_id: elena.id, country: 'United Kingdom', entry_date: '2026-01-10', exit_date: '2026-06-30', duration_days: 171, tax_year: 2026, purpose: 'Primary Relocation Assignment' },
      { org_id: orgId, expatriate_id: kenji.id, country: 'United States', entry_date: '2026-01-05', exit_date: '2026-07-18', duration_days: 194, tax_year: 2026, purpose: 'Substantial Presence Assignment' },
      { org_id: orgId, expatriate_id: priya.id, country: 'Germany', entry_date: '2026-02-01', exit_date: '2026-06-15', duration_days: 134, tax_year: 2026, purpose: 'R&D Center Assignment' },
    ]),
    db.insert('expense_claims', [
      { org_id: orgId, expatriate_id: elena.id, title: 'Serviced Apartment (Canary Wharf)', category: 'TEMPORARY_HOUSING', vendor: 'Cheval Residences', currency: 'GBP', amount: 8500, amount_usd: 10795, status: 'APPROVED' },
      { org_id: orgId, expatriate_id: elena.id, title: 'Relocation Freight Container', category: 'CONTAINER_SHIPPING', vendor: 'Santa Fe Relocation', currency: 'EUR', amount: 5200, amount_usd: 5616, status: 'REIMBURSED' },
      { org_id: orgId, expatriate_id: kenji.id, title: 'Executive Housing - Bay Area', category: 'TEMPORARY_HOUSING', vendor: 'Oakwood Corporate Housing', currency: 'USD', amount: 14200, amount_usd: 14200, status: 'APPROVED' },
      { org_id: orgId, expatriate_id: priya.id, title: 'Airfare Mumbai to Munich', category: 'FLIGHT_TRAVEL', vendor: 'Lufthansa', currency: 'EUR', amount: 1100, amount_usd: 1188, status: 'PENDING' },
    ]),
    db.insert('partners', [
      { org_id: orgId, name: 'Microsoft', type: 'Client', category: 'Enterprise Mobility', sla: '99.8%', status: 'VERIFIED' },
      { org_id: orgId, name: 'Google', type: 'Client', category: 'Global Relocations', sla: '99.7%', status: 'VERIFIED' },
      { org_id: orgId, name: 'Amazon', type: 'Client', category: 'Executive Transfers', sla: '99.5%', status: 'VERIFIED' },
      { org_id: orgId, name: 'Tata Consultancy', type: 'Client', category: 'IT Global Staffing', sla: '99.4%', status: 'VERIFIED' },
      { org_id: orgId, name: 'Cheval Executive Residences', type: 'Vendor', category: 'Corporate Housing', sla: '98.7%', status: 'VERIFIED' },
      { org_id: orgId, name: 'Fragomen Immigration Counsel', type: 'Vendor', category: 'Legal Counsel', sla: '99.5%', status: 'VERIFIED' },
      { org_id: orgId, name: 'Santa Fe Relocation', type: 'Vendor', category: 'Household Freight', sla: '98.2%', status: 'IN_PROGRESS' },
    ]),
    db.insert('ops_tasks', [
      { org_id: orgId, title: 'Complete relocation report', subtitle: 'High', assignee: 'Ops Lead', due: 'Today', priority: 'HIGH', done: false },
      { org_id: orgId, title: 'Verify Croydon VAC biometrics slot (EXP-1042)', subtitle: 'Medium', assignee: 'Mobility Desk', due: 'Today', priority: 'MEDIUM', done: false },
      { org_id: orgId, title: 'Reconcile Q4 vendor housing invoices', subtitle: 'Low', assignee: 'Finance Ops', due: 'Tomorrow', priority: 'LOW', done: true },
    ]),
    db.insert('incidents', [
      { org_id: orgId, code: 'INC-401', title: 'UK Biometrics Appointment Slot Delay (EXP-1042)', severity: 'P1', status: 'ESCALATED', owner: 'Immigration Ops' },
      { org_id: orgId, code: 'INC-402', title: 'EUR to USD freight settlement lag', severity: 'P2', status: 'IN_RESOLUTION', owner: 'Finance Ops' },
    ]),
    db.insert('cx_tickets', [
      { org_id: orgId, code: 'CX-881', client_name: 'Kenji Sato', topic: 'After-Sales Housing Stipend Top-Up', sentiment: '5/5', status: 'RESOLVED' },
      { org_id: orgId, code: 'CX-882', client_name: 'Priya Sharma', topic: 'Munich Biometrics scheduling assistance', sentiment: '4/5', status: 'ACTIVE_SLA' },
    ]),
    db.insert('vault_documents', [
      { org_id: orgId, expatriate_id: elena.id, name: 'Biometric Passport Copy', meta: 'Awaiting upload', status: 'UPLOAD_NEEDED' },
      { org_id: orgId, expatriate_id: elena.id, name: 'Certificate of Sponsorship (CoS)', meta: 'Issued by Global HR', status: 'VERIFIED' },
      { org_id: orgId, expatriate_id: elena.id, name: 'Host Country Tax ID / NIN', meta: 'Pending local registration', status: 'UPLOAD_NEEDED' },
      { org_id: orgId, expatriate_id: kenji.id, name: 'I-797 Approval Notice', meta: 'Verified by Counsel', status: 'VERIFIED' },
      { org_id: orgId, expatriate_id: priya.id, name: 'EU Blue Card Application Packet', meta: 'Awaiting upload', status: 'UPLOAD_NEEDED' },
    ]),
    db.insert('settling_checklist', [
      { org_id: orgId, expatriate_id: elena.id, task: 'Register local residential address in London', done: true },
      { org_id: orgId, expatriate_id: elena.id, task: 'Open UK salary bank account', done: true },
      { org_id: orgId, expatriate_id: elena.id, task: 'Complete Biometrics Residence Permit pickup', done: false },
      { org_id: orgId, expatriate_id: kenji.id, task: 'Enroll in US SSN and payroll tax withholding', done: true },
      { org_id: orgId, expatriate_id: priya.id, task: 'Complete Munich Anmeldung address registration', done: false },
    ]),
    db.insert('notifications', [
      { org_id: orgId, type: 'CRITICAL', title: 'Visa Expiry Under 30 Days', body: 'Elena Rostova (EXP-1042) UK Skilled Worker Visa expires in 24 days.', read: false },
      { org_id: orgId, type: 'WARNING', title: '183-Day OECD Threshold Triggered', body: 'Kenji Sato reached 194 days in the United States. Shadow payroll active.', read: false },
    ]),
  ]);

  await audit(user, 'DEMO_DATA_SEEDED', 'organization', orgId, { expatriates: 3, partners: 7 });
}

async function buildOrgState(user) {
  const orgFilter = `org_id=eq.${enc(user.orgId)}`;
  const expatFilter = user.role === 'USER' && user.expatriateId
    ? `${orgFilter}&id=eq.${enc(user.expatriateId)}`
    : orgFilter;
  const subExpatFilter = user.role === 'USER' && user.expatriateId
    ? `${orgFilter}&expatriate_id=eq.${enc(user.expatriateId)}`
    : orgFilter;

  const [
    orgs,
    teamUsers,
    expats,
    permits,
    travels,
    claims,
    activities,
    departments,
    partners,
    tasks,
    issues,
    sops,
    cxTickets,
    vaultDocs,
    checklist,
    costProjections,
    notifications,
    auditLogs,
  ] = await Promise.all([
    db.select('organizations', `id=eq.${enc(user.orgId)}&limit=1`),
    user.role === 'ADMIN'
      ? db.select('users', `${orgFilter}&select=id,org_id,expatriate_id,email,full_name,role,created_at&order=created_at.desc`)
      : Promise.resolve([]),
    db.select('expatriates', `${expatFilter}&order=created_at.desc`),
    db.select('work_permits', `${subExpatFilter}&order=created_at.desc`),
    db.select('travel_logs', `${subExpatFilter}&order=entry_date.desc`),
    db.select('expense_claims', `${subExpatFilter}&order=created_at.desc`),
    user.role === 'ADMIN' ? db.select('daily_activities', `${orgFilter}&order=created_at.asc`) : Promise.resolve([]),
    user.role === 'ADMIN' ? db.select('departments', `${orgFilter}&order=created_at.asc`) : Promise.resolve([]),
    user.role === 'ADMIN' ? db.select('partners', `${orgFilter}&order=created_at.desc`) : Promise.resolve([]),
    user.role === 'ADMIN' ? db.select('ops_tasks', `${orgFilter}&order=created_at.desc`) : Promise.resolve([]),
    db.select('incidents', `${orgFilter}&order=created_at.desc`),
    db.select('sops', `${orgFilter}&order=created_at.desc`),
    db.select('cx_tickets', `${orgFilter}&order=created_at.desc`),
    db.select('vault_documents', `${subExpatFilter}&order=created_at.desc`),
    db.select('settling_checklist', `${subExpatFilter}&order=created_at.asc`),
    user.role === 'ADMIN' ? db.select('cost_projections', `${orgFilter}&order=created_at.desc`) : Promise.resolve([]),
    db.select('notifications', `${orgFilter}&order=created_at.desc&limit=30`),
    user.role === 'ADMIN' ? db.select('audit_logs', `${orgFilter}&order=created_at.desc&limit=50`) : Promise.resolve([]),
  ]);

  return {
    organization: orgs[0] || null,
    users: teamUsers.map((u) => ({
      id: u.id,
      email: u.email,
      fullName: u.full_name,
      role: u.role,
      expatriateId: u.expatriate_id,
      createdAt: u.created_at,
    })),
    expatriates: expats.map((e) => mapExpat(e, permits, travels, claims)),
    ops: {
      dailyActivities: activities.map((a) => ({
        id: a.id,
        title: a.title,
        time: a.scheduled_time,
        owner: a.owner,
        done: a.done,
      })),
      departments: departments.map((d) => ({
        id: d.id,
        dept: d.dept,
        lead: d.lead,
        sla: d.sla,
        note: d.note,
        status: d.status,
      })),
      partners: partners.map((p) => ({
        id: p.id,
        name: p.name,
        type: p.type,
        category: p.category,
        sla: p.sla,
        status: p.status,
      })),
      tasks: tasks.map((t) => ({
        id: t.id,
        title: t.title,
        subtitle: t.subtitle,
        assignee: t.assignee,
        due: t.due,
        priority: t.priority,
        done: t.done,
      })),
      issues: issues.map((i) => ({
        id: i.id,
        code: i.code,
        title: i.title,
        severity: i.severity,
        status: i.status,
        owner: i.owner,
      })),
      sops: sops.map((s) => ({
        id: s.id,
        code: s.code,
        title: s.title,
        version: s.version,
        compliance: s.compliance,
      })),
      cxTickets: cxTickets.map((c) => ({
        id: c.id,
        code: c.code,
        client: c.client_name,
        topic: c.topic,
        sentiment: c.sentiment,
        status: c.status,
      })),
    },
    vault: {
      documents: vaultDocs.map((d) => ({
        id: d.id,
        expatriateId: d.expatriate_id,
        name: d.name,
        meta: d.meta,
        storagePath: d.storage_path,
        status: d.status,
      })),
      checklist: checklist.map((c) => ({
        id: c.id,
        expatriateId: c.expatriate_id,
        task: c.task,
        done: c.done,
      })),
    },
    costProjections: costProjections.map((cp) => ({
      id: cp.id,
      city: cp.city,
      tier: cp.tier,
      family: cp.family,
      baseSalary: Number(cp.base_salary),
      taxEqualized: cp.tax_equalized,
      directSubtotal: Number(cp.direct_subtotal),
      taxGrossUp: Number(cp.tax_gross_up),
      grandTotal: Number(cp.grand_total),
      createdAt: cp.created_at,
    })),
    notifications: notifications.map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      read: n.read,
      createdAt: n.created_at,
    })),
    auditLogs,
  };
}

function sendRedirect(res, location) {
  res.statusCode = 302;
  res.setHeader('Location', location);
  res.end();
}

async function resolveOAuthSession(identity) {
  const { provider, subject, email, emailVerified, fullName } = identity;
  let rows = await db.select(
    'users',
    `oauth_provider=eq.${enc(provider)}&oauth_subject=eq.${enc(subject)}&limit=1`
  );
  let userRow = rows[0] || null;

  if (!userRow && email && emailVerified) {
    const byEmail = await db.select('users', `email=eq.${enc(email)}&limit=1`);
    if (byEmail[0]) {
      const [linked] = await db.update('users', `id=eq.${enc(byEmail[0].id)}`, {
        oauth_provider: provider,
        oauth_subject: subject,
      });
      userRow = linked || byEmail[0];
    }
  }

  let isNewOrg = false;
  if (!userRow) {
    if (!email) fail(400, 'Provider did not return an email address. Revoke app consent and allow email sharing.');
    const companyName = `${fullName}'s Organization`;
    const slugBase = fullName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'org';
    const [org] = await db.insert('organizations', {
      name: companyName,
      slug: `${slugBase}-${Math.floor(1000 + Math.random() * 9000)}`,
    });
    const [created] = await db.insert('users', {
      org_id: org.id,
      email,
      full_name: fullName,
      password_hash: null,
      role: 'ADMIN',
      oauth_provider: provider,
      oauth_subject: subject,
    });
    await seedNewOrganization(org.id);
    userRow = created;
    isNewOrg = true;
  }

  const tokenPayload = {
    sub: userRow.id,
    orgId: userRow.org_id,
    email: userRow.email,
    fullName: userRow.full_name,
    role: userRow.role,
    expatriateId: userRow.expatriate_id || null,
  };
  await audit(
    tokenPayload,
    isNewOrg ? `AUTH_${provider.toUpperCase()}_REGISTER` : `AUTH_${provider.toUpperCase()}_LOGIN`,
    'user',
    userRow.id
  );
  return { token: signToken(tokenPayload), user: tokenPayload };
}

async function handleApi(req, res, pathname) {
  const method = req.method;

  if (pathname === '/api/health' && method === 'GET') {
    const t0 = Date.now();
    await db.select('organizations', 'select=id&limit=1');
    return sendJson(res, 200, {
      status: 'ok',
      database: 'supabase_postgres',
      auth: 'jwt_scrypt',
      latencyMs: Date.now() - t0,
      timestamp: new Date().toISOString(),
    });
  }

  if (pathname === '/api/auth/register' && method === 'POST') {
    const body = await parseBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const fullName = String(body.fullName || email.split('@')[0] || 'Admin').trim();
    const companyName = String(body.companyName || `${fullName}'s Organization`).trim();

    if (!email || !email.includes('@')) fail(400, 'Valid email address is required');
    if (password.length < 8) fail(400, 'Password must be at least 8 characters');

    const existing = await db.select('users', `email=eq.${enc(email)}&select=id`);
    if (existing.length > 0) fail(409, 'An account with this email already exists');

    const slugBase = companyName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'org';
    const [org] = await db.insert('organizations', {
      name: companyName,
      slug: `${slugBase}-${Math.floor(1000 + Math.random() * 9000)}`,
    });

    const [createdUser] = await db.insert('users', {
      org_id: org.id,
      email,
      full_name: fullName,
      password_hash: hashPassword(password),
      role: 'ADMIN',
    });

    await seedNewOrganization(org.id);

    const tokenPayload = {
      sub: createdUser.id,
      orgId: org.id,
      email: createdUser.email,
      fullName: createdUser.full_name,
      role: createdUser.role,
      expatriateId: null,
    };
    await audit(tokenPayload, 'AUTH_REGISTER', 'organization', org.id, { companyName });
    return sendJson(res, 201, { token: signToken(tokenPayload), user: tokenPayload, organization: org });
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await parseBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) fail(400, 'Email and password are required');

    const users = await db.select('users', `email=eq.${enc(email)}&limit=1`);
    const found = users[0];
    if (!found || !verifyPassword(password, found.password_hash)) {
      fail(401, 'Invalid email or password');
    }

    const tokenPayload = {
      sub: found.id,
      orgId: found.org_id,
      email: found.email,
      fullName: found.full_name,
      role: found.role,
      expatriateId: found.expatriate_id || null,
    };
    await audit(tokenPayload, 'AUTH_LOGIN', 'user', found.id);
    return sendJson(res, 200, { token: signToken(tokenPayload), user: tokenPayload });
  }

  if (pathname === '/api/auth/change-password' && method === 'POST') {
    const user = requireAuth(req);
    const body = await parseBody(req);
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');
    if (newPassword.length < 8) fail(400, 'New password must be at least 8 characters');

    const rows = await db.select('users', `id=eq.${enc(user.sub)}&org_id=eq.${enc(user.orgId)}&limit=1`);
    if (!rows[0] || !verifyPassword(currentPassword, rows[0].password_hash)) {
      fail(401, 'Current password is incorrect');
    }
    await db.update('users', `id=eq.${enc(user.sub)}&org_id=eq.${enc(user.orgId)}`, {
      password_hash: hashPassword(newPassword),
    });
    await audit(user, 'PASSWORD_CHANGED', 'user', user.sub);
    return sendJson(res, 200, { updated: true });
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    const user = requireAuth(req);
    const orgs = await db.select('organizations', `id=eq.${enc(user.orgId)}&limit=1`);
    return sendJson(res, 200, { user, organization: orgs[0] || null });
  }
  if (pathname === '/api/auth/providers' && method === 'GET') {
    return sendJson(res, 200, oauth.getProviderConfig());
  }

  if (pathname === '/api/auth/google' && method === 'GET') {
    return sendRedirect(res, oauth.buildGoogleAuthUrl(req));
  }

  if (pathname === '/api/auth/google/callback' && method === 'GET') {
    const baseUrl = oauth.getBaseUrl(req);
    const parsed = new URL(req.url, 'http://localhost');
    const oauthErr = parsed.searchParams.get('error');
    if (oauthErr) {
      return sendRedirect(res, `${baseUrl}/#oauth_error=${enc(oauthErr)}`);
    }
    try {
      oauth.verifyOAuthState(parsed.searchParams.get('state'), 'google');
      const code = parsed.searchParams.get('code');
      if (!code) fail(400, 'Missing Google authorization code');
      const identity = await oauth.exchangeGoogleCode(req, code);
      const result = await resolveOAuthSession(identity);
      return sendRedirect(res, `${baseUrl}/#oauth_token=${enc(result.token)}`);
    } catch (err) {
      return sendRedirect(res, `${baseUrl}/#oauth_error=${enc(err.message || 'Google login failed')}`);
    }
  }

  if (pathname === '/api/auth/apple' && method === 'GET') {
    return sendRedirect(res, oauth.buildAppleAuthUrl(req));
  }

  if (pathname === '/api/auth/apple/callback' && (method === 'POST' || method === 'GET')) {
    const baseUrl = oauth.getBaseUrl(req);
    const parsed = new URL(req.url, 'http://localhost');
    const body = method === 'POST' ? await parseBody(req) : Object.fromEntries(parsed.searchParams);
    if (body.error) {
      return sendRedirect(res, `${baseUrl}/#oauth_error=${enc(body.error)}`);
    }
    try {
      oauth.verifyOAuthState(body.state, 'apple');
      if (!body.code) fail(400, 'Missing Apple authorization code');
      const identity = await oauth.exchangeAppleCode(req, body.code, body.user);
      const result = await resolveOAuthSession(identity);
      return sendRedirect(res, `${baseUrl}/#oauth_token=${enc(result.token)}`);
    } catch (err) {
      return sendRedirect(res, `${baseUrl}/#oauth_error=${enc(err.message || 'Apple login failed')}`);
    }
  }

  if (pathname === '/api/auth/oauth/native' && method === 'POST') {
    const body = await parseBody(req);
    const provider = String(body.provider || '').toLowerCase();
    const idToken = String(body.idToken || '');
    if (!idToken) fail(400, 'idToken is required');
    const identity =
      provider === 'google'
        ? await oauth.verifyGoogleIdToken(idToken)
        : provider === 'apple'
        ? await oauth.verifyAppleIdToken(idToken, body.fullName || null)
        : fail(400, 'Unsupported OAuth provider');
    const result = await resolveOAuthSession(identity);
    return sendJson(res, 200, result);
  }
  if (pathname === '/api/state' && method === 'GET') {
    const user = requireAuth(req);
    const data = await buildOrgState(user);
    return sendJson(res, 200, data);
  }

  if (pathname === '/api/organization' && method === 'PATCH') {
    const user = requireAdmin(req);
    const body = await parseBody(req);
    const name = String(body.name || '').trim();
    if (!name) fail(400, 'Organization name is required');
    const [updated] = await db.update('organizations', `id=eq.${enc(user.orgId)}`, { name });
    await audit(user, 'ORG_UPDATED', 'organization', user.orgId, { name });
    return sendJson(res, 200, updated);
  }

  if (pathname === '/api/org/seed-demo' && method === 'POST') {
    const user = requireAdmin(req);
    await seedEnterpriseDemo(user);
    const data = await buildOrgState(user);
    return sendJson(res, 201, data);
  }

  if (pathname === '/api/users' && method === 'GET') {
    const user = requireAdmin(req);
    const rows = await db.select(
      'users',
      `org_id=eq.${enc(user.orgId)}&select=id,org_id,expatriate_id,email,full_name,role,created_at&order=created_at.desc`
    );
    return sendJson(res, 200, rows.map((u) => ({
      id: u.id,
      email: u.email,
      fullName: u.full_name,
      role: u.role,
      expatriateId: u.expatriate_id,
      createdAt: u.created_at,
    })));
  }

  if (pathname === '/api/users' && method === 'POST') {
    const user = requireAdmin(req);
    const body = await parseBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const fullName = String(body.fullName || '').trim();
    const password = String(body.password || '');
    const role = body.role === 'USER' ? 'USER' : 'ADMIN';

    if (!email || !email.includes('@') || !fullName) fail(400, 'Valid email and full name are required');
    if (password.length < 8) fail(400, 'Password must be at least 8 characters');

    const exists = await db.select('users', `email=eq.${enc(email)}&select=id`);
    if (exists.length > 0) fail(409, 'User with this email already exists');

    const [created] = await db.insert('users', {
      org_id: user.orgId,
      expatriate_id: body.expatriateId || null,
      email,
      full_name: fullName,
      password_hash: hashPassword(password),
      role,
    });
    await audit(user, 'USER_INVITED', 'user', created.id, { email, role });
    return sendJson(res, 201, {
      id: created.id,
      email: created.email,
      fullName: created.full_name,
      role: created.role,
      expatriateId: created.expatriate_id,
      createdAt: created.created_at,
    });
  }

  const userDeleteMatch = pathname.match(/^\/api\/users\/([^/]+)$/);
  if (userDeleteMatch && method === 'DELETE') {
    const user = requireAdmin(req);
    const targetId = userDeleteMatch[1];
    if (targetId === user.sub) fail(400, 'Cannot remove your own active account');
    await db.remove('users', `id=eq.${enc(targetId)}&org_id=eq.${enc(user.orgId)}`);
    await audit(user, 'USER_REMOVED', 'user', targetId);
    return sendJson(res, 200, { deleted: targetId });
  }

  if (pathname === '/api/expatriates' && method === 'POST') {
    const user = requireAdmin(req);
    const body = await parseBody(req);
    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    if (!fullName || !email) fail(400, 'fullName and email are required');

    const [expat] = await db.insert('expatriates', {
      org_id: user.orgId,
      employee_id: body.employeeId || `EXP-${Math.floor(1000 + Math.random() * 9000)}`,
      full_name: fullName,
      email,
      origin_country: body.originCountry || 'India',
      host_country: body.hostCountry || 'United Kingdom',
      city: body.city || 'London',
      department: body.department || 'Engineering',
      job_title: body.jobTitle || 'Senior Specialist',
      budget_housing: Number(body.budgetHousing) || 18000,
      budget_flights: Number(body.budgetFlights) || 4500,
      budget_shipping: Number(body.budgetShipping) || 9000,
      budget_settling: Number(body.budgetSettling) || 3500,
    });

    const [permit] = await db.insert('work_permits', {
      org_id: user.orgId,
      expatriate_id: expat.id,
      permit_type: body.permitType || 'Skilled Worker Visa',
      permit_number: `PRM-${Math.floor(100000 + Math.random() * 900000)}`,
      issuing_country: expat.host_country,
      expiry_date: body.expiryDate || new Date(Date.now() + 90 * 86400000).toISOString(),
      status: 'EXPIRING_SOON',
      cos_assigned: true,
      counsel_notes: 'Initial relocation onboarding record.',
    });

    await Promise.all([
      db.insert('vault_documents', [
        { org_id: user.orgId, expatriate_id: expat.id, name: 'Biometric Passport Copy', meta: 'Awaiting upload', status: 'UPLOAD_NEEDED' },
        { org_id: user.orgId, expatriate_id: expat.id, name: 'Certificate of Sponsorship (CoS)', meta: 'Awaiting upload', status: 'UPLOAD_NEEDED' },
        { org_id: user.orgId, expatriate_id: expat.id, name: 'Host Country Tax ID', meta: 'Awaiting upload', status: 'UPLOAD_NEEDED' },
      ]),
      db.insert('settling_checklist', [
        { org_id: user.orgId, expatriate_id: expat.id, task: `Register local residential address in ${expat.city}`, done: false },
        { org_id: user.orgId, expatriate_id: expat.id, task: `Open ${expat.host_country} salary bank account`, done: false },
        { org_id: user.orgId, expatriate_id: expat.id, task: 'Complete biometrics residence permit pickup', done: false },
      ]),
    ]);

    if (body.portalPassword && String(body.portalPassword).length >= 8) {
      const exists = await db.select('users', `email=eq.${enc(email)}&select=id`);
      if (exists.length === 0) {
        await db.insert('users', {
          org_id: user.orgId,
          expatriate_id: expat.id,
          email,
          full_name: fullName,
          password_hash: hashPassword(body.portalPassword),
          role: 'USER',
        });
      }
    }

    await audit(user, 'EXPAT_CREATED', 'expatriate', expat.id, { fullName, hostCountry: expat.host_country });
    return sendJson(res, 201, mapExpat(expat, [permit], [], []));
  }

  const expatIdMatch = pathname.match(/^\/api\/expatriates\/([^/]+)$/);
  if (expatIdMatch && method === 'PATCH') {
    const user = requireAdmin(req);
    const expatId = expatIdMatch[1];
    const body = await parseBody(req);
    const patch = {};
    if (body.fullName !== undefined) patch.full_name = String(body.fullName).trim();
    if (body.email !== undefined) patch.email = String(body.email).trim().toLowerCase();
    if (body.originCountry !== undefined) patch.origin_country = String(body.originCountry).trim();
    if (body.hostCountry !== undefined) patch.host_country = String(body.hostCountry).trim();
    if (body.city !== undefined) patch.city = String(body.city).trim();
    if (body.department !== undefined) patch.department = String(body.department).trim();
    if (body.jobTitle !== undefined) patch.job_title = String(body.jobTitle).trim();
    if (body.status !== undefined) patch.status = String(body.status).trim();
    if (body.budgetHousing !== undefined) patch.budget_housing = Number(body.budgetHousing) || 0;
    if (body.budgetFlights !== undefined) patch.budget_flights = Number(body.budgetFlights) || 0;
    if (body.budgetShipping !== undefined) patch.budget_shipping = Number(body.budgetShipping) || 0;
    if (body.budgetSettling !== undefined) patch.budget_settling = Number(body.budgetSettling) || 0;

    const [updated] = await db.update('expatriates', `id=eq.${enc(expatId)}&org_id=eq.${enc(user.orgId)}`, patch);
    if (!updated) fail(404, 'Expatriate not found');
    await audit(user, 'EXPAT_UPDATED', 'expatriate', expatId, patch);
    return sendJson(res, 200, updated);
  }

  if (expatIdMatch && method === 'DELETE') {
    const user = requireAdmin(req);
    const expatId = expatIdMatch[1];
    await db.remove('expatriates', `id=eq.${enc(expatId)}&org_id=eq.${enc(user.orgId)}`);
    await audit(user, 'EXPAT_DELETED', 'expatriate', expatId);
    return sendJson(res, 200, { deleted: expatId });
  }

  const expatSchengenMatch = pathname.match(/^\/api\/expatriates\/([^/]+)\/schengen$/);
  if (expatSchengenMatch && method === 'PATCH') {
    const user = requireAuth(req);
    const expatId = expatSchengenMatch[1];
    if (user.role === 'USER' && user.expatriateId !== expatId) fail(403, 'Access denied');
    const body = await parseBody(req);
    const days = Math.max(0, Math.min(180, Number(body.schengenUsedDays) || 0));
    const [updated] = await db.update('expatriates', `id=eq.${enc(expatId)}&org_id=eq.${enc(user.orgId)}`, { schengen_used_days: days });
    if (!updated) fail(404, 'Expatriate not found');
    await audit(user, 'SCHENGEN_UPDATED', 'expatriate', expatId, { schengenUsedDays: days });
    return sendJson(res, 200, { id: updated.id, schengenUsedDays: updated.schengen_used_days });
  }

  const visaMatch = pathname.match(/^\/api\/visas\/([^/]+)\/renewal-workflow$/);
  if (visaMatch && method === 'PATCH') {
    const user = requireAuth(req);
    const permitId = visaMatch[1];
    const body = await parseBody(req);
    const patch = {};
    if (body.cosAssigned !== undefined) patch.cos_assigned = Boolean(body.cosAssigned);
    if (body.medicalCompleted !== undefined) patch.medical_completed = Boolean(body.medicalCompleted);
    if (body.biometricsDone !== undefined) patch.biometrics_done = Boolean(body.biometricsDone);
    if (body.submittedToGovt !== undefined) patch.submitted_to_govt = Boolean(body.submittedToGovt);
    if (body.counselNotes !== undefined) patch.counsel_notes = String(body.counselNotes);
    if (body.permitType !== undefined) patch.permit_type = String(body.permitType).trim();
    if (body.expiryDate !== undefined) patch.expiry_date = new Date(body.expiryDate).toISOString();
    if (body.status !== undefined) patch.status = String(body.status);

    const [updated] = await db.update('work_permits', `id=eq.${enc(permitId)}&org_id=eq.${enc(user.orgId)}`, patch);
    if (!updated) fail(404, 'Work permit not found');
    await audit(user, 'VISA_STAGE_UPDATED', 'work_permit', permitId, patch);
    return sendJson(res, 200, mapPermit(updated));
  }

  if (pathname === '/api/travel-logs' && method === 'POST') {
    const user = requireAuth(req);
    const body = await parseBody(req);
    const expatId = user.role === 'USER' && user.expatriateId ? user.expatriateId : body.expatriateId;
    if (!expatId || !body.entryDate || !body.exitDate) fail(400, 'expatriateId, entryDate, and exitDate are required');
    const durationDays = Math.max(1, Math.ceil((new Date(body.exitDate) - new Date(body.entryDate)) / 86400000));
    const [log] = await db.insert('travel_logs', {
      org_id: user.orgId,
      expatriate_id: expatId,
      country: body.country || 'United Kingdom',
      entry_date: body.entryDate,
      exit_date: body.exitDate,
      duration_days: durationDays,
      tax_year: new Date(body.entryDate).getFullYear(),
      purpose: body.purpose || 'Assignment Stay',
    });
    await audit(user, 'TRAVEL_LOGGED', 'travel_log', log.id, { country: log.country, durationDays });
    return sendJson(res, 201, mapTravel(log));
  }

  const travelDeleteMatch = pathname.match(/^\/api\/travel-logs\/([^/]+)$/);
  if (travelDeleteMatch && method === 'DELETE') {
    const user = requireAuth(req);
    await db.remove('travel_logs', `id=eq.${enc(travelDeleteMatch[1])}&org_id=eq.${enc(user.orgId)}`);
    await audit(user, 'TRAVEL_LOG_DELETED', 'travel_log', travelDeleteMatch[1]);
    return sendJson(res, 200, { deleted: travelDeleteMatch[1] });
  }

  if (pathname === '/api/expenses' && method === 'POST') {
    const user = requireAuth(req);
    const body = await parseBody(req);
    const expatId = user.role === 'USER' && user.expatriateId ? user.expatriateId : body.expatriateId;
    const amount = Number(body.amount);
    if (!expatId || !body.title || !Number.isFinite(amount) || amount <= 0) fail(400, 'Invalid expense claim payload');
    const currency = body.currency || 'USD';
    const amountUsd = Math.round(amount * (FX_TO_USD[currency] || 1));

    const [claim] = await db.insert('expense_claims', {
      org_id: user.orgId,
      expatriate_id: expatId,
      title: String(body.title).trim(),
      category: body.category || 'TEMPORARY_HOUSING',
      vendor: String(body.vendor || 'Approved Vendor').trim(),
      currency,
      amount,
      amount_usd: amountUsd,
      status: 'PENDING',
    });

    await db.insert('notifications', {
      org_id: user.orgId,
      type: 'INFO',
      title: 'New Expense Claim Filed',
      body: `${claim.title} (${currency} ${amount}) submitted for approval.`,
      read: false,
    });
    await audit(user, 'EXPENSE_SUBMITTED', 'expense_claim', claim.id, { amount, currency });
    return sendJson(res, 201, mapClaim(claim));
  }

  const claimMatch = pathname.match(/^\/api\/expenses\/([^/]+)\/status$/);
  if (claimMatch && method === 'PATCH') {
    const user = requireAdmin(req);
    const claimId = claimMatch[1];
    const body = await parseBody(req);
    const status = String(body.status || '').toUpperCase();
    if (!['PENDING', 'APPROVED', 'REIMBURSED', 'REJECTED'].includes(status)) fail(400, 'Invalid status');
    const [updated] = await db.update('expense_claims', `id=eq.${enc(claimId)}&org_id=eq.${enc(user.orgId)}`, { status });
    if (!updated) fail(404, 'Claim not found');
    await audit(user, 'EXPENSE_STATUS_UPDATED', 'expense_claim', claimId, { status });
    return sendJson(res, 200, mapClaim(updated));
  }

  const claimDeleteMatch = pathname.match(/^\/api\/expenses\/([^/]+)$/);
  if (claimDeleteMatch && method === 'DELETE') {
    const user = requireAdmin(req);
    await db.remove('expense_claims', `id=eq.${enc(claimDeleteMatch[1])}&org_id=eq.${enc(user.orgId)}`);
    await audit(user, 'EXPENSE_DELETED', 'expense_claim', claimDeleteMatch[1]);
    return sendJson(res, 200, { deleted: claimDeleteMatch[1] });
  }

  if (pathname === '/api/ops/activities' && method === 'POST') {
    const user = requireAdmin(req);
    const body = await parseBody(req);
    if (!body.title) fail(400, 'title is required');
    const [row] = await db.insert('daily_activities', {
      org_id: user.orgId,
      title: String(body.title).trim(),
      scheduled_time: String(body.time || '09:30 AM').trim(),
      owner: String(body.owner || 'Ops Lead').trim(),
      done: false,
    });
    await audit(user, 'ACTIVITY_CREATED', 'daily_activity', row.id);
    return sendJson(res, 201, { id: row.id, title: row.title, time: row.scheduled_time, owner: row.owner, done: row.done });
  }

  const actMatch = pathname.match(/^\/api\/ops\/activities\/([^/]+)$/);
  if (actMatch && method === 'PATCH') {
    const user = requireAdmin(req);
    const rows = await db.select('daily_activities', `id=eq.${enc(actMatch[1])}&org_id=eq.${enc(user.orgId)}&limit=1`);
    if (!rows[0]) fail(404, 'Activity not found');
    const [updated] = await db.update('daily_activities', `id=eq.${enc(actMatch[1])}&org_id=eq.${enc(user.orgId)}`, { done: !rows[0].done });
    await audit(user, 'ACTIVITY_TOGGLED', 'daily_activity', updated.id, { done: updated.done });
    return sendJson(res, 200, { id: updated.id, title: updated.title, time: updated.scheduled_time, owner: updated.owner, done: updated.done });
  }

  if (actMatch && method === 'DELETE') {
    const user = requireAdmin(req);
    await db.remove('daily_activities', `id=eq.${enc(actMatch[1])}&org_id=eq.${enc(user.orgId)}`);
    await audit(user, 'ACTIVITY_DELETED', 'daily_activity', actMatch[1]);
    return sendJson(res, 200, { deleted: actMatch[1] });
  }

  if (pathname === '/api/ops/departments/sync-all' && method === 'POST') {
    const user = requireAdmin(req);
    const updated = await db.update('departments', `org_id=eq.${enc(user.orgId)}`, { status: 'SYNCED' });
    await audit(user, 'DEPTS_SYNCED_ALL', 'department', null);
    return sendJson(res, 200, updated);
  }

  const deptMatch = pathname.match(/^\/api\/ops\/departments\/([^/]+)$/);
  if (deptMatch && method === 'PATCH') {
    const user = requireAdmin(req);
    const rows = await db.select('departments', `id=eq.${enc(deptMatch[1])}&org_id=eq.${enc(user.orgId)}&limit=1`);
    if (!rows[0]) fail(404, 'Department not found');
    const nextStatus = rows[0].status === 'SYNCED' ? 'ACTION_NEEDED' : 'SYNCED';
    const [updated] = await db.update('departments', `id=eq.${enc(deptMatch[1])}&org_id=eq.${enc(user.orgId)}`, { status: nextStatus });
    await audit(user, 'DEPT_STATUS_UPDATED', 'department', updated.id, { status: nextStatus });
    return sendJson(res, 200, updated);
  }

  if (pathname === '/api/ops/partners' && method === 'POST') {
    const user = requireAdmin(req);
    const body = await parseBody(req);
    if (!body.name) fail(400, 'Organization name is required');
    const [row] = await db.insert('partners', {
      org_id: user.orgId,
      name: String(body.name).trim(),
      type: ['Client', 'Vendor', 'Partner'].includes(body.type) ? body.type : 'Client',
      category: String(body.category || 'Enterprise Mobility').trim(),
      sla: String(body.sla || '99.5%'),
      status: 'IN_PROGRESS',
    });
    await audit(user, 'PARTNER_CREATED', 'partner', row.id, { name: row.name, type: row.type });
    return sendJson(res, 201, row);
  }

  const partnerMatch = pathname.match(/^\/api\/ops\/partners\/([^/]+)$/);
  if (partnerMatch && method === 'PATCH') {
    const user = requireAdmin(req);
    const rows = await db.select('partners', `id=eq.${enc(partnerMatch[1])}&org_id=eq.${enc(user.orgId)}&limit=1`);
    if (!rows[0]) fail(404, 'Partner not found');
    const nextStatus = rows[0].status === 'VERIFIED' ? 'IN_PROGRESS' : 'VERIFIED';
    const [updated] = await db.update('partners', `id=eq.${enc(partnerMatch[1])}&org_id=eq.${enc(user.orgId)}`, { status: nextStatus });
    await audit(user, 'PARTNER_KYB_UPDATED', 'partner', updated.id, { status: nextStatus });
    return sendJson(res, 200, updated);
  }

  if (partnerMatch && method === 'DELETE') {
    const user = requireAdmin(req);
    await db.remove('partners', `id=eq.${enc(partnerMatch[1])}&org_id=eq.${enc(user.orgId)}`);
    await audit(user, 'PARTNER_DELETED', 'partner', partnerMatch[1]);
    return sendJson(res, 200, { deleted: partnerMatch[1] });
  }

  if (pathname === '/api/ops/tasks' && method === 'POST') {
    const user = requireAdmin(req);
    const body = await parseBody(req);
    if (!body.title) fail(400, 'Task title is required');
    const priority = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(String(body.priority).toUpperCase())
      ? String(body.priority).toUpperCase()
      : 'MEDIUM';
    const [row] = await db.insert('ops_tasks', {
      org_id: user.orgId,
      title: String(body.title).trim(),
      subtitle: String(body.subtitle || priority),
      assignee: String(body.assignee || 'Ops Admin').trim(),
      due: String(body.due || 'Today').trim(),
      priority,
      done: false,
    });
    await audit(user, 'TASK_CREATED', 'ops_task', row.id, { priority });
    return sendJson(res, 201, row);
  }

  const taskMatch = pathname.match(/^\/api\/ops\/tasks\/([^/]+)$/);
  if (taskMatch && method === 'PATCH') {
    const user = requireAdmin(req);
    const rows = await db.select('ops_tasks', `id=eq.${enc(taskMatch[1])}&org_id=eq.${enc(user.orgId)}&limit=1`);
    if (!rows[0]) fail(404, 'Task not found');
    const [updated] = await db.update('ops_tasks', `id=eq.${enc(taskMatch[1])}&org_id=eq.${enc(user.orgId)}`, { done: !rows[0].done });
    await audit(user, 'TASK_TOGGLED', 'ops_task', updated.id, { done: updated.done });
    return sendJson(res, 200, updated);
  }

  if (taskMatch && method === 'DELETE') {
    const user = requireAdmin(req);
    await db.remove('ops_tasks', `id=eq.${enc(taskMatch[1])}&org_id=eq.${enc(user.orgId)}`);
    await audit(user, 'TASK_DELETED', 'ops_task', taskMatch[1]);
    return sendJson(res, 200, { deleted: taskMatch[1] });
  }

  if (pathname === '/api/ops/issues' && method === 'POST') {
    const user = requireAuth(req);
    const body = await parseBody(req);
    if (!body.title) fail(400, 'Issue title is required');
    const severity = ['P0', 'P1', 'P2'].includes(String(body.severity).toUpperCase()) ? String(body.severity).toUpperCase() : 'P1';
    const [row] = await db.insert('incidents', {
      org_id: user.orgId,
      code: `INC-${Math.floor(400 + Math.random() * 599)}`,
      title: String(body.title).trim(),
      severity,
      status: 'ESCALATED',
      owner: String(body.owner || 'Ops Command').trim(),
    });
    await audit(user, 'INCIDENT_ESCALATED', 'incident', row.id, { severity });
    return sendJson(res, 201, row);
  }

  const issueMatch = pathname.match(/^\/api\/ops\/issues\/([^/]+)$/);
  if (issueMatch && method === 'PATCH') {
    const user = requireAdmin(req);
    const rows = await db.select('incidents', `id=eq.${enc(issueMatch[1])}&org_id=eq.${enc(user.orgId)}&limit=1`);
    if (!rows[0]) fail(404, 'Incident not found');
    const nextStatus = rows[0].status === 'RESOLVED' ? 'ESCALATED' : 'RESOLVED';
    const [updated] = await db.update('incidents', `id=eq.${enc(issueMatch[1])}&org_id=eq.${enc(user.orgId)}`, { status: nextStatus });
    await audit(user, 'INCIDENT_STATUS_UPDATED', 'incident', updated.id, { status: nextStatus });
    return sendJson(res, 200, updated);
  }

  if (issueMatch && method === 'DELETE') {
    const user = requireAdmin(req);
    await db.remove('incidents', `id=eq.${enc(issueMatch[1])}&org_id=eq.${enc(user.orgId)}`);
    await audit(user, 'INCIDENT_DELETED', 'incident', issueMatch[1]);
    return sendJson(res, 200, { deleted: issueMatch[1] });
  }

  if (pathname === '/api/ops/sops' && method === 'POST') {
    const user = requireAdmin(req);
    const body = await parseBody(req);
    if (!body.title) fail(400, 'SOP title is required');
    const [row] = await db.insert('sops', {
      org_id: user.orgId,
      code: `SOP-OPS-${Math.floor(10 + Math.random() * 89)}`,
      title: String(body.title).trim(),
      version: String(body.version || 'v1.0'),
      compliance: '100%',
    });
    await audit(user, 'SOP_PUBLISHED', 'sop', row.id);
    return sendJson(res, 201, row);
  }

  const sopDeleteMatch = pathname.match(/^\/api\/ops\/sops\/([^/]+)$/);
  if (sopDeleteMatch && method === 'DELETE') {
    const user = requireAdmin(req);
    await db.remove('sops', `id=eq.${enc(sopDeleteMatch[1])}&org_id=eq.${enc(user.orgId)}`);
    await audit(user, 'SOP_DELETED', 'sop', sopDeleteMatch[1]);
    return sendJson(res, 200, { deleted: sopDeleteMatch[1] });
  }

  if (pathname === '/api/ops/cx-tickets' && method === 'POST') {
    const user = requireAuth(req);
    const body = await parseBody(req);
    if (!body.topic) fail(400, 'Ticket topic is required');
    const [row] = await db.insert('cx_tickets', {
      org_id: user.orgId,
      code: `CX-${Math.floor(800 + Math.random() * 199)}`,
      client_name: String(body.client || user.fullName || user.email),
      topic: String(body.topic).trim(),
      sentiment: 'Pending',
      status: 'ACTIVE_SLA',
    });
    await audit(user, 'CX_TICKET_CREATED', 'cx_ticket', row.id);
    return sendJson(res, 201, { id: row.id, code: row.code, client: row.client_name, topic: row.topic, sentiment: row.sentiment, status: row.status });
  }

  const cxMatch = pathname.match(/^\/api\/ops\/cx-tickets\/([^/]+)$/);
  if (cxMatch && method === 'PATCH') {
    const user = requireAdmin(req);
    const rows = await db.select('cx_tickets', `id=eq.${enc(cxMatch[1])}&org_id=eq.${enc(user.orgId)}&limit=1`);
    if (!rows[0]) fail(404, 'Ticket not found');
    const nextStatus = rows[0].status === 'RESOLVED' ? 'ACTIVE_SLA' : 'RESOLVED';
    const [updated] = await db.update('cx_tickets', `id=eq.${enc(cxMatch[1])}&org_id=eq.${enc(user.orgId)}`, { status: nextStatus });
    await audit(user, 'CX_TICKET_UPDATED', 'cx_ticket', updated.id, { status: nextStatus });
    return sendJson(res, 200, { id: updated.id, code: updated.code, client: updated.client_name, topic: updated.topic, sentiment: updated.sentiment, status: updated.status });
  }

  if (cxMatch && method === 'DELETE') {
    const user = requireAdmin(req);
    await db.remove('cx_tickets', `id=eq.${enc(cxMatch[1])}&org_id=eq.${enc(user.orgId)}`);
    await audit(user, 'CX_TICKET_DELETED', 'cx_ticket', cxMatch[1]);
    return sendJson(res, 200, { deleted: cxMatch[1] });
  }

  if (pathname === '/api/vault/upload-url' && method === 'POST') {
    const user = requireAuth(req);
    const body = await parseBody(req);
    const docId = String(body.documentId || '');
    const fileName = String(body.fileName || 'document.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
    const filePath = `${user.orgId}/${docId || Date.now()}-${fileName}`;
    const signed = await db.createSignedUploadUrl('vault', filePath);
    return sendJson(res, 200, signed);
  }

  if (pathname === '/api/vault/documents' && method === 'POST') {
    const user = requireAuth(req);
    const body = await parseBody(req);
    const expatId = user.role === 'USER' && user.expatriateId ? user.expatriateId : body.expatriateId;
    if (!expatId || !body.name) fail(400, 'expatriateId and document name are required');
    const [row] = await db.insert('vault_documents', {
      org_id: user.orgId,
      expatriate_id: expatId,
      name: String(body.name).trim(),
      meta: 'Awaiting upload',
      status: 'UPLOAD_NEEDED',
    });
    await audit(user, 'VAULT_DOC_ADDED', 'vault_document', row.id);
    return sendJson(res, 201, {
      id: row.id,
      expatriateId: row.expatriate_id,
      name: row.name,
      meta: row.meta,
      storagePath: row.storage_path,
      status: row.status,
    });
  }

  const vaultDocMatch = pathname.match(/^\/api\/vault\/documents\/([^/]+)$/);
  if (vaultDocMatch && method === 'PATCH') {
    const user = requireAuth(req);
    const body = await parseBody(req);
    const [updated] = await db.update('vault_documents', `id=eq.${enc(vaultDocMatch[1])}&org_id=eq.${enc(user.orgId)}`, {
      status: 'VERIFIED',
      meta: body.meta || 'Encrypted & stored in Vault',
      storage_path: body.storagePath || null,
    });
    if (!updated) fail(404, 'Document not found');
    await audit(user, 'VAULT_DOC_VERIFIED', 'vault_document', updated.id);
    return sendJson(res, 200, {
      id: updated.id,
      expatriateId: updated.expatriate_id,
      name: updated.name,
      meta: updated.meta,
      storagePath: updated.storage_path,
      status: updated.status,
    });
  }

  if (vaultDocMatch && method === 'DELETE') {
    const user = requireAdmin(req);
    await db.remove('vault_documents', `id=eq.${enc(vaultDocMatch[1])}&org_id=eq.${enc(user.orgId)}`);
    await audit(user, 'VAULT_DOC_DELETED', 'vault_document', vaultDocMatch[1]);
    return sendJson(res, 200, { deleted: vaultDocMatch[1] });
  }

  const vaultDownloadMatch = pathname.match(/^\/api\/vault\/documents\/([^/]+)\/download$/);
  if (vaultDownloadMatch && method === 'GET') {
    const user = requireAuth(req);
    const rows = await db.select('vault_documents', `id=eq.${enc(vaultDownloadMatch[1])}&org_id=eq.${enc(user.orgId)}&limit=1`);
    if (!rows[0] || !rows[0].storage_path) fail(404, 'Uploaded file not found');
    const url = await db.createSignedDownloadUrl('vault', rows[0].storage_path, 300);
    return sendJson(res, 200, { url });
  }

  if (pathname === '/api/vault/checklist' && method === 'POST') {
    const user = requireAuth(req);
    const body = await parseBody(req);
    const expatId = user.role === 'USER' && user.expatriateId ? user.expatriateId : body.expatriateId;
    if (!expatId || !body.task) fail(400, 'expatriateId and task are required');
    const [row] = await db.insert('settling_checklist', {
      org_id: user.orgId,
      expatriate_id: expatId,
      task: String(body.task).trim(),
      done: false,
    });
    return sendJson(res, 201, { id: row.id, expatriateId: row.expatriate_id, task: row.task, done: row.done });
  }

  const vaultChkMatch = pathname.match(/^\/api\/vault\/checklist\/([^/]+)$/);
  if (vaultChkMatch && method === 'PATCH') {
    const user = requireAuth(req);
    const rows = await db.select('settling_checklist', `id=eq.${enc(vaultChkMatch[1])}&org_id=eq.${enc(user.orgId)}&limit=1`);
    if (!rows[0]) fail(404, 'Checklist item not found');
    const [updated] = await db.update('settling_checklist', `id=eq.${enc(vaultChkMatch[1])}&org_id=eq.${enc(user.orgId)}`, { done: !rows[0].done });
    return sendJson(res, 200, { id: updated.id, expatriateId: updated.expatriate_id, task: updated.task, done: updated.done });
  }

  if (pathname === '/api/cost-projections' && method === 'POST') {
    const user = requireAdmin(req);
    const body = await parseBody(req);
    const [row] = await db.insert('cost_projections', {
      org_id: user.orgId,
      city: String(body.city || 'London (UK)'),
      tier: String(body.tier || 'LONG_TERM'),
      family: String(body.family || 'COUPLE'),
      base_salary: Number(body.baseSalary) || 100000,
      tax_equalized: Boolean(body.taxEqualized),
      direct_subtotal: Number(body.directSubtotal) || 0,
      tax_gross_up: Number(body.taxGrossUp) || 0,
      grand_total: Number(body.grandTotal) || 0,
    });
    await audit(user, 'COST_PROJECTION_LOCKED', 'cost_projection', row.id, { city: row.city, grandTotal: row.grand_total });
    return sendJson(res, 201, {
      id: row.id,
      city: row.city,
      tier: row.tier,
      family: row.family,
      baseSalary: Number(row.base_salary),
      taxEqualized: row.tax_equalized,
      directSubtotal: Number(row.direct_subtotal),
      taxGrossUp: Number(row.tax_gross_up),
      grandTotal: Number(row.grand_total),
      createdAt: row.created_at,
    });
  }

  const costDeleteMatch = pathname.match(/^\/api\/cost-projections\/([^/]+)$/);
  if (costDeleteMatch && method === 'DELETE') {
    const user = requireAdmin(req);
    await db.remove('cost_projections', `id=eq.${enc(costDeleteMatch[1])}&org_id=eq.${enc(user.orgId)}`);
    await audit(user, 'COST_PROJECTION_DELETED', 'cost_projection', costDeleteMatch[1]);
    return sendJson(res, 200, { deleted: costDeleteMatch[1] });
  }

  if (pathname === '/api/compliance/check' && method === 'POST') {
    requireAuth(req);
    const body = await parseBody(req);
    const targetCountry = body.targetCountry || 'Germany';
    const plannedDays = Math.max(1, Number(body.plannedDays) || 14);
    const activity = body.activity || 'REMOTE_WORK';
    const schengenUsed = Number(body.schengenUsed) || 0;
    const currentHostDays = Number(body.currentHostDays) || 0;
    const rule = COUNTRY_RULES[targetCountry] || { schengen: false, visaFreeBusinessDays: 30, peRiskDays: 60 };

    const projectedSchengen = rule.schengen ? schengenUsed + plannedDays : schengenUsed;
    const projectedTaxDays = body.hostCountry === targetCountry ? currentHostDays + plannedDays : plannedDays;
    const isSchengenBreach = rule.schengen && projectedSchengen > 90;
    const isTaxBreach = projectedTaxDays >= 183;
    const isWorkPermitRisk = activity === 'CLIENT_DELIVERY' || (activity === 'REMOTE_WORK' && plannedDays > 14) || plannedDays > rule.visaFreeBusinessDays;
    const isPeRisk = activity === 'CLIENT_DELIVERY' && plannedDays >= rule.peRiskDays;

    let verdict = 'GREEN';
    if (isSchengenBreach || isTaxBreach || isPeRisk) verdict = 'RED';
    else if (isWorkPermitRisk || projectedSchengen > 75 || projectedTaxDays > 150) verdict = 'AMBER';

    return sendJson(res, 200, { verdict, projectedSchengen, projectedTaxDays, isSchengenBreach, isTaxBreach, isWorkPermitRisk, isPeRisk });
  }

  if (pathname === '/api/notifications/read-all' && method === 'POST') {
    const user = requireAuth(req);
    const updated = await db.update('notifications', `org_id=eq.${enc(user.orgId)}&read=eq.false`, { read: true });
    return sendJson(res, 200, updated);
  }

  if (pathname === '/api/audit-logs' && method === 'GET') {
    const user = requireAdmin(req);
    const logs = await db.select('audit_logs', `org_id=eq.${enc(user.orgId)}&order=created_at.desc&limit=100`);
    return sendJson(res, 200, logs);
  }

  return sendJson(res, 404, { error: 'Route not found', pathname });
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url, 'http://localhost');
  const pathname = parsedUrl.pathname;

  if (!pathname.startsWith('/api')) {
    return serveStatic(res, pathname);
  }

  try {
    await handleApi(req, res, pathname);
  } catch (err) {
    const status = err.statusCode || 500;
    return sendJson(res, status, { error: err.message || 'Internal server error' });
  }
};