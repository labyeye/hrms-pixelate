import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import {
  FileText,
  Plus,
  Trash2,
  X,
  Send,
  ChevronLeft,
  Pencil,
} from 'lucide-react-native';
import RNPrint from 'react-native-print';
import { offerLetterAPI, employeeAPI } from '../api/api';
import {
  Channel,
  SendChannels,
  sentSummary,
} from '../components/OfferLetterOption';
import { C, useResponsive } from '../theme';
import { CENTER } from '../components/common/centerModal';

const PLACEHOLDERS =
  '{{name}} {{empId}} {{designation}} {{department}} {{joiningDate}} {{exitDate}} {{salary}} {{ctc}} {{company}} {{date}}';

const escapeHtml = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const fullName = (e: any) => `${e.firstName || ''} ${e.lastName || ''}`.trim();

export default function OfferLettersScreen() {
  const navigation = useNavigation<any>();
  const { isTablet, maxContentWidth } = useResponsive();
  const [templates, setTemplates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // null = closed, {} = new template
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState({ name: '', body: '' });
  const [saving, setSaving] = useState(false);
  const [issuing, setIssuing] = useState<any>(null);

  const load = useCallback(async () => {
    try {
      const res: any = await offerLetterAPI.getAll();
      setTemplates(res.data || []);
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const openForm = (t: any) => {
    setForm({ name: t.name || '', body: t.body || '' });
    setEditing(t);
  };

  const handleSave = async () => {
    if (!form.name.trim() || !form.body.trim()) {
      Alert.alert('Validation', 'Name and letter text are required');
      return;
    }
    setSaving(true);
    try {
      if (editing._id) await offerLetterAPI.update(editing._id, form);
      else await offerLetterAPI.create(form);
      setEditing(null);
      load();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (t: any) => {
    Alert.alert('Delete Template', `Delete "${t.name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await offerLetterAPI.delete(t._id);
            setTemplates(prev => prev.filter(x => x._id !== t._id));
          } catch (e: any) {
            Alert.alert('Error', e.message);
          }
        },
      },
    ]);
  };

  const wide = isTablet
    ? { maxWidth: maxContentWidth, width: '100%' as const, alignSelf: 'center' as const }
    : undefined;

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={[s.header, wide]}>
        <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={8}>
          <ChevronLeft size={22} color={C.black} />
        </TouchableOpacity>
        <FileText size={20} color={C.primary} />
        <Text style={s.title}>Letters</Text>
        <View style={s.flex} />
        <TouchableOpacity
          onPress={() => openForm({})}
          accessibilityLabel="New template"
          hitSlop={8}
        >
          <Plus size={24} color={C.primary} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={s.loader}>
          <ActivityIndicator size="large" color={C.primary} />
        </View>
      ) : (
        <FlatList
          data={templates}
          keyExtractor={t => t._id}
          contentContainerStyle={[s.list, wide]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={C.primary}
            />
          }
          ListEmptyComponent={
            <Text style={s.empty}>No templates yet. Tap "+" to add one.</Text>
          }
          renderItem={({ item }) => (
            <View style={s.card}>
              <Text style={s.cardName}>{item.name}</Text>
              <Text style={s.cardSub} numberOfLines={2}>
                {item.body}
              </Text>
              <View style={s.actions}>
                <TouchableOpacity style={s.btn} onPress={() => setIssuing(item)}>
                  <Send size={14} color={C.primary} />
                  <Text style={s.btnText}>Issue</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.btn} onPress={() => openForm(item)}>
                  <Pencil size={14} color={C.primary} />
                  <Text style={s.btnText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.btn} onPress={() => handleDelete(item)}>
                  <Trash2 size={14} color={C.danger} />
                  <Text style={[s.btnText, { color: C.danger }]}>Delete</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        />
      )}

      <Modal
        visible={!!editing}
        transparent
        animationType="fade"
        onRequestClose={() => setEditing(null)}
      >
        <View style={CENTER.overlay}>
          <View style={CENTER.card}>
            <View style={s.header}>
              <Text style={s.title}>
                {editing?._id ? 'Edit Template' : 'New Template'}
              </Text>
              <View style={s.flex} />
              <TouchableOpacity onPress={() => setEditing(null)} hitSlop={8}>
                <X size={24} color={C.black} />
              </TouchableOpacity>
            </View>
            <ScrollView
              contentContainerStyle={s.formBody}
              keyboardShouldPersistTaps="handled"
            >
              <TextInput
                style={s.input}
                value={form.name}
                onChangeText={name => setForm(p => ({ ...p, name }))}
                placeholder="Template name, e.g. Offer Letter"
                placeholderTextColor="#9CA3AF"
              />
              <Text style={s.hint}>Placeholders: {PLACEHOLDERS}</Text>
              <TextInput
                style={[s.input, s.bodyInput]}
                value={form.body}
                onChangeText={body => setForm(p => ({ ...p, body }))}
                placeholder="Type or paste your letter here"
                placeholderTextColor="#9CA3AF"
                multiline
              />
              <TouchableOpacity
                style={s.primary}
                onPress={handleSave}
                disabled={saving}
              >
                <Text style={s.primaryText}>
                  {saving ? 'Saving…' : 'Save Template'}
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {issuing && (
        <IssueLetter
          template={issuing}
          onClose={() => {
            setIssuing(null);
            load();
          }}
        />
      )}
    </SafeAreaView>
  );
}

function IssueLetter({
  template,
  onClose,
}: {
  template: any;
  onClose: () => void;
}) {
  const [employees, setEmployees] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  // null = not chosen yet, {} = new candidate
  const [person, setPerson] = useState<any>(null);
  const [send, setSend] = useState<Channel[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [fields, setFields] = useState<string[]>([]);
  const [result, setResult] = useState({ content: '', missing: [] as string[] });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    employeeAPI
      .getAll()
      .then((r: any) => setEmployees(r.data || []))
      .catch((e: any) => Alert.alert('Error', e.message));
  }, []);

  useEffect(() => {
    if (!person) return;
    let stale = false;
    const t = setTimeout(() => {
      offerLetterAPI
        .issue(template._id, { employeeId: person._id, values })
        .then((r: any) => {
          if (stale) return;
          setResult(r.data);
          // Keep a box on screen once it has appeared, so typing doesn't remove it.
          setFields(f => Array.from(new Set([...f, ...r.data.missing])));
        })
        .catch((e: any) => !stale && Alert.alert('Error', e.message));
    }, 300);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [template._id, person, values]);

  const incomplete = !result.content || result.missing.length > 0;

  const print = async () => {
    try {
      await RNPrint.print({
        html: `<body style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6;margin:48px;white-space:pre-wrap">${escapeHtml(
          result.content,
        )}</body>`,
      });
    } catch (e: any) {
      Alert.alert('Error', e.message);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const r: any = await offerLetterAPI.issue(template._id, {
        employeeId: person._id,
        values,
        save: true,
        send,
      });
      Alert.alert(
        'Saved',
        `Letter added to the employee's documents.${sentSummary(r.data.sent)}`,
      );
      onClose();
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setBusy(false);
    }
  };

  const q = search.trim().toLowerCase();
  const matches = employees
    .filter(e => `${fullName(e)} ${e.employeeId}`.toLowerCase().includes(q))
    .slice(0, 30);

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={CENTER.overlay}>
        <View style={CENTER.card}>
          <View style={s.header}>
            <Text style={s.title} numberOfLines={1}>
              {template.name}
            </Text>
            <View style={s.flex} />
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <X size={24} color={C.black} />
            </TouchableOpacity>
          </View>
          <ScrollView
            contentContainerStyle={s.formBody}
            keyboardShouldPersistTaps="handled"
          >
            {!person ? (
              <>
                <TouchableOpacity style={s.row} onPress={() => setPerson({})}>
                  <Text style={s.btnText}>+ New candidate (type details)</Text>
                </TouchableOpacity>
                <TextInput
                  style={s.input}
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search employee"
                  placeholderTextColor="#9CA3AF"
                />
                {matches.map(e => (
                  <TouchableOpacity
                    key={e._id}
                    style={s.row}
                    onPress={() => setPerson(e)}
                  >
                    <Text style={s.rowText}>
                      {fullName(e)} ({e.employeeId})
                      {e.status && e.status !== 'active' ? ` · ${e.status}` : ''}
                    </Text>
                  </TouchableOpacity>
                ))}
              </>
            ) : (
              <>
                {fields.map(k => (
                  <TextInput
                    key={k}
                    style={s.input}
                    value={values[k] || ''}
                    onChangeText={v => setValues(p => ({ ...p, [k]: v }))}
                    placeholder={k}
                    placeholderTextColor="#9CA3AF"
                  />
                ))}
                <Text style={s.preview}>{result.content}</Text>
                <TouchableOpacity
                  style={[s.primary, incomplete && s.disabled]}
                  onPress={print}
                  disabled={incomplete}
                >
                  <Text style={s.primaryText}>Print / Save PDF</Text>
                </TouchableOpacity>
                {person._id && (
                  <SendChannels
                    phone={person.phone}
                    email={person.personalEmail || person.email}
                    value={send}
                    onChange={setSend}
                  />
                )}
                {person._id && (
                  <TouchableOpacity
                    style={[s.row, incomplete && s.disabled]}
                    onPress={save}
                    disabled={incomplete || busy}
                  >
                    <Text style={s.btnText}>
                      {busy
                        ? 'Please wait…'
                        : send.length
                        ? 'Save & Send'
                        : 'Save to Employee Documents'}
                    </Text>
                  </TouchableOpacity>
                )}
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 16,
    borderBottomWidth: 2,
    borderBottomColor: C.black,
    backgroundColor: '#fff',
  },
  title: { fontSize: 20, color: C.black, flexShrink: 1 },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { padding: 16, gap: 10, paddingBottom: 32 },
  empty: { textAlign: 'center', color: '#6B7280', marginTop: 48 },
  card: {
    backgroundColor: '#fff',
    borderWidth: 2,
    borderColor: C.black,
    borderRadius: 8,
    padding: 14,
    gap: 8,
  },
  cardName: { fontSize: 16, fontWeight: '700', color: C.black },
  cardSub: { fontSize: 12, color: '#6B7280' },
  actions: { flexDirection: 'row', gap: 8 },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: C.black,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  btnText: { fontSize: 13, fontWeight: '600', color: C.primary },
  formBody: { padding: 16, gap: 12 },
  input: {
    borderWidth: 2,
    borderColor: C.black,
    borderRadius: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: C.black,
  },
  bodyInput: { minHeight: 280, textAlignVertical: 'top' },
  hint: { fontSize: 11, color: '#6B7280' },
  row: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 6,
    padding: 12,
    alignItems: 'center',
  },
  rowText: { color: C.black },
  preview: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 6,
    padding: 12,
    color: C.black,
    lineHeight: 20,
  },
  primary: {
    backgroundColor: C.primary,
    borderRadius: 6,
    padding: 14,
    alignItems: 'center',
  },
  primaryText: { color: '#fff', fontWeight: '700' },
  disabled: { opacity: 0.4 },
});
