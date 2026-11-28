export type PermitStatus = 'VALID' | 'EXPIRING_SOON' | 'CRITICAL';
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
  currency: 'USD' | 'GBP' | 'EUR' | 'INR' | 'JPY';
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

export const FX_TO_USD: Record<string, number> = {
  USD: 1,
  GBP: 1.27,
  EUR: 1.08,
  INR: 0.012,
  JPY: 0.0067,
};

// Reusable Business Logic
export function getDaysRemaining(expiryIso?: string): number {
  if (!expiryIso) return 0;
  return Math.ceil((new Date(expiryIso).getTime() - Date.now()) / 86400000);
}

export function getTaxResidencyDays(records: TravelRecord[] = []): number {
  return records.reduce((sum, r) => sum + (r.durationDays || 0), 0);
}

export function getTotalBudget(exp: Expatriate): number {
  return (
    (exp.budgetHousing || 0) +
    (exp.budgetFlights || 0) +
    (exp.budgetShipping || 0) +
    (exp.budgetSettling || 0)
  );
}

export function getTotalSpentUSD(claims: ExpenseClaim[] = []): number {
  return claims
    .filter((c) => c.status !== 'REJECTED')
    .reduce((sum, c) => sum + (c.amountInUSD || 0), 0);
}