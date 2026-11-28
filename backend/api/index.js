const fs = require('fs');
const path = require('path');

const DB_PATH = '/tmp/relo_ops_os_v2.json';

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

function createInitialState() {
  return {
    expatriates: [
      {
        id: 'expat-1',
        employeeId: 'EXP-1042',
        fullName: 'Elena Rostova',
        email: 'elena.rostova@techcorp.global',
        originCountry: 'Estonia',
        hostCountry: 'United Kingdom',
        city: 'London',
        department: 'Platform Engineering',
        jobTitle: 'Principal Cloud Architect',
        status: 'CRITICAL',
        schengenUsedDays: 64,
        budgetHousing: 18000,
        budgetFlights: 4500,
        budgetShipping: 9000,
        budgetSettling: 3500,
        workPermits: [
          {
            id: 'perm-1',
            permitType: 'Skilled Worker Visa (Tier 2)',
            permitNumber: 'GBR-9928104',
            issuingCountry: 'United Kingdom',
            expiryDate: new Date(Date.now() + 24 * 86400000).toISOString(),
            status: 'CRITICAL',
            cosAssigned: true,
            medicalCompleted: true,
            biometricsDone: false,
            submittedToGovt: false,
            counselNotes: 'Sponsorship assigned. Book biometrics at Croydon VAC.',
          },
        ],
        travelRecords: [
          {
            id: 'tr-1',
            country: 'United Kingdom',
            entryDate: '2026-01-10',
            exitDate: '2026-06-30',
            durationDays: 171,
            taxYear: 2026,
            purpose: 'Primary Relocation Assignment',
          },
        ],
        expenseClaims: [
          {
            id: 'exp-1',
            title: 'Serviced Apartment (Canary Wharf)',
            category: 'TEMPORARY_HOUSING',
            amount: 8500,
            currency: 'GBP',
            amountInUSD: 10795,
            vendor: 'Cheval Residences',
            status: 'APPROVED',
          },
          {
            id: 'exp-2',
            title: 'Relocation Freight Container',
            category: 'CONTAINER_SHIPPING',
            amount: 5200,
            currency: 'EUR',
            amountInUSD: 5616,
            vendor: 'Santa Fe Relocation',
            status: 'REIMBURSED',
          },
        ],
      },
      {
        id: 'expat-2',
        employeeId: 'EXP-2091',
        fullName: 'Kenji Sato',
        email: 'kenji.sato@techcorp.global',
        originCountry: 'Japan',
        hostCountry: 'United States',
        city: 'San Francisco',
        department: 'Product Design',
        jobTitle: 'Lead UX Researcher',
        status: 'ACTIVE',
        schengenUsedDays: 18,
        budgetHousing: 25000,
        budgetFlights: 6000,
        budgetShipping: 12000,
        budgetSettling: 5000,
        workPermits: [
          {
            id: 'perm-2',
            permitType: 'L-1A Intra-Company Transferee',
            permitNumber: 'USA-7719280',
            issuingCountry: 'United States',
            expiryDate: new Date(Date.now() + 210 * 86400000).toISOString(),
            status: 'VALID',
            cosAssigned: true,
            medicalCompleted: true,
            biometricsDone: true,
            submittedToGovt: true,
            counselNotes: 'I-797 approval notice active through 2027.',
          },
        ],
        travelRecords: [
          {
            id: 'tr-2',
            country: 'United States',
            entryDate: '2026-01-05',
            exitDate: '2026-07-18',
            durationDays: 194,
            taxYear: 2026,
            purpose: 'Substantial Presence Assignment',
          },
        ],
        expenseClaims: [
          {
            id: 'exp-3',
            title: 'Executive Housing - Bay Area',
            category: 'TEMPORARY_HOUSING',
            amount: 14200,
            currency: 'USD',
            amountInUSD: 14200,
            vendor: 'Oakwood Corporate Housing',
            status: 'APPROVED',
          },
        ],
      },
      {
        id: 'expat-3',
        employeeId: 'EXP-3108',
        fullName: 'Priya Sharma',
        email: 'priya.sharma@techcorp.global',
        originCountry: 'India',
        hostCountry: 'Germany',
        city: 'Munich',
        department: 'Data Engineering',
        jobTitle: 'Senior ML Specialist',
        status: 'ACTIVE',
        schengenUsedDays: 72,
        budgetHousing: 16000,
        budgetFlights: 3500,
        budgetShipping: 8000,
        budgetSettling: 3000,
        workPermits: [
          {
            id: 'perm-3',
            permitType: 'EU Blue Card',
            permitNumber: 'DEU-4401928',
            issuingCountry: 'Germany',
            expiryDate: new Date(Date.now() + 55 * 86400000).toISOString(),
            status: 'EXPIRING_SOON',
            cosAssigned: true,
            medicalCompleted: true,
            biometricsDone: false,
            submittedToGovt: false,
            counselNotes: 'Munich Immigration Office renewal filed; biometrics pending.',
          },
        ],
        travelRecords: [
          {
            id: 'tr-3',
            country: 'Germany',
            entryDate: '2026-02-01',
            exitDate: '2026-06-15',
            durationDays: 134,
            taxYear: 2026,
            purpose: 'R&D Center Assignment',
          },
        ],
        expenseClaims: [
          {
            id: 'exp-5',
            title: 'Airfare Mumbai to Munich',
            category: 'FLIGHT_TRAVEL',
            amount: 1100,
            currency: 'EUR',
            amountInUSD: 1188,
            vendor: 'Lufthansa',
            status: 'PENDING',
          },
        ],
      },
    ],
    ops: {
      dailyActivities: [
        { id: 'act-1', title: '09:00 AM — Verify platform API health & overnight visa SLA queue', owner: 'Ops Lead', done: true },
        { id: 'act-2', title: '10:30 AM — Approve pending vendor invoices & relocation stipends', owner: 'Finance Ops', done: true },
        { id: 'act-3', title: '12:00 PM — Audit client onboarding KYB documents (3 accounts)', owner: 'Client Ops', done: false },
        { id: 'act-4', title: '03:00 PM — Sync with Tech, Sales, Marketing, HR & Support leads', owner: 'Support Ops', done: false },
        { id: 'act-5', title: '06:00 PM — Publish Daily Operational Report & scalability digest', owner: 'Ops Lead', done: false },
      ],
      departments: [
        { id: 'dept-1', dept: 'Technology', lead: 'Arjun Mehta', status: 'SYNCED', sla: '99.98% Uptime', note: 'Zero P0 bugs; serverless API v2 live.' },
        { id: 'dept-2', dept: 'Sales', lead: 'Sarah Jenkins', status: 'SYNCED', sla: '<4h Deal Desk', note: '3 enterprise relocations in intake.' },
        { id: 'dept-3', dept: 'Marketing', lead: 'Rohan Kapoor', status: 'SYNCED', sla: '12-Pager Live', note: 'Partner webinar deck aligned.' },
        { id: 'dept-4', dept: 'HR & Mobility', lead: 'Elena Rostova', status: 'ACTION_NEEDED', sla: '1 Visa <30d', note: 'Croydon VAC biometrics pending.' },
        { id: 'dept-5', dept: 'Customer Support', lead: 'Priya Nair', status: 'SYNCED', sla: '14m First Reply', note: 'CSAT holding at 4.88/5.0.' },
      ],
      partners: [
        { id: 'prt-1', name: 'Apex Global Logistics', type: 'Vendor', category: 'Freight', status: 'VERIFIED', sla: '99.2%' },
        { id: 'prt-2', name: 'Cheval Executive Residences', type: 'Vendor', category: 'Housing', status: 'VERIFIED', sla: '98.7%' },
        { id: 'prt-3', name: 'Fragomen Immigration Counsel', type: 'Partner', category: 'Legal', status: 'VERIFIED', sla: '99.5%' },
        { id: 'prt-4', name: 'NovaTech Enterprise Corp', type: 'Client', category: 'Enterprise Mobility', status: 'IN_PROGRESS', sla: 'Stage 3/4' },
      ],
      tasks: [
        { id: 'tsk-1', title: 'Finalize Q4 Vendor SLA Standardization Audit', assignee: 'Ops Lead', due: 'Today, 17:00', priority: 'HIGH', done: false },
        { id: 'tsk-2', title: 'Complete UK Skilled Worker CoS verification (EXP-1042)', assignee: 'Mobility Desk', due: 'Today, 19:00', priority: 'CRITICAL', done: false },
        { id: 'tsk-3', title: 'Update 12-Pager Business Deck financial benchmarks', assignee: 'Strategy Ops', due: 'Completed', priority: 'MEDIUM', done: true },
        { id: 'tsk-4', title: 'Onboard Lufthansa Corporate Travel API webhook', assignee: 'Tech Ops', due: 'Tomorrow', priority: 'HIGH', done: false },
      ],
      issues: [
        { id: 'INC-401', title: 'UK Biometrics Appointment Slot Delay (EXP-1042)', severity: 'P1', status: 'ESCALATED', owner: 'Immigration Ops' },
        { id: 'INC-402', title: 'EUR to USD freight settlement lag', severity: 'P2', status: 'IN_RESOLUTION', owner: 'Finance Ops' },
        { id: 'INC-400', title: 'Legacy vendor portal webhook timeout', severity: 'P0', status: 'RESOLVED', owner: 'Platform Eng' },
      ],
      sops: [
        { id: 'sop-1', code: 'SOP-OPS-01', title: 'Daily Platform Health & Queue Execution Standard', version: 'v3.2', compliance: '100%' },
        { id: 'sop-2', code: 'SOP-MOB-04', title: '183-Day OECD Tax Residency Alert & Mitigation Protocol', version: 'v2.1', compliance: '100%' },
        { id: 'sop-3', code: 'SOP-VEN-02', title: 'Client & Vendor 48-Hour KYB Onboarding Checklist', version: 'v4.0', compliance: '98%' },
        { id: 'sop-4', code: 'SOP-INC-09', title: 'P0/P1 Critical Issue Escalation & RCA Matrix', version: 'v2.5', compliance: '100%' },
      ],
      cxTickets: [
        { id: 'CX-881', client: 'Kenji Sato', topic: 'After-Sales Housing Stipend Top-Up', sentiment: '5/5', status: 'RESOLVED' },
        { id: 'CX-882', client: 'Priya Sharma', topic: 'Munich Biometrics scheduling assistance', sentiment: '4/5', status: 'ACTIVE_SLA' },
        { id: 'CX-883', client: 'FinGlobal HR Director', topic: 'Admin Panel bulk export request', sentiment: '5/5', status: 'RESOLVED' },
      ],
    },
    vault: {
      documents: [
        { id: 'doc-1', expatId: 'expat-1', name: 'Biometric Passport Copy', meta: 'Valid through 2031', status: 'VERIFIED' },
        { id: 'doc-2', expatId: 'expat-1', name: 'Certificate of Sponsorship (CoS)', meta: 'Issued by Global HR', status: 'VERIFIED' },
        { id: 'doc-3', expatId: 'expat-1', name: 'Host Country Tax ID / NIN', meta: 'Pending local registration', status: 'UPLOAD_NEEDED' },
        { id: 'doc-4', expatId: 'expat-1', name: 'Temporary Housing Lease', meta: 'Canary Wharf Corporate Apt', status: 'VERIFIED' },
      ],
      checklist: [
        { id: 'chk-1', task: 'Register local residential address in host city', done: true },
        { id: 'chk-2', task: 'Open host country local salary bank account', done: true },
        { id: 'chk-3', task: 'Complete Biometrics Residence Permit pickup', done: false },
        { id: 'chk-4', task: 'Enroll in host healthcare & social security', done: false },
        { id: 'chk-5', task: 'Schedule tax briefing with mobility counsel', done: false },
      ],
    },
    costProjections: [
      {
        id: 'proj-1',
        city: 'London (UK)',
        tier: 'LONG_TERM',
        family: 'COUPLE',
        baseSalary: 120000,
        taxEqualized: true,
        directSubtotal: 64900,
        taxGrossUp: 46997,
        grandTotal: 111897,
        createdAt: new Date().toISOString(),
      },
    ],
    notifications: [
      { id: 'ntf-1', type: 'CRITICAL', title: 'Visa Expiry < 30 Days', body: 'Elena Rostova (EXP-1042) UK Skilled Worker Visa expires in 24 days.', read: false },
      { id: 'ntf-2', type: 'WARNING', title: '183-Day OECD Threshold Triggered', body: 'Kenji Sato reached 194 days in the United States. Shadow payroll active.', read: false },
      { id: 'ntf-3', type: 'INFO', title: 'Pending Expense Approval', body: 'Priya Sharma filed EUR 1,100 flight claim for review.', read: false },
    ],
  };
}

