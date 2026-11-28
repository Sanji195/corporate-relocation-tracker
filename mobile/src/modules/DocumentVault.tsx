import React, { useState } from 'react';
import { View, Text, Pressable, Alert, StyleSheet } from 'react-native';

interface DocumentVaultProps {
  city: string;
  hostCountry: string;
}

export default function DocumentVault({ city, hostCountry }: DocumentVaultProps) {
  const [docs, setDocs] = useState([
    { id: 'd1', name: 'Biometric Passport Copy', meta: 'Valid through 2031', status: 'VERIFIED' },
    { id: 'd2', name: 'Certificate of Sponsorship (CoS)', meta: 'Issued by Global HR', status: 'VERIFIED' },
    { id: 'd3', name: 'Host Country Tax ID / NIN', meta: 'Pending local registration', status: 'UPLOAD_NEEDED' },
    { id: 'd4', name: 'Temporary Housing Lease', meta: 'Canary Wharf Corporate Apt', status: 'VERIFIED' },
  ]);

  const [checklist, setChecklist] = useState([
    { id: 'c1', task: `Register local residential address in ${city}`, done: true },
    { id: 'c2', task: `Open ${hostCountry} local salary bank account`, done: true },
    { id: 'c3', task: 'Complete Biometrics Residence Permit pickup', done: false },
    { id: 'c4', task: 'Enroll in host healthcare & social security', done: false },
    { id: 'c5', task: 'Schedule tax briefing with mobility counsel', done: false },
  ]);

  function markUploaded(id: string) {
    setDocs((prev) =>
      prev.map((d) =>
        d.id === id ? { ...d, status: 'VERIFIED', meta: 'Uploaded just now' } : d
      )
    );
    Alert.alert('Document Verified', 'Encrypted copy saved to Mobility Vault & synced with Admin Ops.');
  }

  return (
    <View style={{ gap: 14 }}>
      {/* Encrypted Document Vault */}
      <View style={styles.card}>
        <Text style={styles.eyebrow}>TOPIA GO UPGRADE • ENCRYPTED DOCUMENT VAULT</Text>
        <Text style={styles.title}>Immigration & Relocation Documents</Text>
        {docs.map((doc) => (
          <View key={doc.id} style={styles.rowItem}>
            <View style={{ flex: 1 }}>
              <Text style={styles.docTitle}>{doc.name}</Text>
              <Text style={styles.docMeta}>{doc.meta}</Text>
            </View>
            {doc.status === 'VERIFIED' ? (
              <Text style={styles.verifiedTag}>✓ VERIFIED</Text>
            ) : (
              <Pressable onPress={() => markUploaded(doc.id)} style={styles.uploadBtn}>
                <Text style={styles.uploadBtnText}>Upload</Text>
              </Pressable>
            )}
          </View>
        ))}
      </View>

      {/* City Settling-In Playbook */}
      <View style={styles.card}>
        <Text style={styles.eyebrow}>DESTINATION ONBOARDING PLAYBOOK</Text>
        <Text style={styles.title}>Settling Into {city}, {hostCountry}</Text>
        {checklist.map((item) => (
          <Pressable
            key={item.id}
            onPress={() =>
              setChecklist((prev) =>
                prev.map((c) => (c.id === item.id ? { ...c, done: !c.done } : c))
              )
            }
            style={[styles.checkItem, item.done && styles.checkDone]}
          >
            <Text style={[styles.checkText, item.done && styles.verifiedTag]}>
              {item.done ? '✓ ' : '○ '} {item.task}
            </Text>
          </Pressable>
        ))}
      </View>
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
  eyebrow: { color: '#38bdf8', fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  title: { color: '#fff', fontSize: 16, fontWeight: '800', marginTop: 4, marginBottom: 10 },
  rowItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  docTitle: { color: '#f8fafc', fontSize: 13, fontWeight: '700' },
  docMeta: { color: '#64748b', fontSize: 11, marginTop: 2 },
  verifiedTag: { color: '#34d399', fontSize: 11, fontWeight: '800' },
  uploadBtn: {
    backgroundColor: '#4f46e5',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  uploadBtnText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  checkItem: {
    backgroundColor: '#020617',
    borderWidth: 1,
    borderColor: '#1e293b',
    padding: 12,
    borderRadius: 12,
    marginTop: 8,
  },
  checkDone: {
    borderColor: 'rgba(16, 185, 129, 0.45)',
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
  },
  checkText: { color: '#cbd5e1', fontSize: 12, fontWeight: '600' },
});