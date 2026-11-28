import React, { useEffect, useState } from 'react';
import {
  SafeAreaView,
  ScrollView,
  View,
  Text,
  Pressable,
  TextInput,
  Modal,
  StyleSheet,
  StatusBar,
  ActivityIndicator,
  Alert,
} from 'react-native';
import ComplianceEngine from '../modules/ComplianceEngine';
import CostEstimator from '../modules/CostEstimator';
import DocumentVault from '../modules/DocumentVault';

// ============================================================================
// 1. TYPES & REUSABLE BUSINESS LOGIC (Aligned with backend/api/index.js)
// ============================================================================
export type PermitStatus = 'VALID' | 'EXPIRING_SOON' | 'IN_RENEWAL' | 'CRITICAL';
export type ClaimStatus = 'PENDING' | 'APPROVED' | 'REIMBURSED' | 'REJECTED';

export interface WorkPermit {
  id: string;
  permitType: string;
  permitNumber: string;
  issuingCountry: string;
  expiryDate: string;
  status: PermitStatus;
  cosAssigned: boolean;
  medicalCompleted: boolean;
  biometricsDone: boolean;
  submittedToGovt: boolean;
  counselNotes: string;
}

export interface TravelRecord {
  id: string;
  country: string;
  entryDate: string;
  exitDate: string;
  durationDays: number;
  taxYear: number;
  purpose: string;
}

export interface ExpenseClaim {
  id: string;
  title: string;
  category: string;
  amount: number;
  currency: string;
  amountInUSD: number;
  vendor: string;
  status: ClaimStatus;
}

export interface Expatriate {
  id: string;
  employeeId: string;
  fullName: string;
  email: string;
  originCountry: string;
  hostCountry: string;
  city: string;
  department: string;
  jobTitle: string;
  status: string;
  budgetHousing: number;
  budgetFlights: number;
  budgetShipping: number;
  budgetSettling: number;
  workPermits: WorkPermit[];
  travelRecords: TravelRecord[];
  expenseClaims: ExpenseClaim[];
}

const FX_TO_USD: Record<string, number> = {
  USD: 1,
  GBP: 1.27,
  EUR: 1.08,
  SGD: 0.74,
  INR: 0.012,
};

function getDaysRemaining(expiryIso?: string): number {
  if (!expiryIso) return 0;
  return Math.ceil((new Date(expiryIso).getTime() - Date.now()) / 86400000);
}

function getHostDays(exp: Expatriate): number {
  return (exp.travelRecords || [])
    .filter((t) => String(t.country).toLowerCase() === String(exp.hostCountry).toLowerCase())
    .reduce((sum, r) => sum + Number(r.durationDays || 0), 0);
}

function getTotalBudget(exp: Expatriate): number {
  return (
    Number(exp.budgetHousing || 0) +
    Number(exp.budgetFlights || 0) +
    Number(exp.budgetShipping || 0) +
    Number(exp.budgetSettling || 0)
  );
}

function getTotalSpentUSD(claims: ExpenseClaim[] = []): number {
  return claims
    .filter((c) => c.status === 'APPROVED' || c.status === 'REIMBURSED')
    .reduce((sum, c) => sum + Number(c.amountInUSD || 0), 0);
}

// ============================================================================
// 2. SEED DATA & 9 MANDATES + 12-PAGER BUSINESS DECK DATA
// ============================================================================
const INITIAL_EXPATS: Expatriate[] = [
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
        counselNotes: 'Sponsorship assigned. Employee must book biometrics at Croydon VAC.',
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
        amountInUSD: 10800,
        vendor: 'Cheval Residences',
        status: 'APPROVED',
      },
      {
        id: 'exp-2',
        title: 'Relocation Freight Container',
        category: 'CONTAINER_SHIPPING',
        amount: 5200,
        currency: 'EUR',
        amountInUSD: 5600,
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
        counselNotes: 'I-797 approval notice on file through 2027.',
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
        purpose: 'Substantial Physical Presence Assignment',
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
    jobTitle: 'Senior Machine Learning Specialist',
    status: 'ACTIVE',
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
        counselNotes: 'Renewal submitted to Munich Immigration Office; biometrics pending.',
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
        amountInUSD: 1180,
        vendor: 'Lufthansa',
        status: 'PENDING',
      },
    ],
  },
];

const INITIAL_OPS = {
  dailyActivities: [
    { id: 1, title: '09:00 AM — Verify API health & overnight visa SLA queue', done: true },
    { id: 2, title: '10:30 AM — Approve pending vendor invoices & stipends', done: true },
    { id: 3, title: '12:00 PM — Audit client onboarding KYB documents', done: false },
    { id: 4, title: '03:00 PM — Sync with Tech, Sales, Marketing, HR & Support', done: false },
    { id: 5, title: '06:00 PM — Publish Daily Operational Report & KPI digest', done: false },
  ],
  departments: [
    { dept: 'Technology', lead: 'Arjun Mehta', status: 'SYNCED', sla: '99.98% Uptime' },
    { dept: 'Sales', lead: 'Sarah Jenkins', status: 'SYNCED', sla: '<4h Deal Desk' },
    { dept: 'Marketing', lead: 'Rohan Kapoor', status: 'SYNCED', sla: '12-Pager Live' },
    { dept: 'HR & Mobility', lead: 'Elena Rostova', status: 'ACTION', sla: '1 Visa <30d' },
    { dept: 'Customer Support', lead: 'Priya Nair', status: 'SYNCED', sla: '4.88/5 CSAT' },
  ],
  partners: [
    { name: 'Apex Global Logistics', type: 'Vendor (Freight)', status: 'VERIFIED', sla: '99.2%' },
    { name: 'Cheval Residences', type: 'Vendor (Housing)', status: 'VERIFIED', sla: '98.7%' },
    { name: 'Fragomen Immigration', type: 'Partner (Legal)', status: 'VERIFIED', sla: '99.5%' },
    { name: 'NovaTech Enterprise', type: 'Client Onboarding', status: 'STAGE 3/4', sla: '<48h TTV' },
  ],
  tasks: [
    { id: 101, task: 'Finalize Q4 Vendor SLA Standardization Audit', owner: 'Vedant M.', priority: 'HIGH', done: false },
    { id: 102, task: 'Complete UK Skilled Worker CoS check (EXP-1042)', owner: 'Mobility Desk', priority: 'CRITICAL', done: false },
    { id: 103, task: 'Update 12-Pager Deck unit economics', owner: 'Strategy Ops', priority: 'MEDIUM', done: true },
  ],
  issues: [
    { id: 'INC-401', title: 'UK Biometrics Slot Delay (EXP-1042)', severity: 'P1', status: 'ESCALATED' },
    { id: 'INC-402', title: 'EUR->USD freight settlement lag', severity: 'P2', status: 'IN PROGRESS' },
  ],
  sops: [
    { code: 'SOP-OPS-01', title: 'Daily Platform Execution Standard (v3.2)', compliance: '100%' },
    { code: 'SOP-MOB-04', title: '183-Day OECD Tax Residency Protocol (v2.1)', compliance: '100%' },
    { code: 'SOP-VEN-02', title: 'Client & Vendor 48h KYB Checklist (v4.0)', compliance: '98%' },
    { code: 'SOP-INC-09', title: 'P0/P1 Issue Escalation & RCA Matrix (v2.5)', compliance: '100%' },
  ],
  cxTickets: [
    { id: 'CX-881', client: 'Kenji Sato', topic: 'Housing Stipend Top-Up Inquiry', status: 'RESOLVED' },
    { id: 'CX-882', client: 'Priya Sharma', topic: 'Munich Biometrics Appointment Help', status: 'OPEN SLA' },
  ],
};

