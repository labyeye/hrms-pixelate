import React, { useEffect, useState } from 'react';
import { View, Text, Switch, TouchableOpacity, StyleSheet } from 'react-native';
import { offerLetterAPI } from '../api/api';
import PickerField from './common/PickerField';
import { C } from '../theme';

export type Channel = 'whatsapp' | 'email';
export type OfferLetterChoice = { templateId: string; send: Channel[] };

/** " Sent on WhatsApp. Email not sent: <reason>." */
export const sentSummary = (
  sent: Partial<Record<Channel, { ok: boolean; error?: string }>> = {},
) =>
  Object.entries(sent)
    .map(([c, r]) => {
      const name = c === 'whatsapp' ? 'WhatsApp' : 'Email';
      return r!.ok ? ` Sent on ${name}.` : ` ${name} not sent: ${r!.error}.`;
    })
    .join('');

/** Two switches: which channels the letter goes out on. */
export function SendChannels({
  phone,
  email,
  value,
  onChange,
}: {
  phone?: string;
  email?: string;
  value: Channel[];
  onChange: (v: Channel[]) => void;
}) {
  const rows: [Channel, string, string | undefined][] = [
    ['whatsapp', 'Send on WhatsApp', phone],
    ['email', 'Send by email', email],
  ];
  return (
    <>
      {rows.map(([id, label, to]) => (
        <View key={id} style={s.row}>
          <View style={s.flex}>
            <Text style={s.label}>{label}</Text>
            <Text style={s.hint}>{to || 'Not filled'}</Text>
          </View>
          <Switch
            accessibilityLabel={label}
            value={!!to && value.includes(id)}
            disabled={!to}
            onValueChange={on =>
              onChange(on ? [...value, id] : value.filter(c => c !== id))
            }
            trackColor={{ true: C.primary, false: '#D1D5DB' }}
            thumbColor={C.white}
          />
        </View>
      ))}
    </>
  );
}

/** The optional offer letter box on the Add Employee form. value null = not wanted. */
export default function OfferLetterOption({
  draft,
  value,
  onChange,
}: {
  draft: Record<string, any>; // the form as it stands, with the server's field names
  value: OfferLetterChoice | null;
  onChange: (v: OfferLetterChoice | null) => void;
}) {
  const [templates, setTemplates] = useState<any[]>([]);
  const [note, setNote] = useState('');

  useEffect(() => {
    offerLetterAPI
      .getAll()
      .then((r: any) => setTemplates(r.data || []))
      .catch((e: any) => setNote(e.message));
  }, []);

  const preferred = templates.find(t => /offer/i.test(t.name)) || templates[0];

  const preview = async () => {
    try {
      const r: any = await offerLetterAPI.issue(value!.templateId, { draft });
      const { content, missing } = r.data;
      setNote(
        missing.length ? `Fill these first: ${missing.join(', ')}` : content,
      );
    } catch (e: any) {
      setNote(e.message);
    }
  };

  return (
    <View style={s.box}>
      <View style={s.row}>
        <View style={s.flex}>
          <Text style={s.label}>Make an offer letter (optional)</Text>
          <Text style={s.hint}>Saved in the employee's documents</Text>
        </View>
        <Switch
          accessibilityLabel="Make an offer letter"
          value={!!value}
          disabled={!preferred}
          onValueChange={on => {
            setNote('');
            onChange(on ? { templateId: preferred._id, send: [] } : null);
          }}
          trackColor={{ true: C.primary, false: '#D1D5DB' }}
          thumbColor={C.white}
        />
      </View>
      {value && (
        <>
          <PickerField
            title="Select letter"
            value={value.templateId}
            placeholder="Letter"
            options={templates.map(t => ({ value: t._id, label: t.name }))}
            onChange={templateId => {
              setNote('');
              onChange({ ...value, templateId });
            }}
          />
          <SendChannels
            phone={draft.phone}
            email={draft.personalEmail || draft.email}
            value={value.send}
            onChange={send => onChange({ ...value, send })}
          />
          <TouchableOpacity style={s.btn} onPress={preview}>
            <Text style={s.btnText}>Preview text</Text>
          </TouchableOpacity>
        </>
      )}
      {!!note && <Text style={s.note}>{note}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  box: {
    borderWidth: 2,
    borderColor: C.black,
    borderRadius: 8,
    padding: 12,
    gap: 12,
    backgroundColor: C.white,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  label: { fontSize: 14, color: C.black },
  hint: { fontSize: 11, color: '#6B7280', marginTop: 1 },
  btn: {
    borderWidth: 2,
    borderColor: C.black,
    borderRadius: 6,
    padding: 10,
    alignItems: 'center',
  },
  btnText: { fontSize: 13, color: C.primary },
  note: { fontSize: 13, lineHeight: 20, color: C.black },
});