let memoryState = null;

function readState() {
  if (memoryState) return memoryState;
  try {
    if (fs.existsSync(DB_PATH)) {
      memoryState = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
      return memoryState;
    }
  } catch (_e) {}
  memoryState = createInitialState();
  writeState(memoryState);
  return memoryState;
}

function writeState(state) {
  memoryState = state;
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(state), 'utf8');
  } catch (_e) {}
}

function parseBody(req) {
  return new Promise((resolve) => {
    if (req.body && typeof req.body === 'object') {
      return resolve(req.body);
    }
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_e) {
        resolve({});
      }
    });
  });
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

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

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

  const state = readState();
  const method = req.method;

  if (pathname === '/api/health' && method === 'GET') {
    return sendJson(res, 200, { status: 'ok', uptime: '99.96%', timestamp: new Date().toISOString() });
  }

  if (pathname === '/api/state' && method === 'GET') {
    return sendJson(res, 200, state);
  }

  if (pathname === '/api/expatriates' && method === 'GET') {
    return sendJson(res, 200, state.expatriates);
  }

  if (pathname === '/api/expatriates' && method === 'POST') {
    const body = await parseBody(req);
    const created = {
      id: `expat-${Date.now()}`,
      employeeId: body.employeeId || `EXP-${Math.floor(1000 + Math.random() * 9000)}`,
      fullName: body.fullName || 'New Expatriate',
      email: body.email || 'assignee@techcorp.global',
      originCountry: body.originCountry || 'India',
      hostCountry: body.hostCountry || 'United Kingdom',
      city: body.city || 'London',
      department: body.department || 'Engineering',
      jobTitle: body.jobTitle || 'Senior Specialist',
      status: 'ACTIVE',
      schengenUsedDays: 0,
      budgetHousing: Number(body.budgetHousing) || 18000,
      budgetFlights: Number(body.budgetFlights) || 4500,
      budgetShipping: Number(body.budgetShipping) || 9000,
      budgetSettling: Number(body.budgetSettling) || 3500,
      workPermits: [
        {
          id: `perm-${Date.now()}`,
          permitType: body.permitType || 'Skilled Worker Visa',
          permitNumber: `PRM-${Math.floor(100000 + Math.random() * 900000)}`,
          issuingCountry: body.hostCountry || 'United Kingdom',
          expiryDate: new Date(Date.now() + 90 * 86400000).toISOString(),
          status: 'EXPIRING_SOON',
          cosAssigned: true,
          medicalCompleted: false,
          biometricsDone: false,
          submittedToGovt: false,
          counselNotes: 'Initial onboarding relocation record.',
        },
      ],
      travelRecords: [],
      expenseClaims: [],
    };
    state.expatriates.unshift(created);
    writeState(state);
    return sendJson(res, 201, created);
  }

  const visaMatch = pathname.match(/^\/api\/visas\/([^/]+)\/renewal-workflow$/);
  if (visaMatch && method === 'PATCH') {
    const permitId = visaMatch[1];
    const body = await parseBody(req);
    let updated = null;
    for (const exp of state.expatriates) {
      const permit = exp.workPermits.find((p) => p.id === permitId);
      if (permit) {
        ['cosAssigned', 'medicalCompleted', 'biometricsDone', 'submittedToGovt', 'counselNotes', 'status'].forEach((k) => {
          if (body[k] !== undefined) permit[k] = body[k];
        });
        updated = permit;
        break;
      }
    }
    if (!updated) return sendJson(res, 404, { error: 'Permit not found' });
    writeState(state);
    return sendJson(res, 200, updated);
  }

  if (pathname === '/api/travel-logs' && method === 'POST') {
    const body = await parseBody(req);
    const exp = state.expatriates.find((e) => e.id === body.expatriateId);
    if (!exp) return sendJson(res, 404, { error: 'Expatriate not found' });
    const d1 = new Date(body.entryDate);
    const d2 = new Date(body.exitDate);
    const durationDays = Number(body.durationDays) || Math.max(1, Math.ceil((d2 - d1) / 86400000));
    const log = {
      id: `tr-${Date.now()}`,
      country: body.country || exp.hostCountry,
      entryDate: body.entryDate,
      exitDate: body.exitDate,
      durationDays,
      taxYear: new Date(body.entryDate || Date.now()).getFullYear(),
      purpose: body.purpose || 'Assignment Stay',
    };
    exp.travelRecords.push(log);
    writeState(state);
    return sendJson(res, 201, log);
  }

  if (pathname === '/api/expenses' && method === 'POST') {
    const body = await parseBody(req);
    const exp = state.expatriates.find((e) => e.id === body.expatriateId);
    if (!exp) return sendJson(res, 404, { error: 'Expatriate not found' });
    const amount = Number(body.amount) || 0;
    const currency = body.currency || 'USD';
    const amountInUSD = Number(body.amountInUSD) || Math.round(amount * (FX_TO_USD[currency] || 1));
    const claim = {
      id: `exp-${Date.now()}`,
      title: body.title || 'Relocation Expense',
      category: body.category || 'TEMPORARY_HOUSING',
      vendor: body.vendor || 'Approved Vendor',
      currency,
      amount,
      amountInUSD,
      status: 'PENDING',
    };
    exp.expenseClaims.unshift(claim);
    state.notifications.unshift({
      id: `ntf-${Date.now()}`,
      type: 'INFO',
      title: 'New Expense Claim Filed',
      body: `${exp.fullName} submitted ${currency} ${amount} (${claim.title}).`,
      read: false,
    });
    writeState(state);
    return sendJson(res, 201, claim);
  }

  const claimMatch = pathname.match(/^\/api\/expenses\/([^/]+)\/status$/);
  if (claimMatch && method === 'PATCH') {
    const claimId = claimMatch[1];
    const body = await parseBody(req);
    let updated = null;
    for (const exp of state.expatriates) {
      const claim = exp.expenseClaims.find((c) => c.id === claimId);
      if (claim) {
        claim.status = body.status || claim.status;
        updated = claim;
        break;
      }
    }
    if (!updated) return sendJson(res, 404, { error: 'Claim not found' });
    writeState(state);
    return sendJson(res, 200, updated);
  }

  if (pathname === '/api/ops' && method === 'GET') {
    return sendJson(res, 200, state.ops);
  }

  if (pathname === '/api/ops/activities' && method === 'POST') {
    const body = await parseBody(req);
    const item = { id: `act-${Date.now()}`, title: body.title, owner: body.owner || 'Ops Lead', done: false };
    state.ops.dailyActivities.push(item);
    writeState(state);
    return sendJson(res, 201, item);
  }

  const actMatch = pathname.match(/^\/api\/ops\/activities\/([^/]+)$/);
  if (actMatch && method === 'PATCH') {
    const item = state.ops.dailyActivities.find((a) => a.id === actMatch[1]);
    if (!item) return sendJson(res, 404, { error: 'Activity not found' });
    item.done = !item.done;
    writeState(state);
    return sendJson(res, 200, item);
  }

  if (pathname === '/api/ops/departments/sync-all' && method === 'POST') {
    state.ops.departments.forEach((d) => {
      d.status = 'SYNCED';
    });
    writeState(state);
    return sendJson(res, 200, state.ops.departments);
  }

  const deptMatch = pathname.match(/^\/api\/ops\/departments\/([^/]+)$/);
  if (deptMatch && method === 'PATCH') {
    const dept = state.ops.departments.find((d) => d.id === deptMatch[1]);
    if (!dept) return sendJson(res, 404, { error: 'Department not found' });
    dept.status = dept.status === 'SYNCED' ? 'ACTION_NEEDED' : 'SYNCED';
    writeState(state);
    return sendJson(res, 200, dept);
  }

  if (pathname === '/api/ops/partners' && method === 'POST') {
    const body = await parseBody(req);
    const item = {
      id: `prt-${Date.now()}`,
      name: body.name,
      type: body.type || 'Client',
      category: body.category || 'Enterprise Mobility',
      status: 'IN_PROGRESS',
      sla: '<48h TTV',
    };
    state.ops.partners.unshift(item);
    writeState(state);
    return sendJson(res, 201, item);
  }

  const partnerMatch = pathname.match(/^\/api\/ops\/partners\/([^/]+)$/);
  if (partnerMatch && method === 'PATCH') {
    const item = state.ops.partners.find((p) => p.id === partnerMatch[1]);
    if (!item) return sendJson(res, 404, { error: 'Partner not found' });
    item.status = item.status === 'VERIFIED' ? 'IN_PROGRESS' : 'VERIFIED';
    writeState(state);
    return sendJson(res, 200, item);
  }

  if (pathname === '/api/ops/tasks' && method === 'POST') {
    const body = await parseBody(req);
    const item = {
      id: `tsk-${Date.now()}`,
      title: body.title,
      assignee: body.assignee || 'Ops Team',
      due: body.due || 'Tomorrow',
      priority: body.priority || 'HIGH',
      done: false,
    };
    state.ops.tasks.unshift(item);
    writeState(state);
    return sendJson(res, 201, item);
  }

  const taskMatch = pathname.match(/^\/api\/ops\/tasks\/([^/]+)$/);
  if (taskMatch && method === 'PATCH') {
    const item = state.ops.tasks.find((t) => t.id === taskMatch[1]);
    if (!item) return sendJson(res, 404, { error: 'Task not found' });
    item.done = !item.done;
    writeState(state);
    return sendJson(res, 200, item);
  }

  if (taskMatch && method === 'DELETE') {
    state.ops.tasks = state.ops.tasks.filter((t) => t.id !== taskMatch[1]);
    writeState(state);
    return sendJson(res, 200, { deleted: taskMatch[1] });
  }

  if (pathname === '/api/ops/issues' && method === 'POST') {
    const body = await parseBody(req);
    const item = {
      id: `INC-${Math.floor(410 + Math.random() * 580)}`,
      title: body.title,
      severity: (body.severity || 'P1').toUpperCase(),
      status: 'ESCALATED',
      owner: body.owner || 'Ops Command',
    };
    state.ops.issues.unshift(item);
    writeState(state);
    return sendJson(res, 201, item);
  }

  const issueMatch = pathname.match(/^\/api\/ops\/issues\/([^/]+)$/);
  if (issueMatch && method === 'PATCH') {
    const item = state.ops.issues.find((i) => i.id === issueMatch[1]);
    if (!item) return sendJson(res, 404, { error: 'Issue not found' });
    item.status = item.status === 'RESOLVED' ? 'ESCALATED' : 'RESOLVED';
    writeState(state);
    return sendJson(res, 200, item);
  }

  if (pathname === '/api/ops/sops' && method === 'POST') {
    const body = await parseBody(req);
    const item = {
      id: `sop-${Date.now()}`,
      code: `SOP-OPS-${Math.floor(10 + Math.random() * 89)}`,
      title: body.title,
      version: body.version || 'v1.0',
      compliance: '100%',
    };
    state.ops.sops.unshift(item);
    writeState(state);
    return sendJson(res, 201, item);
  }

  if (pathname === '/api/ops/cx-tickets' && method === 'POST') {
    const body = await parseBody(req);
    const item = {
      id: `CX-${Math.floor(890 + Math.random() * 99)}`,
      client: body.client || 'Expat Employee',
      topic: body.topic,
      sentiment: 'Pending',
      status: 'ACTIVE_SLA',
    };
    state.ops.cxTickets.unshift(item);
    writeState(state);
    return sendJson(res, 201, item);
  }

  const cxMatch = pathname.match(/^\/api\/ops\/cx-tickets\/([^/]+)$/);
  if (cxMatch && method === 'PATCH') {
    const item = state.ops.cxTickets.find((c) => c.id === cxMatch[1]);
    if (!item) return sendJson(res, 404, { error: 'Ticket not found' });
    item.status = item.status === 'RESOLVED' ? 'ACTIVE_SLA' : 'RESOLVED';
    writeState(state);
    return sendJson(res, 200, item);
  }

  if (pathname === '/api/compliance/check' && method === 'POST') {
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

    return sendJson(res, 200, {
      verdict,
      projectedSchengen,
      projectedTaxDays,
      isSchengenBreach,
      isTaxBreach,
      isWorkPermitRisk,
      isPeRisk,
    });
  }

  if (pathname === '/api/cost-projections' && method === 'GET') {
    return sendJson(res, 200, state.costProjections);
  }

  if (pathname === '/api/cost-projections' && method === 'POST') {
    const body = await parseBody(req);
    const item = { id: `proj-${Date.now()}`, ...body, createdAt: new Date().toISOString() };
    state.costProjections.unshift(item);
    writeState(state);
    return sendJson(res, 201, item);
  }

  const vaultDocMatch = pathname.match(/^\/api\/vault\/documents\/([^/]+)$/);
  if (vaultDocMatch && method === 'PATCH') {
    const doc = state.vault.documents.find((d) => d.id === vaultDocMatch[1]);
    if (!doc) return sendJson(res, 404, { error: 'Document not found' });
    doc.status = 'VERIFIED';
    doc.meta = 'Verified & encrypted';
    writeState(state);
    return sendJson(res, 200, doc);
  }

  const vaultChkMatch = pathname.match(/^\/api\/vault\/checklist\/([^/]+)$/);
  if (vaultChkMatch && method === 'PATCH') {
    const item = state.vault.checklist.find((c) => c.id === vaultChkMatch[1]);
    if (!item) return sendJson(res, 404, { error: 'Checklist item not found' });
    item.done = !item.done;
    writeState(state);
    return sendJson(res, 200, item);
  }

  if (pathname === '/api/notifications/read-all' && method === 'POST') {
    state.notifications.forEach((n) => {
      n.read = true;
    });
    writeState(state);
    return sendJson(res, 200, state.notifications);
  }

  if (pathname === '/api/ops/daily-report' && method === 'GET') {
    const doneOps = state.ops.dailyActivities.filter((a) => a.done).length;
    const doneTasks = state.ops.tasks.filter((t) => t.done).length;
    const activeIncidents = state.ops.issues.filter((i) => i.status !== 'RESOLVED').length;
    const pendingClaims = state.expatriates.reduce(
      (sum, e) => sum + e.expenseClaims.filter((c) => c.status === 'PENDING').length,
      0
    );
    const report = [
      `=== DAILY OPERATIONAL REPORT (${new Date().toLocaleString()}) ===`,
      `• Daily Execution (M1): ${doneOps}/${state.ops.dailyActivities.length} checkpoints completed`,
      `• Dept Coordination (M2): ${state.ops.departments.filter((d) => d.status === 'SYNCED').length}/${state.ops.departments.length} synced`,
      `• Platform SLA (M3): 99.96% uptime | 42ms avg latency`,
      `• Client & Vendor KYB (M4): ${state.ops.partners.filter((p) => p.status === 'VERIFIED').length}/${state.ops.partners.length} verified`,
      `• Task Velocity (M5): ${doneTasks}/${state.ops.tasks.length} tasks closed`,
      `• Open Escalations (M6): ${activeIncidents} active P0/P1/P2 items`,
      `• SOP Compliance (M7): ${state.ops.sops.length} active SOPs at 100% sign-off`,
      `• CX & After-Sales (M8): CSAT 4.88/5.0 | ${state.ops.cxTickets.filter((c) => c.status !== 'RESOLVED').length} open ticket(s)`,
      `• Global Mobility Fleet: ${state.expatriates.length} assignees | ${pendingClaims} pending expense approval(s)`,
    ].join('\n');
    return sendJson(res, 200, { report });
  }

  return sendJson(res, 404, { error: 'Route not found', pathname });
};