const BUSINESS_DECK_12 = [
  { page: 1, tag: 'Vision', title: 'Executive Summary & Operational Vision', metric: '99.96% SLA', points: ['Unified Operations & Global Mobility Command Center.', '99.96% workflow reliability across all 9 operational mandates.', 'Dual-role Admin & Expatriate self-service mobile architecture.'] },
  { page: 2, tag: 'Problem', title: 'Operational Bottlenecks Eliminated', metric: '65% Faster', points: ['Replaces fragmented spreadsheets across Tech, Sales, Marketing, HR & Support.', 'Proactive 183-day OECD tax residency & visa expiry alerts.', 'Cuts vendor & client onboarding from 14 days to <48 hours.'] },
  { page: 3, tag: 'Control Plane', title: 'Admin Panel & Role Architecture', metric: '<45ms API', points: ['Role-based Admin Access with instant audit visibility.', 'Serverless Node.js API + Prisma SQLite persistence.', 'Real-time state sync between Admin Desk and Expat Mobile App.'] },
  { page: 4, tag: 'Mandates 1 & 3', title: 'Daily Execution & Platform Telemetry', metric: '97.4% Efficiency', points: ['4-checkpoint daily shift cadence (09:00, 10:30, 14:00, 18:00).', 'Live service delivery and workflow completion tracking.', 'Zero-backlog shift sign-off rule.'] },
  { page: 5, tag: 'Mandate 2', title: 'Cross-Departmental Coordination Hub', metric: '5/5 Synced', points: ['Direct operational bridge across Tech, Sales, Marketing, HR & Support.', 'Strict handoff SLAs: <1h Support, <2h Tech P0, <4h Sales deal-desk.', 'Transparent cross-team blocker escalation.'] },
  { page: 6, tag: 'Mandate 4', title: 'Client Onboarding & Vendor Ecosystem', metric: '<48h TTV', points: ['4-stage client onboarding funnel with automated KYB checks.', 'Verified global vendor network (Housing, Freight, Legal, Flights).', 'Quarterly vendor SLA scorecards (>98.5% target).'] },
  { page: 7, tag: 'Mandate 5', title: 'Task Tracking, Deadlines & Team KPIs', metric: '98% On-Time', points: ['CRITICAL / HIGH / MEDIUM priority gates with clear ownership.', 'Real-time operator velocity and SLA adherence tracking.', 'Eliminates missed regulatory and client deadlines.'] },
  { page: 8, tag: 'Mandate 6', title: 'Issue Identification & P0/P1 Escalation', metric: '<15m P0 SLA', points: ['Tiered P0 / P1 / P2 incident classification engine.', '15-minute response SLA on critical compliance blockers.', 'Mandatory 5-Whys Root Cause Analysis (RCA).'] },
  { page: 9, tag: 'Mandate 7', title: 'Documentation & SOP Standardization', metric: '100% Sign-Off', points: ['Version-controlled living SOP library inside the Admin app.', '100% mandatory operator read-receipt compliance.', 'Standardized execution across all global corridors.'] },
  { page: 10, tag: 'Mandate 8', title: 'Customer Experience & After-Sales Support', metric: '4.88/5 CSAT', points: ['In-app CX ticket filing directly from the Expat User Portal.', ' NPS +68 and CSAT 4.88/5.0 with <1h resolution SLA.', 'Closed-loop quality improvements tied to support tickets.'] },
  { page: 11, tag: 'Mandate 9', title: 'Automated Daily Operational Reporting', metric: '1-Click Digest', points: ['Instant Daily Operational Report generator for leadership.', 'Summarizes daily ops, escalations, visa SLAs, and stipend spend.', 'Ready for board and executive standups.'] },
  { page: 12, tag: 'Scale Roadmap', title: 'Scalability & Growth Recommendations', metric: '10x Capacity', points: ['Phase 1: Unified 9-Mandate Admin & Expat Mobile OS.', 'Phase 2: Automated KYB parsing & 150-day tax webhooks.', 'Phase 3: Multi-region hubs supporting 10x volume linearly.'] },
];

const API_BASE = process.env.EXPO_PUBLIC_API_URL || '';

