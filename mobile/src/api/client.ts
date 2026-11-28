import AsyncStorage from '@react-native-async-storage/async-storage';
import { Expatriate } from '../types/mobility';

const API_BASE = process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:4000';
const STORAGE_KEY = 'ENTERPRISE_MOBILITY_EXPATS_V1';

export const INITIAL_EXPATS: Expatriate[] = [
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
        amountInUSD: 10800,
        vendor: 'Cheval Residences',
        status: 'APPROVED',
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
    jobTitle: 'Senior ML Specialist',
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
        counselNotes: 'Renewal submitted to Munich Immigration Office.',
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
];

export async function fetchExpatriates(): Promise<{ data: Expatriate[]; source: 'API' | 'LOCAL' }> {
  try {
    const res = await fetch(`${API_BASE}/api/expatriates`);
    if (res.ok) {
      const data: Expatriate[] = await res.json();
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      return { data, source: 'API' };
    }
  } catch (_err) {
    // Fallback to AsyncStorage if offline or local server isn't running
  }

  const cached = await AsyncStorage.getItem(STORAGE_KEY);
  if (cached) {
    return { data: JSON.parse(cached), source: 'LOCAL' };
  }
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(INITIAL_EXPATS));
  return { data: INITIAL_EXPATS, source: 'LOCAL' };
}