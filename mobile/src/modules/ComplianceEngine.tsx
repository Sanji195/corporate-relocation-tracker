import React, { useState } from 'react';
import { View, Text, Pressable, TextInput, StyleSheet } from 'react-native';

interface ComplianceEngineProps {
  hostCountry: string;
  currentHostDays: number;
}

const COUNTRY_RULES: Record<
  string,
  { schengen: boolean; visaFreeBusinessDays: number; peRiskDays: number }
> = {
  'United Kingdom': { schengen: false, visaFreeBusinessDays: 30, peRiskDays: 90 },
  Germany: { schengen: true, visaFreeBusinessDays: 90, peRiskDays: 60 },
  'United States': { schengen: false, visaFreeBusinessDays: 14, peRiskDays: 45 },
  Singapore: { schengen: false, visaFreeBusinessDays: 30, peRiskDays: 60 },
  France: { schengen: true, visaFreeBusinessDays: 90, peRiskDays: 60 },
};

export default function ComplianceEngine({
  hostCountry,
  currentHostDays,
}: ComplianceEngineProps) {
  const [targetCountry, setTargetCountry] = useState<string>('Germany');
  const [plannedDays, setPlannedDays] = useState<string>('21');
  const [activity, setActivity] = useState<'MEETINGS' | 'REMOTE_WORK' | 'CLIENT_DELIVERY'>('REMOTE_WORK');
  const [schengenUsed, setSchengenUsed] = useState<number>(64);

  const daysNum = Math.max(1, Number(plannedDays) || 0);
  const rule = COUNTRY_RULES[targetCountry] || {
    schengen: false,
    visaFreeBusinessDays: 30,
    peRiskDays: 60,
  };

  // Multi-rule assessment logic
  const projectedSchengen = rule.schengen ? schengenUsed + daysNum : schengenUsed;
  const projectedTaxDays =
    targetCountry === hostCountry ? currentHostDays + daysNum : daysNum;

  const isSchengenBreach = rule.schengen && projectedSchengen > 90;
  const isTaxBreach = projectedTaxDays >= 183;
  const isWorkPermitRisk =
    activity === 'CLIENT_DELIVERY' ||
    (activity === 'REMOTE_WORK' && daysNum > 14) ||
    daysNum > rule.visaFreeBusinessDays;
  const isPeRisk = activity === 'CLIENT_DELIVERY' && daysNum >= rule.peRiskDays;

  let verdict: 'GREEN' | 'AMBER' | 'RED' = 'GREEN';
  if (isSchengenBreach || isTaxBreach || isPeRisk) {
    verdict = 'RED';
  } else if (isWorkPermitRisk || projectedSchengen > 75 || projectedTaxDays > 150) {
    verdict = 'AMBER';
  }

  return (
    <View style={styles.wrapper}>
      {/* Schengen 90/180 Rolling Monitor */}
      <View style={styles.card}>
        <Text style={styles.eyebrow}>SCHENGEN 90/180-DAY ROLLING TRACKER</Text>
        <View style={styles.rowBetween}>
          <Text style={styles.title}>{schengenUsed} / 90 Days Used</Text>
          <View style={styles.rowGap}>
            <Pressable
              onPress={() => setSchengenUsed((d) => Math.max(0, d - 5))}
              style={styles.stepBtn}
            >
              <Text style={styles.stepBtnText}>-5d</Text>
            </Pressable>
            <Pressable
              onPress={() => setSchengenUsed((d) => Math.min(95, d + 5))}
              style={styles.stepBtn}
            >
              <Text style={styles.stepBtnText}>+5d</Text>
            </Pressable>
          </View>
        </View>
        <View style={styles.track}>
          <View
            style={[
              styles.fill,
              {
                width: `${Math.min(100, Math.round((schengenUsed / 90) * 100))}%`,
                backgroundColor: schengenUsed > 75 ? '#f43f5e' : '#38bdf8',
              },
            ]}
          />
        </View>
        <Text style={styles.sub}>
          {schengenUsed >= 90
            ? 'CRITICAL: 90-day Schengen rolling cap reached. Entry blocked without national D-visa.'
            : `${90 - schengenUsed} rolling days remaining across 29 Schengen member states.`}
        </Text>
      </View>

      {/* Pre-Travel & Work-From-Anywhere (WFA) Risk Simulator */}
      <View style={styles.card}>
        <Text style={styles.eyebrow}>PRE-TRAVEL & WFA RISK ENGINE (INSTANT VERDICT)</Text>
        <Text style={styles.title}>Check Trip Compliance Before Booking</Text>

        <Text style={styles.label}>DESTINATION COUNTRY</Text>
        <View style={styles.chipWrap}>
          {Object.keys(COUNTRY_RULES).map((c) => (
            <Pressable
              key={c}
              onPress={() => setTargetCountry(c)}
              style={[styles.chip, targetCountry === c && styles.chipActive]}
            >
              <Text style={[styles.chipText, targetCountry === c && styles.textWhite]}>
                {c}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>ACTIVITY TYPE</Text>
        <View style={styles.chipWrap}>
          {[
            { id: 'MEETINGS', label: 'Business Meetings' },
            { id: 'REMOTE_WORK', label: 'Remote Work (WFA)' },
            { id: 'CLIENT_DELIVERY', label: 'On-Site Delivery' },
          ].map((a) => (
            <Pressable
              key={a.id}
              onPress={() => setActivity(a.id as any)}
              style={[styles.chip, activity === a.id && styles.chipActive]}
            >
              <Text style={[styles.chipText, activity === a.id && styles.textWhite]}>
                {a.label}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.label}>PLANNED DURATION (DAYS)</Text>
        <TextInput
          value={plannedDays}
          onChangeText={setPlannedDays}
          keyboardType="numeric"
          style={styles.input}
          placeholder="e.g. 21"
          placeholderTextColor="#64748b"
        />

        {/* Instant Verdict Box */}
        <View
          style={[
            styles.verdictBox,
            verdict === 'RED'
              ? styles.verdictRed
              : verdict === 'AMBER'
              ? styles.verdictAmber
              : styles.verdictGreen,
          ]}
        >
          <Text style={styles.verdictHeader}>
            {verdict === 'RED'
              ? '🔴 HIGH RISK — COMPLIANCE APPROVAL REQUIRED'
              : verdict === 'AMBER'
              ? '🟠 CAUTION — PERMIT OR PAYROLL REVIEW'
              : '🟢 AUTO-APPROVED — LOW COMPLIANCE RISK'}
          </Text>
          <Text style={styles.verdictLine}>
            • Immigration:{' '}
            {isWorkPermitRisk
              ? 'Short-term Work Permit / A1 Certificate required.'
              : 'Covered under business visitor waiver.'}
          </Text>
          <Text style={styles.verdictLine}>
            • Tax Residency:{' '}
            {isTaxBreach
              ? `Exceeds 183-day threshold (${projectedTaxDays}d projected).`
              : `Safe (${projectedTaxDays} / 183 days projected).`}
          </Text>
          <Text style={styles.verdictLine}>
            • Corporate PE Risk:{' '}
            {isPeRisk
              ? 'Permanent Establishment exposure flagged for Legal review.'
              : 'No Permanent Establishment trigger detected.'}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 14 },
  card: {
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#1e293b',
    borderRadius: 18,
    padding: 16,
  },
  eyebrow: { color: '#818cf8', fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  title: { color: '#fff', fontSize: 16, fontWeight: '800', marginTop: 4, marginBottom: 8 },
  sub: { color: '#94a3b8', fontSize: 12, marginTop: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowGap: { flexDirection: 'row', gap: 6 },
  stepBtn: {
    backgroundColor: '#1e293b',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  stepBtnText: { color: '#e2e8f0', fontSize: 11, fontWeight: '700' },
  track: {
    height: 10,
    backgroundColor: '#1e293b',
    borderRadius: 999,
    overflow: 'hidden',
    marginTop: 10,
  },
  fill: { height: '100%', borderRadius: 999 },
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
  chipActive: { backgroundColor: '#4f46e5', borderColor: '#6366f1' },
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
  verdictBox: {
    marginTop: 14,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  verdictRed: {
    backgroundColor: 'rgba(244, 63, 94, 0.12)',
    borderColor: 'rgba(244, 63, 94, 0.5)',
  },
  verdictAmber: {
    backgroundColor: 'rgba(245, 158, 11, 0.12)',
    borderColor: 'rgba(245, 158, 11, 0.5)',
  },
  verdictGreen: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderColor: 'rgba(16, 185, 129, 0.5)',
  },
  verdictHeader: { color: '#fff', fontSize: 12, fontWeight: '800', marginBottom: 6 },
  verdictLine: { color: '#cbd5e1', fontSize: 12, lineHeight: 18 },
});