// ============================================================================
// 3. MAIN DUAL-ROLE MOBILE APPLICATION COMPONENT
// ============================================================================
export default function EnterpriseMobilityApp() {
  // Role & Navigation State
  const [role, setRole] = useState<'USER' | 'ADMIN'>('USER');
  const [userTab, setUserTab] = useState<'HOME' | 'VISA' | 'TAX' | 'EXPENSES' | 'SUPPORT'>('HOME');
  const [adminTab, setAdminTab] = useState<'MOBILITY' | 'OPS9' | 'DECK12'>('MOBILITY');

  // Data State
  const [expats, setExpats] = useState<Expatriate[]>(INITIAL_EXPATS);
  const [selectedExpatId, setSelectedExpatId] = useState<string>('expat-1');
  const [ops, setOps] = useState(INITIAL_OPS);
  const [slideIdx, setSlideIdx] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);

  // Modals State
  const [travelModalOpen, setTravelModalOpen] = useState(false);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [addExpatModalOpen, setAddExpatModalOpen] = useState(false);
  const [supportModalOpen, setSupportModalOpen] = useState(false);

  // Form Inputs — Travel
  const [trEntry, setTrEntry] = useState('2026-07-01');
  const [trExit, setTrExit] = useState('2026-07-15');
  const [trPurpose, setTrPurpose] = useState('Client Onsite Deployment');

  // Form Inputs — Expense
  const [expTitle, setExpTitle] = useState('');
  const [expVendor, setExpVendor] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expCurrency, setExpCurrency] = useState('USD');
  const [expCategory, setExpCategory] = useState('TEMPORARY_HOUSING');

  // Form Inputs — New Expatriate (Admin)
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newOrigin, setNewOrigin] = useState('India');
  const [newHost, setNewHost] = useState('United Kingdom');
  const [newCity, setNewCity] = useState('London');
  const [newDept, setNewDept] = useState('Engineering');
  const [newTitle, setNewTitle] = useState('Senior Architect');
  const [newPermit, setNewPermit] = useState('Skilled Worker Visa');

  // Form Inputs — CX Support Ticket
  const [cxTopic, setCxTopic] = useState('');

  useEffect(() => {
    syncFromBackend();
  }, []);

  async function syncFromBackend() {
    if (!API_BASE) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/expatriates`);
      if (res.ok) {
        const remote = await res.json();
        if (Array.isArray(remote) && remote.length > 0) {
          setExpats(remote);
          setSelectedExpatId(remote[0].id);
        }
      }
    } catch (_e) {
      // Runs smoothly with in-memory seed state when offline
    } finally {
      setLoading(false);
    }
  }

  const currentExpat = expats.find((e) => e.id === selectedExpatId) || expats[0];
  const currentPermit = currentExpat?.workPermits?.[0];
  const daysLeft = getDaysRemaining(currentPermit?.expiryDate);
  const hostDays = currentExpat ? getHostDays(currentExpat) : 0;
  const totalCap = currentExpat ? getTotalBudget(currentExpat) : 0;
  const totalSpent = getTotalSpentUSD(currentExpat?.expenseClaims);

  // ==========================================================================
  // SHARED ACTIONS (Syncs User <-> Admin Instantly + Calls Backend API)
  // ==========================================================================
  async function toggleVisaStep(
    expatId: string,
    permitId: string,
    field: 'cosAssigned' | 'medicalCompleted' | 'biometricsDone' | 'submittedToGovt'
  ) {
    setExpats((prev) =>
      prev.map((e) => {
        if (e.id !== expatId) return e;
        return {
          ...e,
          workPermits: e.workPermits.map((p) =>
            p.id === permitId ? { ...p, [field]: !p[field] } : p
          ),
        };
      })
    );
    if (API_BASE) {
      const target = expats
        .find((e) => e.id === expatId)
        ?.workPermits.find((p) => p.id === permitId);
      if (target) {
        fetch(`${API_BASE}/api/visas/${permitId}/renewal-workflow`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ [field]: !target[field] }),
        }).catch(() => {});
      }
    }
  }

  async function handleLogTravel() {
    const d1 = new Date(trEntry);
    const d2 = new Date(trExit);
    const diff = Math.max(1, Math.ceil((d2.getTime() - d1.getTime()) / 86400000));
    if (isNaN(diff)) {
      Alert.alert('Invalid Dates', 'Use YYYY-MM-DD format.');
      return;
    }

    const newLog: TravelRecord = {
      id: `tr-${Date.now()}`,
      country: currentExpat.hostCountry,
      entryDate: trEntry,
      exitDate: trExit,
      durationDays: diff,
      taxYear: 2026,
      purpose: trPurpose || 'Host Country Stay',
    };

    setExpats((prev) =>
      prev.map((e) =>
        e.id === currentExpat.id
          ? { ...e, travelRecords: [...e.travelRecords, newLog] }
          : e
      )
    );
    setTravelModalOpen(false);
    Alert.alert('Stay Logged', `Added +${diff} physical presence days in ${currentExpat.hostCountry}.`);

    if (API_BASE) {
      fetch(`${API_BASE}/api/travel-logs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expatriateId: currentExpat.id,
          country: currentExpat.hostCountry,
          entryDate: trEntry,
          exitDate: trExit,
          purpose: trPurpose,
        }),
      }).catch(() => {});
    }
  }

  async function handleFileExpense() {
    const amt = Number(expAmount);
    if (!expTitle.trim() || !expVendor.trim() || !amt || amt <= 0) {
      Alert.alert('Missing Info', 'Please enter a title, vendor, and positive amount.');
      return;
    }
    const usd = Math.round(amt * (FX_TO_USD[expCurrency] || 1));
    const newClaim: ExpenseClaim = {
      id: `exp-${Date.now()}`,
      title: expTitle.trim(),
      category: expCategory,
      vendor: expVendor.trim(),
      currency: expCurrency,
      amount: amt,
      amountInUSD: usd,
      status: 'PENDING',
    };

    setExpats((prev) =>
      prev.map((e) =>
        e.id === currentExpat.id
          ? { ...e, expenseClaims: [newClaim, ...e.expenseClaims] }
          : e
      )
    );
    setExpTitle('');
    setExpVendor('');
    setExpAmount('');
    setExpenseModalOpen(false);
    Alert.alert('Claim Filed', `Submitted ${expCurrency} ${amt.toLocaleString()} ($${usd.toLocaleString()} USD) to Admin Approvals.`);

    if (API_BASE) {
      fetch(`${API_BASE}/api/expenses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expatriateId: currentExpat.id,
          title: newClaim.title,
          category: newClaim.category,
          vendor: newClaim.vendor,
          currency: newClaim.currency,
          amount: amt,
          amountInUSD: usd,
        }),
      }).catch(() => {});
    }
  }

  async function handleUpdateClaimStatus(expatId: string, claimId: string, status: ClaimStatus) {
    setExpats((prev) =>
      prev.map((e) => {
        if (e.id !== expatId) return e;
        return {
          ...e,
          expenseClaims: e.expenseClaims.map((c) =>
            c.id === claimId ? { ...c, status } : c
          ),
        };
      })
    );
    if (API_BASE) {
      fetch(`${API_BASE}/api/expenses/${claimId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      }).catch(() => {});
    }
  }

  async function handleCreateExpat() {
    if (!newName.trim() || !newEmail.trim()) {
      Alert.alert('Required Fields', 'Please enter Full Name and Email.');
      return;
    }
    const created: Expatriate = {
      id: `expat-${Date.now()}`,
      employeeId: `EXP-${Math.floor(1000 + Math.random() * 9000)}`,
      fullName: newName.trim(),
      email: newEmail.trim(),
      originCountry: newOrigin.trim(),
      hostCountry: newHost.trim(),
      city: newCity.trim(),
      department: newDept.trim(),
      jobTitle: newTitle.trim(),
      status: 'ACTIVE',
      budgetHousing: 18000,
      budgetFlights: 4500,
      budgetShipping: 9000,
      budgetSettling: 3500,
      workPermits: [
        {
          id: `perm-${Date.now()}`,
          permitType: newPermit.trim(),
          permitNumber: `PRM-${Math.floor(100000 + Math.random() * 900000)}`,
          issuingCountry: newHost.trim(),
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

    setExpats((prev) => [created, ...prev]);
    setSelectedExpatId(created.id);
    setNewName('');
    setNewEmail('');
    setAddExpatModalOpen(false);
    Alert.alert('Expatriate Onboarded', `${created.fullName} added to Global Mobility roster.`);
  }

  function handleRaiseSupportTicket() {
    if (!cxTopic.trim()) return;
    setOps((prev) => ({
      ...prev,
      cxTickets: [
        {
          id: `CX-${Math.floor(890 + Math.random() * 99)}`,
          client: currentExpat.fullName,
          topic: cxTopic.trim(),
          status: 'OPEN SLA',
        },
        ...prev.cxTickets,
      ],
    }));
    setCxTopic('');
    setSupportModalOpen(false);
    Alert.alert('Support Ticket Raised', 'Routed to Admin Operations Mandate 8 (CX & After-Sales Queue).');
  }

  // ==========================================================================
  // RENDER UI
  // ==========================================================================
  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" backgroundColor="#020617" />

      {/* TOP PERSISTENT HEADER & ROLE SWITCHER */}
      <View style={styles.topHeader}>
        <View style={styles.brandRow}>
          <View style={styles.brandBadge}>
            <Text style={styles.brandBadgeText}>RG</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>RELOGLOBAL ENTERPRISE OS</Text>
            <Text style={styles.appTitle}>
              {role === 'USER' ? 'Expat Self-Service App' : 'Admin Operations & Mobility'}
            </Text>
          </View>
          {loading && <ActivityIndicator size="small" color="#818cf8" />}
        </View>

        {/* Dual Role Toggle: Expat User vs Admin */}
        <View style={styles.roleToggleBar}>
          <Pressable
            onPress={() => setRole('USER')}
            style={[styles.roleTab, role === 'USER' && styles.roleTabUserActive]}
          >
            <Text style={[styles.roleTabText, role === 'USER' && styles.textWhite]}>
              👤 User App (Expat)
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setRole('ADMIN')}
            style={[styles.roleTab, role === 'ADMIN' && styles.roleTabAdminActive]}
          >
            <Text style={[styles.roleTabText, role === 'ADMIN' && styles.textWhite]}>
              🛡️ Admin Panel (Ops & Deck)
            </Text>
          </Pressable>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {role === 'USER' ? (
          // ==================================================================
          // PORTAL 1: EXPATRIATE USER SELF-SERVICE MOBILE APP
          // ==================================================================
          <View>
            {/* Active Expatriate Profile Switcher */}
            <Text style={styles.sectionHeader}>ACTIVE EXPATRIATE PROFILE</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
              {expats.map((exp) => {
                const active = exp.id === currentExpat.id;
                return (
                  <Pressable
                    key={exp.id}
                    onPress={() => setSelectedExpatId(exp.id)}
                    style={[styles.profileChip, active && styles.profileChipActive]}
                  >
                    <Text style={[styles.profileChipTitle, active && styles.textWhite]}>
                      {exp.fullName}
                    </Text>
                    <Text style={styles.profileChipSub}>
                      {exp.originCountry} → {exp.hostCountry}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* User Sub-Navigation Pills */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 16 }}>
              {[
                { id: 'HOME', label: '🏠 Overview' },
                { id: 'VISA', label: '🛂 My Visa SLA' },
                { id: 'TAX', label: '📅 183d Tax Log' },
                { id: 'EXPENSES', label: '💳 My Allowances' },
                { id: 'SUPPORT', label: '💬 Help & SOPs' },
              ].map((t) => (
                <Pressable
                  key={t.id}
                  onPress={() => setUserTab(t.id as any)}
                  style={[styles.subNavPill, userTab === t.id && styles.subNavPillActive]}
                >
                  <Text style={[styles.subNavText, userTab === t.id && styles.textWhite]}>
                    {t.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            {/* USER TAB 1: HOME OVERVIEW */}
            {userTab === 'HOME' && currentExpat && (
              <View style={styles.card}>
                <View style={styles.rowBetween}>
                  <View>
                    <Text style={styles.monoTag}>{currentExpat.employeeId} • {currentExpat.department}</Text>
                    <Text style={styles.cardHeroTitle}>{currentExpat.fullName}</Text>
                    <Text style={styles.cardSub}>{currentExpat.jobTitle} • {currentExpat.city}, {currentExpat.hostCountry}</Text>
                  </View>
                  <View style={[styles.badge, daysLeft <= 30 ? styles.badgeDanger : styles.badgeSuccess]}>
                    <Text style={styles.badgeText}>{daysLeft}d Visa</Text>
                  </View>
                </View>

                <View style={styles.kpiGrid}>
                  <View style={styles.kpiBox}>
                    <Text style={styles.kpiLabel}>183-Day Tax Presence</Text>
                    <Text style={[styles.kpiValue, hostDays >= 183 ? { color: '#fb7185' } : { color: '#38bdf8' }]}>
                      {hostDays} / 183d
                    </Text>
                    <Text style={styles.kpiFoot}>
                      {hostDays >= 183 ? 'Shadow Payroll Active' : `${183 - hostDays}d Safe Buffer`}
                    </Text>
                  </View>
                  <View style={styles.kpiBox}>
                    <Text style={styles.kpiLabel}>Relocation Allowance</Text>
                    <Text style={[styles.kpiValue, { color: '#34d399' }]}>
                      ${(totalCap - totalSpent).toLocaleString()} left
                    </Text>
                    <Text style={styles.kpiFoot}>
                      Spent ${totalSpent.toLocaleString()} of ${totalCap.toLocaleString()}
                    </Text>
                  </View>
                </View>

                <View style={styles.actionRow}>
                  <Pressable onPress={() => setTravelModalOpen(true)} style={styles.primaryBtn}>
                    <Text style={styles.primaryBtnText}>+ Log Stay Days</Text>
                  </Pressable>
                  <Pressable onPress={() => setExpenseModalOpen(true)} style={styles.emeraldBtn}>
                    <Text style={styles.primaryBtnText}>+ File Expense</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {/* USER TAB 2: MY VISA & 4-STEP SLA CHECKLIST */}
            {userTab === 'VISA' && currentPermit && (
              <View style={styles.card}>
                <Text style={styles.monoTag}>{currentPermit.permitNumber} • {currentPermit.issuingCountry}</Text>
                <Text style={styles.cardHeroTitle}>{currentPermit.permitType}</Text>
                <Text style={styles.cardSub}>
                  Expires: {new Date(currentPermit.expiryDate).toISOString().split('T')[0]} ({daysLeft} days left)
                </Text>

                <Text style={[styles.sectionHeader, { marginTop: 16 }]}>
                  IMMIGRATION RENEWAL SLA CHECKLIST (TAP TO UPDATE)
                </Text>
                {[
                  { key: 'cosAssigned', label: '1. Certificate of Sponsorship (CoS) Assigned', val: currentPermit.cosAssigned },
                  { key: 'medicalCompleted', label: '2. Medical & Police Clearances Verified', val: currentPermit.medicalCompleted },
                  { key: 'biometricsDone', label: '3. Biometrics Consulate Appointment Done', val: currentPermit.biometricsDone },
                  { key: 'submittedToGovt', label: '4. Submitted to Host Government Authorities', val: currentPermit.submittedToGovt },
                ].map((step) => (
                  <Pressable
                    key={step.key}
                    onPress={() =>
                      toggleVisaStep(currentExpat.id, currentPermit.id, step.key as any)
                    }
                    style={[styles.checkItem, step.val && styles.checkItemDone]}
                  >
                    <Text style={[styles.checkText, step.val && styles.textEmerald]}>
                      {step.val ? '✓ ' : '○ '} {step.label}
                    </Text>
                  </Pressable>
                ))}

                <View style={styles.noteBanner}>
                  <Text style={styles.noteText}>
                    Legal Counsel Note: "{currentPermit.counselNotes}"
                  </Text>
                </View>
              </View>
            )}

            {/* USER TAB 3: 183-DAY OECD TAX TRACKER */}
            {userTab === 'TAX' && currentExpat && (
              <View style={styles.card}>
                <View style={styles.rowBetween}>
                  <View>
                    <Text style={styles.monoTag}>OECD ARTICLE 15 COMPLIANCE</Text>
                    <Text style={styles.cardHeroTitle}>{hostDays} / 183 Physical Days</Text>
                  </View>
                  <Pressable onPress={() => setTravelModalOpen(true)} style={styles.primaryBtnSmall}>
                    <Text style={styles.primaryBtnText}>+ Log Trip</Text>
                  </Pressable>
                </View>

                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${Math.min(100, Math.round((hostDays / 183) * 100))}%`,
                        backgroundColor: hostDays >= 183 ? '#f43f5e' : '#38bdf8',
                      },
                    ]}
                  />
                </View>

                <Text style={styles.cardSub}>
                  {hostDays >= 183
                    ? '⚠️ Statutory 183-day residency threshold exceeded. Host country shadow payroll withholding applies.'
                    : `✓ Compliant: ${183 - hostDays} physical days remaining before permanent tax residency triggers.`}
                </Text>

                <Text style={[styles.sectionHeader, { marginTop: 16 }]}>LOGGED TRIPS</Text>
                {currentExpat.travelRecords.map((tr) => (
                  <View key={tr.id} style={styles.listRow}>
                    <View>
                      <Text style={styles.listTitle}>{tr.country} • {tr.purpose}</Text>
                      <Text style={styles.listSub}>{tr.entryDate.slice(0, 10)} → {tr.exitDate?.slice(0, 10)}</Text>
                    </View>
                    <Text style={styles.listRightBold}>{tr.durationDays}d</Text>
                  </View>
                ))}
              </View>
            )}

            {/* USER TAB 4: MOVING ALLOWANCES & EXPENSE CLAIMS */}
            {userTab === 'EXPENSES' && currentExpat && (
              <View style={styles.card}>
                <View style={styles.rowBetween}>
                  <View>
                    <Text style={styles.monoTag}>RELOCATION STIPEND POOL</Text>
                    <Text style={styles.cardHeroTitle}>${totalSpent.toLocaleString()} / ${totalCap.toLocaleString()}</Text>
                  </View>
                  <Pressable onPress={() => setExpenseModalOpen(true)} style={styles.emeraldBtn}>
                    <Text style={styles.primaryBtnText}>+ File Claim</Text>
                  </Pressable>
                </View>

                <View style={styles.kpiGrid}>
                  <View style={styles.kpiBox}>
                    <Text style={styles.kpiLabel}>Housing Cap</Text>
                    <Text style={styles.kpiValueSmall}>${currentExpat.budgetHousing.toLocaleString()}</Text>
                  </View>
                  <View style={styles.kpiBox}>
                    <Text style={styles.kpiLabel}>Flights & Shipping</Text>
                    <Text style={styles.kpiValueSmall}>
                      ${(currentExpat.budgetFlights + currentExpat.budgetShipping).toLocaleString()}
                    </Text>
                  </View>
                </View>

                <Text style={[styles.sectionHeader, { marginTop: 14 }]}>MY EXPENSE CLAIMS</Text>
                {currentExpat.expenseClaims.map((clm) => (
                  <View key={clm.id} style={styles.listRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.listTitle}>{clm.title}</Text>
                      <Text style={styles.listSub}>{clm.vendor} • {clm.category}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={styles.listRightBold}>${clm.amountInUSD.toLocaleString()}</Text>
                      <Text style={styles.statusMini}>{clm.status}</Text>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {/* USER TAB 5: CX SUPPORT & VERIFIED VENDORS / SOPS */}
            {userTab === 'SUPPORT' && (
              <View style={styles.card}>
                <View style={styles.rowBetween}>
                  <View>
                    <Text style={styles.monoTag}>24/7 AFTER-SALES & MOBILITY DESK</Text>
                    <Text style={styles.cardHeroTitle}>Employee Support & SOPs</Text>
                  </View>
                  <Pressable onPress={() => setSupportModalOpen(true)} style={styles.primaryBtnSmall}>
                    <Text style={styles.primaryBtnText}>+ Ask Help</Text>
                  </Pressable>
                </View>

                <Text style={[styles.sectionHeader, { marginTop: 14 }]}>VERIFIED RELOCATION PARTNERS</Text>
                {ops.partners.map((p, i) => (
                  <View key={i} style={styles.listRow}>
                    <View>
                      <Text style={styles.listTitle}>{p.name}</Text>
                      <Text style={styles.listSub}>{p.type}</Text>
                    </View>
                    <Text style={styles.textEmerald}>{p.status} ({p.sla})</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        ) : (
          // ==================================================================
          // PORTAL 2: ADMIN OPERATIONS COMMAND CENTER & 12-PAGER DECK
          // ==================================================================
          <View>
            {/* Admin Sub-Navigation */}
            <View style={styles.roleToggleBar}>
              <Pressable
                onPress={() => setAdminTab('MOBILITY')}
                style={[styles.subNavPill, adminTab === 'MOBILITY' && styles.subNavPillActive]}
              >
                <Text style={[styles.subNavText, adminTab === 'MOBILITY' && styles.textWhite]}>
                  🌍 Mobility & Approvals
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setAdminTab('OPS9')}
                style={[styles.subNavPill, adminTab === 'OPS9' && styles.subNavPillActive]}
              >
                <Text style={[styles.subNavText, adminTab === 'OPS9' && styles.textWhite]}>
                  ⚙️ 9 Ops Mandates
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setAdminTab('DECK12')}
                style={[styles.subNavPill, adminTab === 'DECK12' && styles.subNavPillActive]}
              >
                <Text style={[styles.subNavText, adminTab === 'DECK12' && styles.textWhite]}>
                  📊 12-Pager Deck
                </Text>
              </Pressable>
            </View>

            {/* ADMIN TAB A: MOBILITY ROSTER & EXPENSE APPROVAL DESK */}
            {adminTab === 'MOBILITY' && (
              <View style={{ gap: 16 }}>
                <View style={styles.card}>
                  <View style={styles.rowBetween}>
                    <View>
                      <Text style={styles.monoTag}>GLOBAL MOBILITY COMMAND</Text>
                      <Text style={styles.cardHeroTitle}>{expats.length} Active Relocations</Text>
                    </View>
                    <Pressable onPress={() => setAddExpatModalOpen(true)} style={styles.primaryBtnSmall}>
                      <Text style={styles.primaryBtnText}>+ Add Expat</Text>
                    </Pressable>
                  </View>

                  <Text style={[styles.sectionHeader, { marginTop: 14 }]}>
                    EXPENSE APPROVAL QUEUE (TAP TO APPROVE / REIMBURSE)
                  </Text>
                  {expats.flatMap((e) =>
                    e.expenseClaims.map((c) => (
                      <View key={c.id} style={styles.listRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.listTitle}>{c.title} (${c.amountInUSD.toLocaleString()})</Text>
                          <Text style={styles.listSub}>{e.fullName} • {c.vendor} • {c.status}</Text>
                        </View>
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          {c.status === 'PENDING' && (
                            <Pressable
                              onPress={() => handleUpdateClaimStatus(e.id, c.id, 'APPROVED')}
                              style={styles.miniApproveBtn}
                            >
                              <Text style={styles.miniBtnText}>Approve</Text>
                            </Pressable>
                          )}
                          {c.status !== 'REIMBURSED' && (
                            <Pressable
                              onPress={() => handleUpdateClaimStatus(e.id, c.id, 'REIMBURSED')}
                              style={styles.miniReimburseBtn}
                            >
                              <Text style={styles.miniBtnText}>Reimburse</Text>
                            </Pressable>
                          )}
                        </View>
                      </View>
                    ))
                  )}
                </View>

                {/* Expat Roster Cards */}
                {expats.map((exp) => {
                  const p = exp.workPermits[0];
                  const dLeft = getDaysRemaining(p?.expiryDate);
                  const hDays = getHostDays(exp);
                  return (
                    <View key={exp.id} style={styles.card}>
                      <View style={styles.rowBetween}>
                        <View>
                          <Text style={styles.monoTag}>{exp.employeeId} • {exp.originCountry} → {exp.hostCountry}</Text>
                          <Text style={styles.listTitle}>{exp.fullName}</Text>
                          <Text style={styles.listSub}>{p?.permitType} ({dLeft}d left) • Tax: {hDays}/183d</Text>
                        </View>
                        <Pressable
                          onPress={() => {
                            setSelectedExpatId(exp.id);
                            setRole('USER');
                            setUserTab('VISA');
                          }}
                          style={styles.miniReimburseBtn}
                        >
                          <Text style={styles.miniBtnText}>Manage SLA →</Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

            {/* ADMIN TAB B: ALL 9 OPERATIONS DEPARTMENT MANDATES */}
            {adminTab === 'OPS9' && (
              <View style={{ gap: 14 }}>
                {/* Mandate 1: Daily Operational Activities */}
                <View style={styles.card}>
                  <Text style={styles.monoTag}>MANDATE 1 • DAILY EXECUTION</Text>
                  <Text style={styles.cardHeroTitle}>Daily Operational Activities</Text>
                  {ops.dailyActivities.map((act) => (
                    <Pressable
                      key={act.id}
                      onPress={() =>
                        setOps((prev) => ({
                          ...prev,
                          dailyActivities: prev.dailyActivities.map((a) =>
                            a.id === act.id ? { ...a, done: !a.done } : a
                          ),
                        }))
                      }
                      style={[styles.checkItem, act.done && styles.checkItemDone]}
                    >
                      <Text style={[styles.checkText, act.done && styles.textEmerald]}>
                        {act.done ? '✓ ' : '○ '} {act.title}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                {/* Mandate 2 & 3: Cross-Department Sync & Platform Performance */}
                <View style={styles.card}>
                  <Text style={styles.monoTag}>MANDATES 2 & 3 • TEAM SYNC & PLATFORM SLA (99.96%)</Text>
                  <Text style={styles.cardHeroTitle}>Tech, Sales, Marketing, HR & Support</Text>
                  {ops.departments.map((d, i) => (
                    <View key={i} style={styles.listRow}>
                      <View>
                        <Text style={styles.listTitle}>{d.dept}</Text>
                        <Text style={styles.listSub}>Lead: {d.lead}</Text>
                      </View>
                      <Text style={styles.textEmerald}>{d.status} • {d.sla}</Text>
                    </View>
                  ))}
                </View>

                {/* Mandate 4 & 5: Clients/Vendors & Tasks/KPIs */}
                <View style={styles.card}>
                  <Text style={styles.monoTag}>MANDATES 4 & 5 • ONBOARDING & TASK KPIS</Text>
                  <Text style={styles.cardHeroTitle}>Assigned Tasks & Deadlines</Text>
                  {ops.tasks.map((t) => (
                    <Pressable
                      key={t.id}
                      onPress={() =>
                        setOps((prev) => ({
                          ...prev,
                          tasks: prev.tasks.map((x) =>
                            x.id === t.id ? { ...x, done: !x.done } : x
                          ),
                        }))
                      }
                      style={[styles.checkItem, t.done && styles.checkItemDone]}
                    >
                      <Text style={[styles.checkText, t.done && styles.textEmerald]}>
                        {t.done ? '✓ ' : '○ '} [{t.priority}] {t.task} ({t.owner})
                      </Text>
                    </Pressable>
                  ))}
                </View>

                {/* Mandate 6, 7 & 8: Escalations, SOPs & CX Queue */}
                <View style={styles.card}>
                  <Text style={styles.monoTag}>MANDATES 6, 7 & 8 • INCIDENTS, SOPS & CX (4.88★)</Text>
                  <Text style={styles.cardHeroTitle}>Escalations & Customer Support</Text>
                  {ops.issues.map((inc) => (
                    <View key={inc.id} style={styles.listRow}>
                      <Text style={styles.listTitle}>[{inc.severity}] {inc.title}</Text>
                      <Text style={{ color: '#fb7185', fontSize: 11, fontWeight: '700' }}>{inc.status}</Text>
                    </View>
                  ))}
                  {ops.cxTickets.map((cx) => (
                    <View key={cx.id} style={styles.listRow}>
                      <Text style={styles.listSub}>{cx.id} • {cx.client}: {cx.topic}</Text>
                      <Text style={styles.textEmerald}>{cx.status}</Text>
                    </View>
                  ))}
                </View>

                {/* Mandate 9: Daily Operational Report Generator */}
                <View style={styles.card}>
                  <Text style={styles.monoTag}>MANDATE 9 • DAILY REPORT & SCALABILITY</Text>
                  <Text style={styles.cardHeroTitle}>Executive Daily Operations Digest</Text>
                  <View style={styles.noteBanner}>
                    <Text style={styles.noteText}>
                      • Shift Checkpoints: {ops.dailyActivities.filter((d) => d.done).length}/{ops.dailyActivities.length} Completed{'\n'}
                      • Cross-Dept Sync: 5/5 Connected (99.96% Uptime){'\n'}
                      • Active Relocations: {expats.length} Assignees | CSAT: 4.88/5.0{'\n'}
                      • Growth Recommendation: Automate KYB parsing & 150-day OECD tax webhooks.
                    </Text>
                  </View>
                </View>
              </View>
            )}

            {/* ADMIN TAB C: 12-PAGER EXECUTIVE BUSINESS DECK */}
            {adminTab === 'DECK12' && (
              <View style={styles.card}>
                <View style={styles.rowBetween}>
                  <Pressable
                    onPress={() => setSlideIdx((prev) => (prev - 1 + 12) % 12)}
                    style={styles.miniReimburseBtn}
                  >
                    <Text style={styles.miniBtnText}>← Prev</Text>
                  </Pressable>
                  <Text style={styles.monoTag}>
                    SLIDE {BUSINESS_DECK_12[slideIdx].page} OF 12 • {BUSINESS_DECK_12[slideIdx].tag.toUpperCase()}
                  </Text>
                  <Pressable
                    onPress={() => setSlideIdx((prev) => (prev + 1) % 12)}
                    style={styles.miniApproveBtn}
                  >
                    <Text style={styles.miniBtnText}>Next →</Text>
                  </Pressable>
                </View>

                <Text style={[styles.cardHeroTitle, { marginTop: 14 }]}>
                  {BUSINESS_DECK_12[slideIdx].title}
                </Text>
                <Text style={[styles.textEmerald, { marginBottom: 12 }]}>
                  Target Benchmark: {BUSINESS_DECK_12[slideIdx].metric}
                </Text>

                {BUSINESS_DECK_12[slideIdx].points.map((pt, i) => (
                  <View key={i} style={styles.checkItem}>
                    <Text style={styles.checkText}>✦ {pt}</Text>
                  </View>
                ))}

                <Text style={[styles.sectionHeader, { marginTop: 16 }]}>JUMP TO SLIDE (1–12)</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {BUSINESS_DECK_12.map((s, idx) => (
                    <Pressable
                      key={s.page}
                      onPress={() => setSlideIdx(idx)}
                      style={[
                        styles.pageChip,
                        idx === slideIdx && styles.subNavPillActive,
                      ]}
                    >
                      <Text style={styles.miniBtnText}>{s.page}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
          </View>
        )}
      </ScrollView>

      {/* ==================================================================== */}
      {/* MODALS: LOG STAY, FILE EXPENSE, ADD EXPAT, CX SUPPORT                */}
      {/* ==================================================================== */}
      <Modal visible={travelModalOpen} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.cardHeroTitle}>Log Host Country Stay</Text>
            <Text style={styles.cardSub}>Entry Date (YYYY-MM-DD)</Text>
            <TextInput value={trEntry} onChangeText={setTrEntry} style={styles.input} placeholderTextColor="#64748b" />
            <Text style={styles.cardSub}>Exit Date (YYYY-MM-DD)</Text>
            <TextInput value={trExit} onChangeText={setTrExit} style={styles.input} placeholderTextColor="#64748b" />
            <Text style={styles.cardSub}>Assignment Purpose</Text>
            <TextInput value={trPurpose} onChangeText={setTrPurpose} style={styles.input} placeholderTextColor="#64748b" />
            <View style={styles.actionRow}>
              <Pressable onPress={() => setTravelModalOpen(false)} style={styles.cancelBtn}>
                <Text style={styles.primaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={handleLogTravel} style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>Save Stay</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={expenseModalOpen} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.cardHeroTitle}>File Moving Expense Claim</Text>
            <TextInput placeholder="Expense Title (e.g. Container Freight)" value={expTitle} onChangeText={setExpTitle} style={styles.input} placeholderTextColor="#64748b" />
            <TextInput placeholder="Vendor (e.g. DHL Global)" value={expVendor} onChangeText={setExpVendor} style={styles.input} placeholderTextColor="#64748b" />
            <TextInput placeholder="Amount (e.g. 3200)" keyboardType="numeric" value={expAmount} onChangeText={setExpAmount} style={styles.input} placeholderTextColor="#64748b" />
            <View style={{ flexDirection: 'row', gap: 6, marginVertical: 8 }}>
              {['USD', 'GBP', 'EUR', 'SGD', 'INR'].map((cur) => (
                <Pressable
                  key={cur}
                  onPress={() => setExpCurrency(cur)}
                  style={[styles.pageChip, expCurrency === cur && styles.subNavPillActive]}
                >
                  <Text style={styles.miniBtnText}>{cur}</Text>
                </Pressable>
              ))}
            </View>
            <View style={styles.actionRow}>
              <Pressable onPress={() => setExpenseModalOpen(false)} style={styles.cancelBtn}>
                <Text style={styles.primaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={handleFileExpense} style={styles.emeraldBtn}>
                <Text style={styles.primaryBtnText}>Submit Claim</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={addExpatModalOpen} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.cardHeroTitle}>Onboard New Expatriate</Text>
            <TextInput placeholder="Full Name *" value={newName} onChangeText={setNewName} style={styles.input} placeholderTextColor="#64748b" />
            <TextInput placeholder="Corporate Email *" value={newEmail} onChangeText={setNewEmail} style={styles.input} placeholderTextColor="#64748b" />
            <TextInput placeholder="Origin Country" value={newOrigin} onChangeText={setNewOrigin} style={styles.input} placeholderTextColor="#64748b" />
            <TextInput placeholder="Host Country" value={newHost} onChangeText={setNewHost} style={styles.input} placeholderTextColor="#64748b" />
            <TextInput placeholder="Host City" value={newCity} onChangeText={setNewCity} style={styles.input} placeholderTextColor="#64748b" />
            <TextInput placeholder="Permit Type (e.g. EU Blue Card)" value={newPermit} onChangeText={setNewPermit} style={styles.input} placeholderTextColor="#64748b" />
            <View style={styles.actionRow}>
              <Pressable onPress={() => setAddExpatModalOpen(false)} style={styles.cancelBtn}>
                <Text style={styles.primaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={handleCreateExpat} style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>Create Record</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={supportModalOpen} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.cardHeroTitle}>Raise Mobility Support Ticket</Text>
            <TextInput placeholder="Describe your question or issue..." value={cxTopic} onChangeText={setCxTopic} style={styles.input} placeholderTextColor="#64748b" />
            <View style={styles.actionRow}>
              <Pressable onPress={() => setSupportModalOpen(false)} style={styles.cancelBtn}>
                <Text style={styles.primaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={handleRaiseSupportTicket} style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>Send to Ops Desk</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#020617' },
  topHeader: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: '#1e293b', backgroundColor: '#090d16' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  brandBadge: { width: 38, height: 38, borderRadius: 10, backgroundColor: '#4f46e5', alignItems: 'center', justifyContent: 'center' },
  brandBadgeText: { color: '#fff', fontWeight: '900', fontSize: 14 },
  eyebrow: { color: '#818cf8', fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  appTitle: { color: '#fff', fontSize: 16, fontWeight: '800' },
  roleToggleBar: { flexDirection: 'row', gap: 8 },
  roleTab: { flex: 1, paddingVertical: 9, borderRadius: 10, backgroundColor: '#0f172a', borderWidth: 1, borderColor: '#1e293b', alignItems: 'center' },
  roleTabUserActive: { backgroundColor: '#059669', borderColor: '#10b981' },
  roleTabAdminActive: { backgroundColor: '#4f46e5', borderColor: '#6366f1' },
  roleTabText: { color: '#94a3b8', fontSize: 12, fontWeight: '800' },
  textWhite: { color: '#ffffff' },
  textEmerald: { color: '#34d399', fontWeight: '700', fontSize: 12 },
  scrollContent: { padding: 16, paddingBottom: 48 },
  sectionHeader: { color: '#64748b', fontSize: 10, fontWeight: '800', letterSpacing: 1, marginBottom: 8 },
  profileChip: { backgroundColor: '#0f172a', borderWidth: 1, borderColor: '#1e293b', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 9, marginRight: 8 },
  profileChipActive: { borderColor: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.15)' },
  profileChipTitle: { color: '#cbd5e1', fontSize: 13, fontWeight: '700' },
  profileChipSub: { color: '#64748b', fontSize: 11, marginTop: 2 },
  subNavPill: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999, backgroundColor: '#0f172a', borderWidth: 1, borderColor: '#1e293b', marginRight: 8 },
  subNavPillActive: { backgroundColor: '#4f46e5', borderColor: '#6366f1' },
  subNavText: { color: '#94a3b8', fontSize: 12, fontWeight: '700' },
  card: { backgroundColor: '#0f172a', borderWidth: 1, borderColor: '#1e293b', borderRadius: 18, padding: 16 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  monoTag: { color: '#818cf8', fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  cardHeroTitle: { color: '#ffffff', fontSize: 18, fontWeight: '800', marginTop: 2 },
  cardSub: { color: '#94a3b8', fontSize: 12, marginTop: 4 },
  badge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  badgeDanger: { backgroundColor: 'rgba(244, 63, 94, 0.2)' },
  badgeSuccess: { backgroundColor: 'rgba(16, 185, 129, 0.2)' },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  kpiGrid: { flexDirection: 'row', gap: 10, marginTop: 14 },
  kpiBox: { flex: 1, backgroundColor: '#020617', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#1e293b' },
  kpiLabel: { color: '#64748b', fontSize: 11, fontWeight: '600' },
  kpiValue: { fontSize: 17, fontWeight: '800', marginTop: 4 },
  kpiValueSmall: { color: '#f8fafc', fontSize: 15, fontWeight: '800', marginTop: 4 },
  kpiFoot: { color: '#64748b', fontSize: 10, marginTop: 3 },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  primaryBtn: { flex: 1, backgroundColor: '#4f46e5', paddingVertical: 11, borderRadius: 12, alignItems: 'center' },
  primaryBtnSmall: { backgroundColor: '#4f46e5', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  emeraldBtn: { flex: 1, backgroundColor: '#059669', paddingVertical: 11, paddingHorizontal: 12, borderRadius: 12, alignItems: 'center' },
  cancelBtn: { flex: 1, backgroundColor: '#334155', paddingVertical: 11, borderRadius: 12, alignItems: 'center' },
  primaryBtnText: { color: '#ffffff', fontSize: 12, fontWeight: '800' },
  checkItem: { backgroundColor: '#020617', borderWidth: 1, borderColor: '#1e293b', padding: 12, borderRadius: 12, marginTop: 8 },
  checkItemDone: { borderColor: 'rgba(16, 185, 129, 0.4)', backgroundColor: 'rgba(16, 185, 129, 0.08)' },
  checkText: { color: '#cbd5e1', fontSize: 12, fontWeight: '600' },
  noteBanner: { backgroundColor: '#020617', borderWidth: 1, borderColor: '#1e293b', padding: 12, borderRadius: 12, marginTop: 12 },
  noteText: { color: '#94a3b8', fontSize: 12, lineHeight: 18 },
  progressTrack: { height: 10, backgroundColor: '#1e293b', borderRadius: 999, overflow: 'hidden', marginVertical: 12 },
  progressFill: { height: '100%', borderRadius: 999 },
  listRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#1e293b' },
  listTitle: { color: '#f8fafc', fontSize: 13, fontWeight: '700' },
  listSub: { color: '#64748b', fontSize: 11, marginTop: 2 },
  listRightBold: { color: '#f8fafc', fontSize: 13, fontWeight: '800' },
  statusMini: { color: '#38bdf8', fontSize: 10, fontWeight: '700', marginTop: 2 },
  miniApproveBtn: { backgroundColor: '#059669', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  miniReimburseBtn: { backgroundColor: '#2563eb', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  miniBtnText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  pageChip: { backgroundColor: '#020617', borderWidth: 1, borderColor: '#334155', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', padding: 18 },
  modalCard: { backgroundColor: '#0f172a', borderRadius: 20, padding: 18, borderWidth: 1, borderColor: '#334155' },
  input: { backgroundColor: '#020617', borderWidth: 1, borderColor: '#334155', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: '#fff', fontSize: 13, marginTop: 8 },
});