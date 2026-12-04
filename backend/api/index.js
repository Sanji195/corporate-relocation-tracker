const fs = require('fs');
const path = require('path');
const db = require('./db');
const { hashPassword, verifyPassword, signToken, getBearerUser } = require('./auth');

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

function enc(val) {
  return encodeURIComponent(String(val));
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function serveHtml(res) {
  const candidates = [
    path.join(process.cwd(), 'public', 'index.html'),
    path.join(__dirname, '..', 'public', 'index.html'),
    path.join(process.cwd(), 'backend', 'public', 'index.html'),
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(fs.readFileSync(filePath, 'utf8'));
      return;
    }
  }
  res.statusCode = 404;
  res.setHeader('Content-Type', 'text/plain');
  res.end('public/index.html not found');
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
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_e) {
        const err = new Error('Invalid JSON body');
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
      { org_id: orgId, title: 'Update team status', scheduled_time: '09:30 AM', owner: 'Ops Lead', done: false },
      { org_id: orgId, title: 'Review escalations', scheduled_time: '10:00 AM', owner: 'Support Ops', done: false },
      { org_id: orgId, title: 'Prepare daily reports', scheduled_time: '11:00 AM', owner: 'Ops Lead', done: false },
    ]),
    db.insert('sops', [
      { org_id: orgId, code: 'SOP-OPS-01', title: 'Daily Platform Health & Queue Execution Standard', version: 'v1.0', compliance: '100%' },
      { org_id: orgId, code: 'SOP-MOB-04', title: '183-Day OECD Tax Residency Alert & Mitigation Protocol', version: 'v1.0', compliance: '100%' },
    ]),
    db.insert('notifications', [
      { org_id: orgId, type: 'INFO', title: 'NexaMove Workspace Ready', body: 'Your isolated enterprise tenant and PostgreSQL database are live.', read: false },
    ]),
  ]);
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

async function handleApi(req, res, pathname) {
  const method = req.method;

  if (pathname === '/api/health' && method === 'GET') {
    await db.select('organizations', 'select=id&limit=1');
    return sendJson(res, 200, {
      status: 'ok',
      database: 'supabase_postgres',
      auth: 'jwt_scrypt',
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

  if (pathname === '/api/auth/me' && method === 'GET') {
    const user = requireAuth(req);
    const orgs = await db.select('organizations', `id=eq.${enc(user.orgId)}&limit=1`);
    return sendJson(res, 200, { user, organization: orgs[0] || null });
  }

  if (pathname === '/api/state' && method === 'GET') {
    const user = requireAuth(req);
    const data = await buildOrgState(user);
    return sendJson(res, 200, data);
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
        { org_id: user.orgId, expatriate_id: expat.id, task: 'Register local residential address in host city', done: false },
        { org_id: user.orgId, expatriate_id: expat.id, task: 'Open host country local salary bank account', done: false },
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

  if (pathname === '/api/vault/upload-url' && method === 'POST') {
    const user = requireAuth(req);
    const body = await parseBody(req);
    const docId = String(body.documentId || '');
    const fileName = String(body.fileName || 'document.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
    const filePath = `${user.orgId}/${docId || Date.now()}-${fileName}`;
    const signed = await db.createSignedUploadUrl('vault', filePath);
    return sendJson(res, 200, signed);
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

  const vaultDownloadMatch = pathname.match(/^\/api\/vault\/documents\/([^/]+)\/download$/);
  if (vaultDownloadMatch && method === 'GET') {
    const user = requireAuth(req);
    const rows = await db.select('vault_documents', `id=eq.${enc(vaultDownloadMatch[1])}&org_id=eq.${enc(user.orgId)}&limit=1`);
    if (!rows[0] || !rows[0].storage_path) fail(404, 'Uploaded file not found');
    const url = await db.createSignedDownloadUrl('vault', rows[0].storage_path, 300);
    return sendJson(res, 200, { url });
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
    return sendJson(res, 201, row);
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
    return serveHtml(res);
  }

  try {
    await handleApi(req, res, pathname);
  } catch (err) {
    const status = err.statusCode || 500;
    return sendJson(res, status, { error: err.message || 'Internal server error' });
  }
};