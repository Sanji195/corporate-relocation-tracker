import React, { useState } from 'react';
import { View, Text, Pressable, TextInput, Alert, StyleSheet } from 'react-native';

const CORRIDOR_BENCHMARKS: Record<
  string,
  { housingMonthly: number; colaIndex: number; legalFee: number; taxRate: number }
> = {
  'London (UK)': { housingMonthly: 3400, colaIndex: 0.18, legalFee: 4800, taxRate: 0.42 },
  'San Francisco (US)': { housingMonthly: 4200, colaIndex: 0.25, legalFee: 6500, taxRate: 0.38 },
  'Munich (DE)': { housingMonthly: 2600, colaIndex: 0.12, legalFee: 3200, taxRate: 0.44 },
  'Singapore (SG)': { housingMonthly: 3600, colaIndex: 0.2, legalFee: 3500, taxRate: 0.18 },
  'Dubai (UAE)': { housingMonthly: 3100, colaIndex: 0.14, legalFee: 2900, taxRate: 0.0 },
};

export default function CostEstimator() {
  const [city, setCity] = useState<string>('London (UK)');
  const [tier, setTier] = useState<'SHORT_TERM' | 'LONG_TERM' | 'PERMANENT'>('LONG_TERM');
  const [family, setFamily] = useState<'SINGLE' | 'COUPLE' | 'FAMILY'>('COUPLE');
  const [baseSalary, setBaseSalary] = useState<string>('120000');
  const [taxEqualized, setTaxEqualized] = useState<boolean>(true);

  const bench = CORRIDOR_BENCHMARKS[city];
  const salaryNum = Math.max(30000, Number(baseSalary) || 100000);
  const familyMult = family === 'SINGLE' ? 1 : family === 'COUPLE' ? 1.25 : 1.55;
  const housingMonths = tier === 'SHORT_TERM' ? 3 : tier === 'LONG_TERM' ? 6 : 2;

  const housingCost = Math.round(bench.housingMonthly * housingMonths * familyMult);
  const colaAllowance =
    tier === 'PERMANENT' ? 0 : Math.round(salaryNum * bench.colaIndex * (tier === 'SHORT_TERM' ? 0.5 : 1));
  const flightsAndFreight = Math.round((tier === 'SHORT_TERM' ? 3500 : 11500) * familyMult);
  const legalAndVisa = Math.round(bench.legalFee * (family === 'SINGLE' ? 1 : 1.35));

  const directSubtotal = housingCost + colaAllowance + flightsAndFreight + legalAndVisa;
  const taxGrossUp = taxEqualized
    ? Math.round((directSubtotal * bench.taxRate) / Math.max(0.25, 1 - bench.taxRate))
    : 0;
  const grandTotal = directSubtotal + taxGrossUp;

  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>EQUUS / TOPIA PLAN ENGINE • COST & TAX GROSS-UP</Text>
      <Text style={styles.title}>Relocation Cost Projection Simulator</Text>

      <Text style={styles.label}>HOST DESTINATION</Text>
      <View style={styles.chipWrap}>
        {Object.keys(CORRIDOR_BENCHMARKS).map((c) => (
          <Pressable
            key={c}
            onPress={() => setCity(c)}
            style={[styles.chip, city === c && styles.chipActive]}
          >
            <Text style={[styles.chipText, city === c && styles.textWhite]}>{c}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.label}>ASSIGNMENT POLICY TIER</Text>
      <View style={styles.chipWrap}>
        {[
          { id: 'SHORT_TERM', label: 'Short-Term (<1 yr)' },
          { id: 'LONG_TERM', label: 'Long-Term (1–3 yrs)' },
          { id: 'PERMANENT', label: 'Permanent Transfer' },
        ].map((t) => (
          <Pressable
            key={t.id}
            onPress={() => setTier(t.id as any)}
            style={[styles.chip, tier === t.id && styles.chipActive]}
          >
            <Text style={[styles.chipText, tier === t.id && styles.textWhite]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.label}>HOUSEHOLD SIZE</Text>
      <View style={styles.chipWrap}>
        {(['SINGLE', 'COUPLE', 'FAMILY'] as const).map((f) => (
          <Pressable
            key={f}
            onPress={() => setFamily(f)}
            style={[styles.chip, family === f && styles.chipActive]}
          >
            <Text style={[styles.chipText, family === f && styles.textWhite]}>{f}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.label}>ANNUAL BASE SALARY (USD)</Text>
      <TextInput
        value={baseSalary}
        onChangeText={setBaseSalary}
        keyboardType="numeric"
        style={styles.input}
        placeholderTextColor="#64748b"
      />

      <Pressable
        onPress={() => setTaxEqualized((prev) => !prev)}
        style={[styles.toggleRow, taxEqualized && styles.toggleActive]}
      >
        <Text style={styles.toggleText}>
          {taxEqualized ? '✓ ' : '○ '} Apply Host Tax Equalization / Gross-Up ({Math.round(bench.taxRate * 100)}%)
        </Text>
      </Pressable>

      {/* Itemized Cost Breakdown */}
      <View style={styles.breakdown}>
        <View style={styles.row}>
          <Text style={styles.itemLabel}>Temporary Housing ({housingMonths} mos)</Text>
          <Text style={styles.itemVal}>${housingCost.toLocaleString()}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.itemLabel}>COLA Differential</Text>
          <Text style={styles.itemVal}>${colaAllowance.toLocaleString()}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.itemLabel}>Flights & Household Freight</Text>
          <Text style={styles.itemVal}>${flightsAndFreight.toLocaleString()}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.itemLabel}>Immigration & Legal Fees</Text>
          <Text style={styles.itemVal}>${legalAndVisa.toLocaleString()}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.itemLabel}>Estimated Tax Gross-Up</Text>
          <Text style={[styles.itemVal, { color: '#fbbf24' }]}>
            +${taxGrossUp.toLocaleString()}
          </Text>
        </View>
        <View style={styles.totalRow}>
          <Text style={styles.totalLabel}>TOTAL ASSIGNMENT BUDGET</Text>
          <Text style={styles.totalVal}>${grandTotal.toLocaleString()}</Text>
        </View>
      </View>

      <Pressable
        onPress={() =>
          Alert.alert(
            'Projection Approved',
            `Locked $${grandTotal.toLocaleString()} USD relocation budget for ${city} (${tier}) and synced to Admin Finance Queue.`
          )
        }
        style={styles.primaryBtn}
      >
        <Text style={styles.primaryBtnText}>Approve & Lock Budget Projection</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#1e293b',
    borderRadius: 18,
    padding: 16,
  },
  eyebrow: { color: '#34d399', fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  title: { color: '#fff', fontSize: 17, fontWeight: '800', marginTop: 4, marginBottom: 8 },
  label: {
    color: '#64748b',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginTop: 12,
    marginBottom: 6,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    backgroundColor: '#020617',
    borderWidth: 1,
    borderColor: '#334155',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  chipActive: { backgroundColor: '#059669', borderColor: '#10b981' },
  chipText: { color: '#94a3b8', fontSize: 11, fontWeight: '700' },
  textWhite: { color: '#fff' },
  input: {
    backgroundColor: '#020617',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: '#fff',
    fontSize: 13,
  },
  toggleRow: {
    marginTop: 12,
    padding: 11,
    borderRadius: 12,
    backgroundColor: '#020617',
    borderWidth: 1,
    borderColor: '#334155',
  },
  toggleActive: {
    borderColor: 'rgba(16, 185, 129, 0.5)',
    backgroundColor: 'rgba(16, 185, 129, 0.1)',
  },
  toggleText: { color: '#e2e8f0', fontSize: 12, fontWeight: '700' },
  breakdown: {
    marginTop: 14,
    backgroundColor: '#020617',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
  },
  itemLabel: { color: '#94a3b8', fontSize: 12 },
  itemVal: { color: '#f8fafc', fontSize: 12, fontWeight: '700' },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#1e293b',
    marginTop: 8,
    paddingTop: 10,
  },
  totalLabel: { color: '#34d399', fontSize: 11, fontWeight: '800' },
  totalVal: { color: '#34d399', fontSize: 18, fontWeight: '900' },
  primaryBtn: {
    marginTop: 14,
    backgroundColor: '#4f46e5',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#fff', fontSize: 12, fontWeight: '800' },
});