import React, { useState, useEffect, useCallback } from 'react';
import Reveal from '../components/motion/Reveal';
import { titleCase } from '../utils/text';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Modal,
  ScrollView,
  Switch,
  PermissionsAndroid,
  Image,
  Platform,
  Linking,
  LayoutAnimation,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  DatePickerField,
  TimePickerField,
} from '../components/common/DatePickerField';
import { getCurrentPosition } from '../utils/location';
import {
  Search,
  Plus,
  Trash2,
  EllipsisVertical,
  ChevronDown,
  ChevronUp,
  Mail,
  Phone,
  Briefcase,
  X,
  Check,
  Users,
  Edit2,
  ClipboardList,
  Receipt,
  Landmark,
  Wallet,
  TrendingUp,
  AlertTriangle,
  Timer,
  IndianRupee,
  CalendarDays,
  KeyRound,
  LogIn,
  LogOut,
  PhoneCall,
  User,
  Siren,
  House,
  MapPin,
  Building2,
  Building,
  Map,
  Hash,
  CreditCard,
  UserCheck,
  IdCard,
  Fingerprint,
  FileText,
  ShieldCheck,
  Heart,
  HeartHandshake,
  Droplet,
  Globe,
  Church,
  GraduationCap,
  ArrowLeft,
  UserPlus,
  CheckSquare,
  Download,
  Upload,
  Ellipsis,
  Square,
  SlidersHorizontal,
  Gift,
  Camera,
  ScanFace,
} from 'lucide-react-native';
import { launchImageLibrary, launchCamera } from 'react-native-image-picker';
import {
  employeeAPI,
  trackingAPI,
  departmentAPI,
  shiftAPI,
  transactionAPI,
  loanAPI,
  payrollAPI,
  attendanceAPI,
  leaveAPI,
  offerLetterAPI,
} from '../api/api';
import OfferLetterOption, {
  OfferLetterChoice,
  sentSummary,
} from '../components/OfferLetterOption';
import { Employee } from '../types/hrms';
import { C, useResponsive } from '../theme';
import { useAuth } from '../contexts/AuthContext';
import { CENTER } from '../components/common/centerModal';
import SlideInCard from '../components/motion/SlideInCard';
import HeaderIconBtn from '../components/common/HeaderIconBtn';
import SearchModal from '../components/common/SearchModal';
import FilterSortModal from '../components/common/FilterSortModal';
import PrintIdCardModal from '../idcard/PrintIdCardModal';
import DashStatCard, { dashStatRow } from '../components/common/DashStatCard';
import { chooseExport } from '../utils/exporters';
import { pickSheet, shareTemplate } from '../utils/importSheet';
import PhoneField from '../components/common/PhoneField';
import PickerField from '../components/common/PickerField';
import DocumentPicker, {
  types as docTypes,
} from 'react-native-document-picker';
import { lookupPincode, INDIA_STATES } from '../utils/pincode';

const STATUS_COLOR: Record<string, string> = {
  active: C.success,
  inactive: '#9CA3AF',
  terminated: C.danger,
  on_leave: C.warning,
  exited: '#A855F7',
};

const IMPORT_COLS: [string, string, string][] = [
  ['firstName', 'First Name', 'Rahul'],
  ['lastName', 'Last Name', 'Sharma'],
  ['email', 'Email', 'rahul@company.com'],
  ['designation', 'Designation', 'Software Engineer'],
  ['joinDate', 'Join Date', '2024-01-15'],
  ['phone', 'Phone', '9876543210'],
  ['department', 'Department', 'Engineering'],
  ['employmentType', 'Employment Type', 'full_time'],
  ['gender', 'Gender', 'male'],
  ['salary', 'Salary', '35000'],
  ['password', 'Password', 'Kqmvze#482'],
  ['shiftName', 'Shift Name', 'Morning Shift'],
  ['dateOfBirth', 'Date of Birth', '1995-06-20'],
  ['address', 'Address', '123 Main St, Mumbai'],
  ['emergencyContact', 'Emergency Contact', '9876500000'],
  ['bankAccount', 'Bank Account', '1234567890'],
  ['accountHolderName', 'Account Holder Name', 'Rahul Sharma'],
  ['ifscCode', 'IFSC Code', 'HDFC0001234'],
  ['bankName', 'Bank Name', 'HDFC Bank'],
  ['panNumber', 'PAN Number', 'ABCDE1234F'],
  ['aadharNumber', 'Aadhar Number', '[Aadhaar Redacted]'],
  ['uanNumber', 'UAN Number', '100123456789'],
  ['esicNumber', 'ESIC Number', '12345678901234'],
  ['pfNumber', 'PF Number', 'MH/12345/67890'],
];
const IMPORT_REQUIRED = [
  'firstName',
  'lastName',
  'email',
  'designation',
  'joinDate',
];

const STATUS_CONFIG: Record<string, { color: string; bg: string }> = {
  active: { color: C.success, bg: '#F0FDF4' },
  inactive: { color: '#9CA3AF', bg: '#F9FAFB' },
  on_leave: { color: C.warning, bg: '#FFF7ED' },
  terminated: { color: C.danger, bg: '#FEF2F2' },
  exited: { color: '#A855F7', bg: '#FAF5FF' },
};
const EMP_TYPES = ['full_time', 'part_time', 'contract', 'intern'];
// Table column weights (flex). Tablet shows every column; phone folds them into four.
const T_COLS_TABLET = {
  emp: 2.4,
  desig: 1.4,
  phone: 1.4,
  salary: 1.2,
  type: 1,
  status: 1,
  act: 0.9,
};
const T_PHONE_W = { contact: 96, status: 66, act: 54 };
// Soft tint per employment type (background + text/border) — colours only
const TYPE_TINT: Record<string, { bg: string; fg: string }> = {
  full_time: { bg: '#EFF6FF', fg: C.primary },
  part_time: { bg: '#FFF7ED', fg: '#C2410C' },
  contract: { bg: '#FAF5FF', fg: '#7E22CE' },
  intern: { bg: '#F0FDFA', fg: '#0F766E' },
};
const GENDERS = ['male', 'female', 'other'];
const WORK_DAYS = [5, 6, 7];
const BANKS = [
  'State Bank of India',
  'HDFC Bank',
  'ICICI Bank',
  'Axis Bank',
  'Kotak Mahindra Bank',
  'Punjab National Bank',
  'Bank of Baroda',
  'Canara Bank',
  'Union Bank of India',
  'Bank of India',
  'IndusInd Bank',
  'Yes Bank',
  'IDBI Bank',
  'Indian Bank',
  'Central Bank of India',
  'Indian Overseas Bank',
  'UCO Bank',
  'Bank of Maharashtra',
  'Punjab & Sind Bank',
  'Federal Bank',
  'IDFC FIRST Bank',
  'South Indian Bank',
  'Karnataka Bank',
  'RBL Bank',
  'Bandhan Bank',
  'AU Small Finance Bank',
  'Equitas Small Finance Bank',
  'Ujjivan Small Finance Bank',
  'Jammu & Kashmir Bank',
  'City Union Bank',
  'Karur Vysya Bank',
  'Tamilnad Mercantile Bank',
  'DCB Bank',
  'IDBI Bank',
  'India Post Payments Bank',
  'Paytm Payments Bank',
  'Airtel Payments Bank',
  'Standard Chartered Bank',
  'HSBC',
  'Citibank',
  'Deutsche Bank',
  'DBS Bank India',
];
const BANK_OTHER = 'Other';
// Label with a leading icon, a red * when compulsory, and "(Optional)" otherwise.
function FieldLabel({
  icon: Icon,
  text,
  required,
  optional,
}: {
  icon: React.ComponentType<{ size?: number; color?: string }>;
  text: string;
  required?: boolean;
  optional?: boolean;
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginBottom: 5,
      }}
    >
      <Icon size={14} color={C.textMuted} />
      <Text style={[styles.fieldLabel, { marginBottom: 0, flexShrink: 1 }]}>
        {text}
        {required && <Text style={{ color: C.danger }}> *</Text>}
        {optional && (
          <Text style={{ color: C.textMuted, textTransform: 'none' }}>
            {' '}
            (Optional)
          </Text>
        )}
      </Text>
    </View>
  );
}

// Icon per form field (used by F()). Fields with a default value get no "(Optional)".
const FIELD_ICONS: Record<string, React.ComponentType<any>> = {
  firstName: User,
  lastName: User,
  email: Mail,
  designation: Briefcase,
  defaultPassword: KeyRound,
  biometricUserId: Fingerprint,
  customShiftBreak: Timer,
  customShiftOtAfter: Timer,
  geofenceLat: MapPin,
  geofenceLng: MapPin,
  geofenceRadiusMeters: Map,
  monthlySalary: IndianRupee,
  pfNumber: Hash,
  uanNumber: Hash,
  esicNumber: Hash,
  address: Building,
  permanentAddress: Building2,
  panNumber: IdCard,
  aadharNumber: IdCard,
  fatherName: User,
  motherName: User,
  qualification: GraduationCap,
  totalExperience: Briefcase,
  previousCompany: Building2,
  accountHolderName: UserCheck,
  bankAccountNumber: CreditCard,
  ifscCode: Landmark,
};
const NO_OPTIONAL_MARK = new Set([
  'customShiftBreak',
  'customShiftOtAfter',
  'geofenceRadiusMeters',
]);

// 0=Sun … 6=Sat (same numbering the backend stores in customWorkDays)
const WEEK_DAYS = [
  { day: 1, label: 'Mon' },
  { day: 2, label: 'Tue' },
  { day: 3, label: 'Wed' },
  { day: 4, label: 'Thu' },
  { day: 5, label: 'Fri' },
  { day: 6, label: 'Sat' },
  { day: 0, label: 'Sun' },
];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const STATUSES = ['active', 'inactive', 'on_leave', 'terminated', 'exited'];

const EMPTY_FORM = {
  // Tab 1 Basic Info
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  designation: '',
  joinDate: '',
  gender: '',
  department: '',
  employmentType: 'full_time',
  status: 'active',
  defaultPassword: '',
  // Tab 2 Attendance
  workDaysPerWeek: 5,
  workScheduleType: 'standard',
  customWorkDays: [] as number[],
  isCustomShift: false,
  customShiftStart: '09:00',
  customShiftEnd: '18:00',
  customShiftBreak: '30',
  customShiftOtAfter: '9',
  enableOvertime: false,
  otRate: '',
  biometricUserId: '',
  shift: '',
  // Mobile geofenced attendance
  geofenceAttendanceEnabled: false,
  geofenceMode: 'specific',
  geofenceLat: '',
  geofenceLng: '',
  geofenceRadiusMeters: '200',
  // Tab 3 Salary
  monthlySalary: '',
  pfEnabled: false,
  pfNumber: '',
  uanNumber: '',
  esicNumber: '',
  // Tab 4 Other Info
  dateOfBirth: '',
  emergencyContact: '',
  address: '',
  permanentAddress: '',
  permanentCity: '',
  permanentState: '',
  permanentPincode: '',
  city: '',
  state: '',
  pincode: '',
  panNumber: '',
  aadharNumber: '',
  accountHolderName: '',
  bankAccountNumber: '',
  ifscCode: '',
  bankName: '',
  bankOther: false,
  // Personal Details
  fatherName: '',
  motherName: '',
  spouseName: '',
  marriageAnniversary: '',
  role: 'employee',
  headOfDepartment: '',
  maritalStatus: '',
  bloodGroup: '',
  nationality: 'Indian',
  religion: '',
  personalEmail: '',
  alternatePhone: '',
  // Professional Background
  qualification: '',
  totalExperience: '',
  previousCompany: '',
};

const TABS = ['Basic Info', 'Attendance', 'Salary', 'Other Info'];

type TxType = 'allowance' | 'bonus' | 'penalty' | 'overtime';
const TX_CONFIG: Record<
  TxType,
  {
    title: string;
    color: string;
    remarkLabel: string;
    placeholder: string;
    button: string;
  }
> = {
  allowance: {
    title: 'Allowance',
    color: C.primary,
    remarkLabel: 'Remark (TA, DA, Incentive, etc.) *',
    placeholder: 'e.g. Travel allowance, Phone allowance',
    button: 'Add Allowance',
  },
  bonus: {
    title: 'Bonus',
    color: '#A855F7',
    remarkLabel: 'Remark (Diwali, Performance, etc.) *',
    placeholder: 'e.g. Diwali bonus, Performance bonus',
    button: 'Add Bonus',
  },
  penalty: {
    title: 'Penalty',
    color: C.danger,
    remarkLabel: 'Reason *',
    placeholder: 'e.g. Late coming, misconduct',
    button: 'Add Penalty',
  },
  overtime: {
    title: 'Overtime',
    color: '#F59E0B',
    remarkLabel: 'Remark *',
    placeholder: 'e.g. Project deadline',
    button: 'Add Overtime',
  },
};
const isTxType = (k: string | null): k is TxType => !!k && k in TX_CONFIG;

export default function EmployeesScreen() {
  const { user: authUser } = useAuth();
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState<any[]>([]);
  const [placeBusy, setPlaceBusy] = useState(false);
  // Accepts a Google Maps link / "lat,lng" (exact) or a place name / address (Google search through our server).
  const findPlace = async () => {
    const q = placeQuery.trim();
    if (!q) return;
    const m =
      q.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
      q.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ||
      q.match(/^(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)$/);
    if (m) {
      setForm(p => ({ ...p, geofenceLat: m[1], geofenceLng: m[2] }));
      setPlaceResults([]);
      setFormDirty(true);
      return;
    }
    setPlaceBusy(true);
    try {
      const res: any = await trackingAPI.findPlaces(q);
      const list = res?.data;
      setPlaceResults(Array.isArray(list) ? list : []);
      if (!Array.isArray(list) || list.length === 0)
        Alert.alert('Not found', 'No matching place. Try a fuller address.');
    } catch {
      setPlaceResults([]);
      Alert.alert('Error', 'Could not search. Check your connection.');
    } finally {
      setPlaceBusy(false);
    }
  };
  type DocKey = 'aadhaarDoc' | 'panDoc' | 'resumeDoc';
  const [docFiles, setDocFiles] = useState<
    Partial<Record<DocKey, { uri: string; type: string; name: string }>>
  >({});
  const pickDoc = async (key: DocKey) => {
    try {
      const f = await DocumentPicker.pickSingle({
        type: [docTypes.pdf, docTypes.images],
        copyTo: 'cachesDirectory',
        mode: 'import',
      });
      if ((f.size || 0) > 5 * 1024 * 1024) {
        Alert.alert('Too large', 'File must be 5 MB or smaller.');
        return;
      }
      setDocFiles(p => ({
        ...p,
        [key]: {
          uri: f.fileCopyUri || f.uri,
          type: f.type || 'application/pdf',
          name: f.name || `${key}.pdf`,
        },
      }));
      setFormDirty(true);
    } catch (e: any) {
      if (!DocumentPicker.isCancel(e)) Alert.alert('Error', e.message);
    }
  };
  const canAssignRole =
    authUser?.role === 'super_admin' || authUser?.role === 'hr_manager';
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [filtered, setFiltered] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sortKey, setSortKey] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // Three-dot menu on a table row: holds the employee it was opened for
  const [rowMenu, setRowMenu] = useState<any>(null);
  const [idPrint, setIdPrint] = useState<any[] | null>(null);
  // Phone table: employees whose row is expanded to show every detail
  const [expanded, setExpanded] = useState<string[]>([]);
  const toggleExpand = (id: string) => {
    setExpanded(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id],
    );
  };
  const [importing, setImporting] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [departments, setDepartments] = useState<any[]>([]);
  const [shifts, setShifts] = useState<any[]>([]);
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [form, setForm] = useState<typeof EMPTY_FORM>({ ...EMPTY_FORM });
  const [activeTab, setActiveTab] = useState(0);
  const [avatarUri, setAvatarUri] = useState<string | null>(null);
  const [avatarAsset, setAvatarAsset] = useState<{
    uri: string;
    type: string;
    fileName: string;
  } | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [detailEmp, setDetailEmp] = useState<Employee | null>(null);
  const [actionModal, setActionModal] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);
  useEffect(() => {
    if (!detailEmp) setShowMore(false);
  }, [detailEmp]);
  const [actionForm, setActionForm] = useState<Record<string, any>>({});
  const [actionLoading, setActionLoading] = useState(false);
  const [actionRecords, setActionRecords] = useState<any[]>([]);
  const [actionRecordsLoading, setActionRecordsLoading] = useState(false);
  const [sameAddress, setSameAddress] = useState(true);
  const [offer, setOffer] = useState<OfferLetterChoice | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [attSummary, setAttSummary] = useState<Record<string, number>>({});

  const load = useCallback(async () => {
    try {
      const now = new Date();
      const [res, att] = await Promise.all([
        employeeAPI.getAll(),
        attendanceAPI
          .getSummary({
            month: String(now.getMonth() + 1),
            year: String(now.getFullYear()),
          })
          .catch(() => null),
      ]);
      const data: Employee[] = res.data || [];
      setEmployees(data);
      setFiltered(data);
      const m: Record<string, number> = {};
      for (const r of (att as any)?.data || []) m[r._id] = r.count;
      setAttSummary(m);
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMeta = useCallback(async () => {
    try {
      const [deptRes, shiftRes] = await Promise.all([
        departmentAPI.getAll(),
        shiftAPI.getAll(),
      ]);
      setDepartments(deptRes.data || []);
      setShifts(shiftRes.data || []);
    } catch {}
  }, []);

  useEffect(() => {
    load();
    loadMeta();
  }, [load, loadMeta]);

  useEffect(() => {
    let list = employees;
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(
        e =>
          `${e.firstName} ${e.lastName}`.toLowerCase().includes(q) ||
          e.employeeId?.toLowerCase().includes(q) ||
          e.email?.toLowerCase().includes(q),
      );
    }
    if (statusFilter) list = list.filter(e => e.status === statusFilter);
    if (sortKey) {
      const nm = (e: Employee) => `${e.firstName} ${e.lastName}`.toLowerCase();
      list = [...list].sort((a, b) =>
        sortKey === 'name'
          ? nm(a).localeCompare(nm(b))
          : sortKey === 'name_desc'
          ? nm(b).localeCompare(nm(a))
          : String(a.employeeId || '').localeCompare(
              String(b.employeeId || ''),
              undefined,
              { numeric: true },
            ),
      );
    }
    setFiltered(list);
  }, [search, statusFilter, sortKey, employees]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const pickPhoto = () => {
    const handleAsset = (r: any) => {
      const asset = r.assets?.[0];
      if (!asset?.uri) return;
      setAvatarUri(asset.uri);
      setAvatarAsset({
        uri: asset.uri,
        type: asset.type || 'image/jpeg',
        fileName: asset.fileName || `avatar_${Date.now()}.jpg`,
      });
      setFormDirty(true);
    };
    Alert.alert('Update Photo', 'Choose source', [
      {
        text: 'Camera',
        onPress: () =>
          launchCamera(
            { mediaType: 'photo', quality: 0.8, includeBase64: false },
            handleAsset,
          ),
      },
      {
        text: 'Gallery',
        onPress: () =>
          launchImageLibrary(
            { mediaType: 'photo', quality: 0.8, includeBase64: false },
            handleAsset,
          ),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const openCreate = () => {
    setEditingEmp(null);
    setForm({ ...EMPTY_FORM });
    setDocFiles({});
    setAvatarUri(null);
    setAvatarAsset(null);
    setFormDirty(false);
    setFormErrors({});
    setSameAddress(true);
    setOffer(null);
    setActiveTab(0);
    setShowForm(true);
  };

  const openEdit = (emp: Employee) => {
    setEditingEmp(emp);
    setDocFiles({});
    setForm({
      firstName: emp.firstName || '',
      lastName: emp.lastName || '',
      email: emp.email || '',
      phone: (emp as any).phone || '',
      designation: emp.designation || '',
      joinDate: (emp as any).joinDate
        ? String((emp as any).joinDate).split('T')[0]
        : (emp as any).joiningDate
        ? String((emp as any).joiningDate).split('T')[0]
        : '',
      gender: (emp as any).gender || '',
      department:
        typeof emp.department === 'object'
          ? (emp.department as any)?._id
          : emp.department || '',
      employmentType: emp.employmentType || 'full_time',
      status: emp.status || 'active',
      defaultPassword: '',
      workDaysPerWeek: (emp as any).workDaysPerWeek || 5,
      workScheduleType:
        (emp as any).workScheduleType === 'custom' ? 'custom' : 'standard',
      customWorkDays: ((emp as any).customWorkDays || []) as number[],
      isCustomShift: (emp as any).isCustomShift === true,
      customShiftStart: (emp as any).customShift?.startTime || '09:00',
      customShiftEnd: (emp as any).customShift?.endTime || '18:00',
      customShiftBreak: String((emp as any).customShift?.breakMinutes ?? 30),
      customShiftOtAfter: String((emp as any).customShift?.otAfterHours ?? 9),
      enableOvertime: !!(emp as any).otEnabled,
      otRate: String((emp as any).otRate ?? ''),
      biometricUserId: (emp as any).biometricUserId || '',
      shift: (emp as any).shift || '',
      geofenceAttendanceEnabled:
        (emp as any).geofenceAttendanceEnabled === true,
      geofenceMode: (emp as any).geofenceMode === 'any' ? 'any' : 'specific',
      geofenceLat:
        (emp as any).geofenceLat != null
          ? String((emp as any).geofenceLat)
          : '',
      geofenceLng:
        (emp as any).geofenceLng != null
          ? String((emp as any).geofenceLng)
          : '',
      geofenceRadiusMeters: String((emp as any).geofenceRadiusMeters || 200),
      monthlySalary: String(
        (emp as any).monthlySalary || (emp as any).salary || '',
      ),
      pfEnabled: !!(emp as any).pfEnabled,
      pfNumber: (emp as any).pfNumber || '',
      uanNumber: (emp as any).uanNumber || '',
      esicNumber: (emp as any).esicNumber || '',
      dateOfBirth: (emp as any).dateOfBirth
        ? (emp as any).dateOfBirth.split('T')[0]
        : '',
      emergencyContact: (emp as any).emergencyContact || '',
      address: (emp as any).address || '',
      panNumber: (emp as any).panNumber || '',
      aadharNumber: (emp as any).aadharNumber || '',
      permanentAddress: (emp as any).permanentAddress || '',
      permanentCity: (emp as any).permanentCity || '',
      permanentState: (emp as any).permanentState || '',
      permanentPincode: (emp as any).permanentPincode || '',
      city: (emp as any).city || '',
      state: (emp as any).state || '',
      pincode: (emp as any).pincode || '',
      accountHolderName: (emp as any).accountHolderName || '',
      bankAccountNumber: (emp as any).bankAccount || '',
      ifscCode: (emp as any).ifscCode || '',
      bankName: (emp as any).bankName || '',
      bankOther: false,
      fatherName: (emp as any).fatherName || '',
      motherName: (emp as any).motherName || '',
      spouseName: (emp as any).spouseName || '',
      marriageAnniversary: (emp as any).marriageAnniversary
        ? String((emp as any).marriageAnniversary).split('T')[0]
        : '',
      role: 'employee',
      headOfDepartment: '',
      maritalStatus: (emp as any).maritalStatus || '',
      bloodGroup: (emp as any).bloodGroup || '',
      nationality: (emp as any).nationality || 'Indian',
      religion: (emp as any).religion || '',
      personalEmail: (emp as any).personalEmail || '',
      alternatePhone: (emp as any).alternatePhone || '',
      qualification: (emp as any).qualification || '',
      totalExperience: (emp as any).totalExperience || '',
      previousCompany: (emp as any).previousCompany || '',
    });
    setAvatarUri((emp as any).avatar || null);
    setAvatarAsset(null);
    setFormDirty(false);
    setFormErrors({});
    const pa = (emp as any).permanentAddress;
    setSameAddress(
      !pa ||
        (pa === (emp as any).address &&
          ((emp as any).permanentPincode || (emp as any).pincode) ===
            (emp as any).pincode),
    );
    setActiveTab(0);
    setShowForm(true);
  };

  const validateForm = (): boolean => {
    const errors: Record<string, string> = {};
    if (!form.firstName.trim()) errors.firstName = 'First name is required';
    if (!form.lastName.trim()) errors.lastName = 'Last name is required';
    if (!form.designation.trim())
      errors.designation = 'Designation is required';
    if (!form.joinDate) errors.joinDate = 'Joining date is required';
    if (!form.email.trim()) errors.email = 'Email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email))
      errors.email = 'Enter a valid email address';
    if (form.pfEnabled && !form.pfNumber.trim())
      errors.pfNumber = 'PF number is required when PF deduction is on';
    if (!editingEmp && !form.monthlySalary)
      errors.monthlySalary = 'Monthly salary is required';
    if (form.geofenceAttendanceEnabled && form.geofenceMode === 'specific') {
      if (form.geofenceLat.trim() === '' || isNaN(Number(form.geofenceLat)))
        errors.geofenceLat = 'Enter a valid latitude';
      if (form.geofenceLng.trim() === '' || isNaN(Number(form.geofenceLng)))
        errors.geofenceLng = 'Enter a valid longitude';
    }
    if (
      !editingEmp &&
      form.role === 'department_head' &&
      !form.headOfDepartment
    )
      errors.headOfDepartment = 'Select the department this person heads';
    if (form.workScheduleType === 'custom' && form.customWorkDays.length === 0)
      errors.customWorkDays = 'Select at least one working day';
    if (form.isCustomShift) {
      if (!HHMM.test(form.customShiftStart) || !HHMM.test(form.customShiftEnd))
        errors.customShift = 'Set a valid start and end time';
      else if (form.customShiftStart === form.customShiftEnd)
        errors.customShift = 'Start and end time cannot be the same';
    }
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) {
      const tab1Fields = [
        'firstName',
        'lastName',
        'email',
        'designation',
        'joinDate',
        'headOfDepartment',
      ];
      const tab3Fields = ['monthlySalary', 'pfNumber'];
      const tab2Fields = [
        'geofenceLat',
        'geofenceLng',
        'customWorkDays',
        'customShift',
      ];
      const firstErr = Object.keys(errors)[0];
      if (tab1Fields.includes(firstErr)) setActiveTab(0);
      else if (tab2Fields.includes(firstErr)) setActiveTab(1);
      else if (tab3Fields.includes(firstErr)) setActiveTab(2);
      return false;
    }
    return true;
  };

  const useMyLocation = async () => {
    try {
      if (Platform.OS === 'android') {
        const g = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        );
        if (g !== PermissionsAndroid.RESULTS.GRANTED) {
          Alert.alert(
            'Location permission needed',
            'Allow location access to use your current position.',
          );
          return;
        }
      }
      const pos = await getCurrentPosition();
      setForm(f => ({
        ...f,
        geofenceLat: pos.latitude.toFixed(6),
        geofenceLng: pos.longitude.toFixed(6),
      }));
      setFormDirty(true);
    } catch (e: any) {
      Alert.alert(
        'Location unavailable',
        e?.message || 'Could not get your location',
      );
    }
  };

  const handleSave = async () => {
    if (!validateForm()) return;
    setSaving(true);
    try {
      const body: any = {
        ...form,
        ...(sameAddress
          ? {
              permanentAddress: form.address,
              permanentCity: form.city,
              permanentState: form.state,
              permanentPincode: form.pincode,
            }
          : {}),
        monthlySalary: form.monthlySalary
          ? parseFloat(form.monthlySalary)
          : undefined,
        otRate: form.otRate ? parseFloat(form.otRate) : undefined,
        workDaysPerWeek:
          form.workScheduleType === 'custom'
            ? form.customWorkDays.length
            : form.workDaysPerWeek,
        workScheduleType: form.workScheduleType,
        customWorkDays:
          form.workScheduleType === 'custom' ? form.customWorkDays : [],
        isCustomShift: form.isCustomShift,
        shift: form.isCustomShift ? undefined : form.shift || undefined,
        customShift: form.isCustomShift
          ? {
              startTime: form.customShiftStart,
              endTime: form.customShiftEnd,
              breakMinutes: Number(form.customShiftBreak) || 30,
              otAfterHours: Number(form.customShiftOtAfter) || 9,
            }
          : undefined,
        geofenceLat:
          form.geofenceLat.trim() === '' ? undefined : Number(form.geofenceLat),
        geofenceLng:
          form.geofenceLng.trim() === '' ? undefined : Number(form.geofenceLng),
        geofenceRadiusMeters: Number(form.geofenceRadiusMeters) || 200,
        salary: form.monthlySalary ? parseFloat(form.monthlySalary) : undefined,
      };
      // The form's field names differ from what the server stores.
      body.bankAccount = form.bankAccountNumber.trim() || undefined;
      body.otEnabled = form.enableOvertime;
      if (!editingEmp && form.defaultPassword) body.password = form.defaultPassword;
      delete body.bankAccountNumber;
      delete body.enableOvertime;
      delete body.defaultPassword;
      let savedId: string;
      if (editingEmp) {
        await employeeAPI.update(editingEmp._id, body);
        savedId = editingEmp._id;
        await load();
      } else {
        const res = await employeeAPI.create(body);
        savedId = res.data?._id;
        setEmployees(prev => [res.data, ...prev]);
      }
      if (avatarAsset && savedId) {
        try {
          await employeeAPI.uploadAvatar(
            savedId,
            avatarAsset.uri,
            avatarAsset.type,
            avatarAsset.fileName,
          );
          await load();
        } catch {
          Alert.alert(
            'Photo',
            'Employee saved but photo upload failed. You can retry later.',
          );
        }
      }
      if (savedId && Object.keys(docFiles).length > 0) {
        try {
          await employeeAPI.uploadDocuments(savedId, docFiles);
        } catch (e: any) {
          Alert.alert(
            'Documents',
            `Employee saved but the documents could not be uploaded (${e.message}). You can retry by editing the employee.`,
          );
        }
      }
      // The employee is already saved, so a problem with the letter is only reported.
      if (!editingEmp && savedId && offer) {
        try {
          const r: any = await offerLetterAPI.issue(offer.templateId, {
            employeeId: savedId,
            save: true,
            send: offer.send,
          });
          Alert.alert(
            'Offer letter',
            `Employee added. Offer letter saved.${sentSummary(r.data.sent)}`,
          );
        } catch (e: any) {
          Alert.alert(
            'Offer letter',
            `Employee added, but the offer letter was not made: ${e.message}. You can issue it from Letters.`,
          );
        }
      }
      setFormDirty(false);
      setShowForm(false);
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (emp: Employee) => {
    Alert.alert(
      'Delete Employee',
      `Remove ${emp.firstName} ${emp.lastName}? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await employeeAPI.delete(emp._id);
              setEmployees(prev => prev.filter(e => e._id !== emp._id));
            } catch (e: any) {
              Alert.alert('Error', e.message);
            }
          },
        },
      ],
    );
  };

  const openAction = async (action: string) => {
    if (!detailEmp) return;
    if (action === 'resetFace') {
      const emp = detailEmp;
      Alert.alert(
        'Reset face?',
        `This removes ${emp.firstName}'s enrolled face. They must enroll again before they can check in from the app.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Reset',
            style: 'destructive',
            onPress: async () => {
              try {
                await employeeAPI.resetFace(emp._id);
                Alert.alert(
                  'Face reset',
                  `${emp.firstName} can now enroll a new face from their app.`,
                );
              } catch (e: any) {
                Alert.alert(
                  'Could not reset face',
                  e.message || 'Please try again',
                );
              }
            },
          },
        ],
      );
      return;
    }
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    const month = now.getMonth() + 1;
    const year = now.getFullYear();
    setActionForm({ date: todayStr, month: String(month), year: String(year) });
    setActionRecords([]);
    setActionModal(action);

    if (
      action === 'attendance' ||
      action === 'payroll' ||
      action === 'leaves'
    ) {
      setActionRecordsLoading(true);
      try {
        if (action === 'attendance') {
          const res = await attendanceAPI.getAll({ employeeId: detailEmp._id });
          setActionRecords((res.data || []).slice(0, 10));
        } else if (action === 'payroll') {
          const res = await payrollAPI.getAll({ employee: detailEmp._id });
          setActionRecords((res.data || []).slice(0, 10));
        } else if (action === 'leaves') {
          const res = await leaveAPI.getAll({ employee: detailEmp._id });
          setActionRecords(res.data || []);
        }
      } catch {}
      setActionRecordsLoading(false);
    }
  };

  const submitAction = async () => {
    if (!detailEmp) return;
    setActionLoading(true);
    try {
      if (isTxType(actionModal)) {
        const cfg = TX_CONFIG[actionModal];
        const hours = parseFloat(actionForm.hours || '0');
        const amount = parseFloat(actionForm.amount || '0');
        if (actionModal === 'overtime' ? !(hours >= 0.5) : !(amount >= 1)) {
          Alert.alert(
            'Required field missing',
            actionModal === 'overtime'
              ? 'Please enter overtime hours (minimum 0.5).'
              : 'Please enter an amount.',
          );
          setActionLoading(false);
          return;
        }
        if (!(actionForm.remark || '').trim()) {
          Alert.alert(
            'Required field missing',
            `Please fill in: ${cfg.remarkLabel.replace(' *', '')}`,
          );
          setActionLoading(false);
          return;
        }
        const payload: any = {
          employee: detailEmp._id,
          type: actionModal,
          date: actionForm.date,
          remark: actionForm.remark.trim(),
        };
        if (actionModal === 'overtime') {
          payload.hours = hours;
          payload.amount = 0;
        } else {
          payload.amount = amount;
        }
        const res: any = await transactionAPI.create(payload);
        const detail =
          actionModal === 'overtime' ? `${hours} hrs` : `₹${amount}`;
        Alert.alert(
          `${cfg.title} added`,
          `${cfg.title} of ${detail} saved successfully.${
            res?.payrollUpdated
              ? " This month's payroll was updated automatically."
              : res?.payrollLocked
              ? " This month's payroll is already paid, so it will not change."
              : ''
          }`,
        );
      } else if (actionModal === 'loan' || actionModal === 'advance') {
        await loanAPI.create({
          employee: detailEmp._id,
          type: actionModal,
          amount: parseFloat(actionForm.amount || '0'),
          remainingBalance: parseFloat(actionForm.amount || '0'),
          monthlyEmi: parseFloat(actionForm.monthlyEmi || '0'),
          reason: actionForm.reason || '',
        });
        Alert.alert(
          'Success',
          `${actionModal === 'loan' ? 'Loan' : 'Advance'} added`,
        );
        await load();
      } else if (actionModal === 'salary') {
        const month = parseInt(actionForm.month || '1', 10);
        const year = parseInt(actionForm.year || '2025', 10);
        const res = await payrollAPI.process({
          employees: [detailEmp._id],
          month,
          year,
        });
        const payrollId = res.data?.[0]?._id || res.data?._id;
        if (payrollId) await payrollAPI.markPaid(payrollId);
        Alert.alert('Success', 'Salary processed and marked paid');
      } else if (actionModal === 'credentials') {
        if (!actionForm.password || actionForm.password.length < 6) {
          Alert.alert('Validation', 'Password must be at least 6 characters');
          setActionLoading(false);
          return;
        }
        await employeeAPI.resetPassword(detailEmp._id, actionForm.password);
        Alert.alert('Success', 'Password reset successfully');
      }
      setActionModal(null);
    } catch (e: any) {
      Alert.alert('Error', e.message);
    } finally {
      setActionLoading(false);
    }
  };

  const ACTION_ITEMS = [
    {
      key: 'attendance',
      label: 'Attendance Log',
      icon: ClipboardList,
      color: C.primary,
    },
    {
      key: 'payroll',
      label: 'Payment History',
      icon: Receipt,
      color: '#7C3AED',
    },
    { key: 'loan', label: 'Add Loan', icon: Landmark, color: C.warning },
    { key: 'advance', label: 'Add Advance', icon: Wallet, color: '#0891B2' },
    {
      key: 'allowance',
      label: 'Allowance',
      icon: TrendingUp,
      color: TX_CONFIG.allowance.color,
    },
    { key: 'bonus', label: 'Bonus', icon: Gift, color: TX_CONFIG.bonus.color },
    {
      key: 'penalty',
      label: 'Penalty',
      icon: AlertTriangle,
      color: TX_CONFIG.penalty.color,
    },
    {
      key: 'overtime',
      label: 'Overtime',
      icon: Timer,
      color: TX_CONFIG.overtime.color,
    },
    { key: 'salary', label: 'Pay Salary', icon: IndianRupee, color: '#059669' },
    {
      key: 'leaves',
      label: 'Leave Balance',
      icon: CalendarDays,
      color: '#DB2777',
    },
    {
      key: 'credentials',
      label: 'Credentials',
      icon: KeyRound,
      color: '#4F46E5',
    },
    // Only the super admin can wipe an employee's enrolled face
    ...(authUser?.role === 'super_admin'
      ? [
          {
            key: 'resetFace',
            label: 'Reset Face',
            icon: ScanFace,
            color: C.danger,
          },
        ]
      : []),
  ];

  const closeForm = () => {
    if (formDirty) {
      Alert.alert(
        'Unsaved Changes',
        'You have unsaved changes. Discard them?',
        [
          { text: 'Keep Editing', style: 'cancel' },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => setShowForm(false),
          },
        ],
      );
    } else {
      setShowForm(false);
    }
  };

  const F = (label: string, key: keyof typeof EMPTY_FORM, props: any = {}) => {
    const isRequired = label.includes('*');
    const err = formErrors[key];
    return (
      <View>
        <FieldLabel
          icon={FIELD_ICONS[key as string] || FileText}
          text={label.replace(' *', '')}
          required={isRequired}
          optional={!isRequired && !NO_OPTIONAL_MARK.has(key as string)}
        />
        <TextInput
          style={[
            styles.fieldInput,
            props.multiline && { minHeight: 70, textAlignVertical: 'top' },
            err ? { borderColor: C.danger } : {},
          ]}
          value={String(form[key] ?? '')}
          onChangeText={(v: string) => {
            setForm(p => ({ ...p, [key]: v }));
            setFormDirty(true);
            if (formErrors[key]) setFormErrors(p => ({ ...p, [key]: '' }));
          }}
          placeholderTextColor={C.textLight}
          {...props}
        />
        {!!err && <Text style={styles.fieldError}>{err}</Text>}
      </View>
    );
  };

  const Select = (
    label: string,
    key: keyof typeof EMPTY_FORM,
    options: { value: any; label: string }[],
  ) => (
    <View>
      <Text style={styles.fieldLabel}>{label}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, marginTop: 4 }}
      >
        {options.map(o => (
          <TouchableOpacity
            key={String(o.value)}
            style={[
              styles.selChip,
              form[key] === o.value && styles.selChipActive,
            ]}
            onPress={() => setForm(p => ({ ...p, [key]: o.value }))}
          >
            <Text
              style={[
                styles.selChipText,
                form[key] === o.value && { color: C.white },
              ]}
            >
              {o.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );

  const onPincode = async (v: string, prefix: '' | 'permanent') => {
    const pin = v.replace(/\D/g, '').slice(0, 6);
    const k = (f: string) =>
      prefix ? prefix + f[0].toUpperCase() + f.slice(1) : f;
    setForm(p => ({ ...p, [k('pincode')]: pin }));
    setFormDirty(true);
    if (pin.length === 6) {
      const hit = await lookupPincode(pin);
      if (hit)
        setForm(p => ({
          ...p,
          [k('city')]: hit.city,
          [k('state')]: hit.state,
        }));
    }
  };

  const AddressBlock = (prefix: '' | 'permanent') => {
    const k = (f: string) =>
      (prefix
        ? prefix + f[0].toUpperCase() + f.slice(1)
        : f) as keyof typeof EMPTY_FORM;
    return (
      <>
        <View>
          <Text style={styles.fieldLabel}>Pincode</Text>
          <TextInput
            style={styles.fieldInput}
            value={String(form[k('pincode')] ?? '')}
            onChangeText={v => onPincode(v, prefix)}
            placeholder="6-digit pincode (auto-fills city & state)"
            placeholderTextColor={C.textLight}
            keyboardType="number-pad"
            maxLength={6}
          />
        </View>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>City</Text>
            <TextInput
              style={styles.fieldInput}
              value={String(form[k('city')] ?? '')}
              onChangeText={v => {
                setForm(p => ({ ...p, [k('city')]: v }));
                setFormDirty(true);
              }}
              placeholder="City / District"
              placeholderTextColor={C.textLight}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>State</Text>
            <PickerField
              title="Select state"
              value={String(form[k('state')] ?? '')}
              options={INDIA_STATES}
              placeholder="State"
              onChange={v => {
                setForm(p => ({ ...p, [k('state')]: v }));
                setFormDirty(true);
              }}
            />
          </View>
        </View>
      </>
    );
  };

  const toggleSel = (id: string) =>
    setSelected(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));

  const bulkRun = (
    label: string,
    fn: (id: string) => Promise<any>,
    destructive = false,
  ) => {
    Alert.alert(
      `${label} ${selected.length} employee(s)?`,
      destructive ? 'This cannot be undone.' : '',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: label,
          style: destructive ? 'destructive' : 'default',
          onPress: async () => {
            setBulkBusy(true);
            let done = 0;
            for (const id of selected) {
              try {
                await fn(id);
                done++;
              } catch {}
            }
            setBulkBusy(false);
            Alert.alert(`${label}: ${done}/${selected.length} done`);
            setSelected([]);
            load();
          },
        },
      ],
    );
  };

  const now0 = new Date();
  const newHires = employees.filter(e => {
    const d = (e as any).joinDate || (e as any).joiningDate;
    if (!d) return false;
    const dt = new Date(d);
    return (
      dt.getMonth() === now0.getMonth() &&
      dt.getFullYear() === now0.getFullYear()
    );
  }).length;
  const cnt = (st: string) =>
    employees.filter(e => (e.status as string) === st).length;

  const { isTablet, maxContentWidth } = useResponsive();

  const getDeptName = (dept: any) => {
    if (!dept) return 'No department';
    if (typeof dept === 'string')
      return departments.find(d => d._id === dept)?.name || 'N/A';
    return dept.name;
  };

  const importRows = async (rows: Record<string, string>[]) => {
    const byLabel: Record<string, string> = {};
    IMPORT_COLS.forEach(c => (byLabel[c[1].toLowerCase()] = c[0]));
    const mapped = rows.map(r => {
      const o: Record<string, string> = {};
      Object.keys(r).forEach(k => {
        const key = byLabel[k.toLowerCase()];
        if (key) o[key] = r[k];
      });
      return o;
    });
    const valid = mapped.filter(o => IMPORT_REQUIRED.every(k => o[k]));
    const skipped = mapped.length - valid.length;
    if (!valid.length)
      return 'No valid rows. Required: First Name, Last Name, Email, Designation, Join Date.';
    const res: any = await employeeAPI.bulkImport(valid);
    load();
    const fails = (res.results || [])
      .filter((x: any) => x && x.success === false)
      .slice(0, 3);
    return `${res.imported ?? 0} imported, ${res.failed ?? 0} failed${
      skipped ? `, ${skipped} skipped (missing required fields)` : ''
    }${
      fails.length
        ? `\n\n${fails.map((x: any) => x.error || x.message || '').join('\n')}`
        : ''
    }`;
  };

  const runImport = async () => {
    setMenuOpen(false);
    setImporting(true);
    try {
      const rows = await pickSheet();
      if (!rows) return;
      if (!rows.length) return Alert.alert('Import', 'File is empty');
      const msg = await importRows(rows);
      if (msg) Alert.alert('Import', msg);
    } catch (e: any) {
      Alert.alert('Import failed', e?.message || 'Could not import file');
    } finally {
      setImporting(false);
    }
  };

  const exportCols = [
    { header: 'Emp ID', value: (e: any) => e.employeeId },
    {
      header: 'Name',
      value: (e: any) => `${e.firstName} ${e.lastName}`,
    },
    { header: 'Department', value: (e: any) => e.department?.name },
    { header: 'Designation', value: (e: any) => e.designation },
    { header: 'Phone', value: (e: any) => e.phone },
    { header: 'Email', value: (e: any) => e.email },
    {
      header: 'Salary',
      value: (e: any) => e.salary ?? e.monthlySalary ?? 0,
    },
    { header: 'Loan Balance', value: (e: any) => e.loanBalance ?? 0 },
    { header: 'Status', value: (e: any) => e.status },
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View
        style={[
          styles.header,
          isTablet && {
            maxWidth: maxContentWidth,
            width: '100%',
            alignSelf: 'center',
          },
        ]}
      >
        <View style={styles.headerLeft}>
          <Users size={20} color={C.primary} />
          <Text style={styles.headerTitle}>Employees</Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <HeaderIconBtn
            label="Search"
            icon={<Search size={22} color={C.black} />}
            dot={!!search}
            onPress={() => setSearchOpen(true)}
          />
          <HeaderIconBtn
            label="Filter and sort"
            icon={<SlidersHorizontal size={22} color={C.black} />}
            dot={!!statusFilter || !!sortKey}
            onPress={() => setFilterOpen(true)}
          />
          <HeaderIconBtn
            label="More actions"
            icon={<Ellipsis size={22} color={C.black} />}
            dot={selectMode}
            onPress={() => setMenuOpen(true)}
          />
          <TouchableOpacity
            style={styles.addBtn}
            onPress={openCreate}
            accessibilityLabel="Add"
            hitSlop={8}
          >
            <Plus size={24} color={C.primary} />
          </TouchableOpacity>
        </View>
      </View>

      {selectMode && (
        <View style={styles.bulkBar}>
          <Text style={styles.bulkText}>{selected.length} selected</Text>
          <TouchableOpacity
            onPress={() =>
              setSelected(
                selected.length === filtered.length
                  ? []
                  : filtered.map(e => e._id),
              )
            }
          >
            <Text style={styles.bulkLink}>
              {selected.length === filtered.length ? 'Clear' : 'All'}
            </Text>
          </TouchableOpacity>
          {selected.length > 0 && !bulkBusy && (
            <>
              <TouchableOpacity
                style={[styles.bulkBtn, { backgroundColor: C.primary }]}
                onPress={() =>
                  setIdPrint(employees.filter(e => selected.includes(e._id)))
                }
              >
                <Text style={styles.bulkBtnText}>ID cards</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.bulkBtn, { backgroundColor: C.success }]}
                onPress={() =>
                  bulkRun('Activate', id =>
                    employeeAPI.update(id, { status: 'active' }),
                  )
                }
              >
                <Text style={styles.bulkBtnText}>Active</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.bulkBtn, { backgroundColor: '#6B7280' }]}
                onPress={() =>
                  bulkRun('Deactivate', id =>
                    employeeAPI.update(id, { status: 'inactive' }),
                  )
                }
              >
                <Text style={styles.bulkBtnText}>Inactive</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.bulkBtn, { backgroundColor: C.danger }]}
                onPress={() =>
                  bulkRun('Terminate', id => employeeAPI.delete(id), true)
                }
              >
                <Text style={styles.bulkBtnText}>Terminate</Text>
              </TouchableOpacity>
            </>
          )}
          {bulkBusy && <ActivityIndicator color={C.primary} />}
        </View>
      )}

      <Modal
        visible={!!rowMenu}
        transparent
        animationType="fade"
        onRequestClose={() => setRowMenu(null)}
      >
        <TouchableOpacity
          style={styles.rowMenuOverlay}
          activeOpacity={1}
          onPress={() => setRowMenu(null)}
        >
          <View style={styles.menuSheet}>
            {rowMenu && (
              <Text style={styles.rowMenuTitle} numberOfLines={1}>
                {rowMenu.firstName} {rowMenu.lastName}
              </Text>
            )}
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                const emp = rowMenu;
                setRowMenu(null);
                if (emp) openEdit(emp);
              }}
            >
              <Edit2 size={18} color={C.primary} />
              <Text style={styles.menuText}>Edit</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                const emp = rowMenu;
                setRowMenu(null);
                if (emp) setIdPrint([emp]);
              }}
            >
              <IdCard size={18} color={C.primary} />
              <Text style={styles.menuText}>Print ID card</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.menuItem}
              onPress={() => {
                const emp = rowMenu;
                setRowMenu(null);
                if (emp) handleDelete(emp);
              }}
            >
              <Trash2 size={18} color={C.danger} />
              <Text style={[styles.menuText, { color: C.danger }]}>Delete</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal
        visible={menuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuOpen(false)}
      >
        <TouchableOpacity
          style={styles.menuOverlay}
          activeOpacity={1}
          onPress={() => setMenuOpen(false)}
        >
          <View style={styles.menuSheet}>
            {[
              {
                icon: CheckSquare,
                label: selectMode ? 'Done selecting' : 'Select employees',
                onPress: () => {
                  setSelectMode(v => !v);
                  setSelected([]);
                  setMenuOpen(false);
                },
              },
              {
                icon: Upload,
                label: 'Import from Excel / CSV',
                onPress: runImport,
              },
              {
                icon: FileText,
                label: 'Download sample file',
                onPress: () => {
                  setMenuOpen(false);
                  shareTemplate(
                    'employees',
                    IMPORT_COLS.map(c => c[1]),
                    IMPORT_COLS.map(c => c[2]),
                  );
                },
              },
              {
                icon: Download,
                label: 'Export employees',
                onPress: () => {
                  setMenuOpen(false);
                  chooseExport('employees', exportCols, filtered);
                },
              },
            ].map(item => (
              <TouchableOpacity
                key={item.label}
                style={styles.menuItem}
                onPress={item.onPress}
                disabled={importing}
              >
                <item.icon size={18} color={C.black} />
                <Text style={styles.menuText}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      <PrintIdCardModal employees={idPrint} onClose={() => setIdPrint(null)} />

      <SearchModal
        visible={searchOpen}
        onClose={() => setSearchOpen(false)}
        value={search}
        onChange={setSearch}
        placeholder="Search by name, ID or email…"
        items={employees.map(e => ({
          key: e._id,
          title: `${e.firstName} ${e.lastName}`.trim(),
          subtitle: [e.employeeId, e.email].filter(Boolean).join(' · '),
        }))}
      />
      <FilterSortModal
        visible={filterOpen}
        onClose={() => setFilterOpen(false)}
        filterTitle="Status"
        filterOptions={[
          { key: '', label: 'All' },
          ...Object.keys(STATUS_CONFIG).map(k => ({ key: k, label: k })),
        ]}
        filterValue={statusFilter}
        onFilter={setStatusFilter}
        sortOptions={[
          { key: '', label: 'Employee ID' },
          { key: 'name', label: 'Name A–Z' },
          { key: 'name_desc', label: 'Name Z–A' },
        ]}
        sortValue={sortKey}
        onSort={setSortKey}
        onReset={() => {
          setStatusFilter('');
          setSortKey('');
        }}
      />

      {loading ? (
        <View style={styles.loader}>
          <ActivityIndicator size="large" color={C.primary} />
        </View>
      ) : (
        <FlatList
          key={isTablet ? 'tablet-table' : 'mobile-table'}
          data={filtered}
          keyExtractor={item => item._id}
          contentContainerStyle={[
            { padding: 16, paddingBottom: 32 },
            isTablet && {
              maxWidth: maxContentWidth,
              width: '100%',
              alignSelf: 'center',
            },
          ]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={C.primary}
            />
          }
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <>
              <View style={dashStatRow}>
                <DashStatCard
                  index={0}
                  label="Total"
                  value={employees.length}
                  icon={Users}
                  color={C.primary}
                />
                <DashStatCard
                  index={1}
                  label="Active"
                  value={cnt('active')}
                  icon={UserCheck}
                  color={C.success}
                />
                <DashStatCard
                  index={2}
                  label="On Leave"
                  value={cnt('on_leave')}
                  icon={CalendarDays}
                  color={C.warning}
                />
                <DashStatCard
                  index={3}
                  label="New Hires"
                  value={newHires}
                  icon={UserPlus}
                  color="#A855F7"
                />
              </View>
              {(() => {
                const H = (
                  size: number | { width: number },
                  label: string,
                  right?: boolean,
                ) => (
                  <Text
                    key={label || 'act'}
                    numberOfLines={1}
                    style={[
                      styles.tHeadText,
                      typeof size === 'number' ? { flex: size } : size,
                      right && { textAlign: 'right' },
                    ]}
                  >
                    {label}
                  </Text>
                );
                return (
                  <View style={styles.tHead}>
                    {selectMode && <View style={{ width: 20 }} />}
                    {H(isTablet ? T_COLS_TABLET.emp : 1, 'Employee')}
                    {isTablet ? (
                      <>
                        {H(T_COLS_TABLET.desig, 'Designation')}
                        {H(T_COLS_TABLET.phone, 'Phone')}
                        {H(T_COLS_TABLET.salary, 'Salary')}
                        {H(T_COLS_TABLET.type, 'Type')}
                        {H(T_COLS_TABLET.status, 'Status')}
                      </>
                    ) : (
                      <>{H({ width: T_PHONE_W.status }, 'Status')}</>
                    )}
                    {H(
                      isTablet ? T_COLS_TABLET.act : { width: T_PHONE_W.act },
                      '',
                      true,
                    )}
                  </View>
                );
              })()}
            </>
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Users size={40} color="#D1D5DB" />
              <Text style={styles.emptyText}>No employees found</Text>
            </View>
          }
          ListFooterComponent={
            filtered.length ? <View style={styles.tFoot} /> : null
          }
          renderItem={({ item }) => {
            const statusColor = STATUS_COLOR[item.status] || '#9CA3AF';
            const T = TYPE_TINT[item.employmentType] || TYPE_TINT.full_time;
            const salary = (item as any).monthlySalary || item.salary || 0;
            const phone = (item as any).phone;
            const desig = item.designation || getDeptName(item.department);

            const statusBadge = (
              <View
                style={[
                  styles.statusBadge,
                  {
                    backgroundColor: statusColor + '1A',
                    borderColor: statusColor,
                    alignSelf: 'flex-start',
                    flexShrink: 0,
                  },
                ]}
              >
                <Text
                  style={[styles.statusText, { color: statusColor }]}
                  numberOfLines={1}
                >
                  {titleCase(item.status)}
                </Text>
              </View>
            );
            const typePill = (
              <View
                style={[
                  styles.typePill,
                  {
                    backgroundColor: T.bg,
                    borderColor: T.fg,
                    alignSelf: 'flex-start',
                    flexShrink: 0,
                    paddingHorizontal: isTablet ? 8 : 5,
                  },
                ]}
              >
                <Text
                  style={[styles.typePillText, { color: T.fg }]}
                  numberOfLines={1}
                >
                  {titleCase(item.employmentType)}
                </Text>
              </View>
            );
            const phoneEl = phone ? (
              <View style={styles.tIconText}>
                <Phone size={12} color="#475569" />
                <Text style={styles.tText} numberOfLines={1}>
                  {phone}
                </Text>
              </View>
            ) : null;
            const salaryEl = salary ? (
              <View style={styles.tIconText}>
                <IndianRupee size={12} color="#475569" />
                <Text style={styles.tText} numberOfLines={1}>
                  {Number(salary).toLocaleString()}/mo
                </Text>
              </View>
            ) : null;
            const actions = (
              <TouchableOpacity
                onPress={e => {
                  e.stopPropagation?.();
                  setRowMenu(item);
                }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={styles.tMoreBtn}
                accessibilityLabel="More actions"
              >
                <EllipsisVertical size={18} color="#475569" />
              </TouchableOpacity>
            );

            // Phone only: the arrow opens everything the tablet / desktop table shows in its columns.
            const isOpen = !isTablet && expanded.includes(item._id);
            const detail = (label: string, node: React.ReactNode) => (
              <View style={styles.tDetailItem}>
                <Text style={styles.tDetailLabel}>{label}</Text>
                {node}
              </View>
            );
            const panel = (
              <Reveal open={isOpen}>
                <View style={styles.tDetail}>
                  {detail(
                    'Employee ID',
                    <Text style={styles.tText}>{item.employeeId}</Text>,
                  )}
                  {!!desig &&
                    detail(
                      'Designation',
                      <Text style={styles.tText}>{desig}</Text>,
                    )}
                  {!!phone && detail('Phone', phoneEl)}
                  {!!salary && detail('Salary', salaryEl)}
                  {detail('Type', typePill)}
                  {detail('Status', statusBadge)}
                  {(item as any).loanBalance > 0 &&
                    detail(
                      'Loan balance',
                      <View style={[styles.loanBadge, { marginTop: 0 }]}>
                        <Text style={styles.loanBadgeText}>
                          ₹{Number((item as any).loanBalance).toLocaleString()}
                        </Text>
                      </View>,
                    )}
                </View>
              </Reveal>
            );

            return (
              <View>
                <TouchableOpacity
                  style={styles.tRow}
                  onPress={() =>
                    selectMode ? toggleSel(item._id) : setDetailEmp(item)
                  }
                  activeOpacity={0.85}
                >
                  {selectMode &&
                    (selected.includes(item._id) ? (
                      <CheckSquare size={20} color={C.primary} />
                    ) : (
                      <Square size={20} color={C.black} />
                    ))}

                  {/* Employee */}
                  <View
                    style={[
                      styles.tEmpCell,
                      isTablet ? { flex: T_COLS_TABLET.emp } : { flex: 1 },
                    ]}
                  >
                    {(item as any).avatar ? (
                      <Image
                        source={{ uri: (item as any).avatar }}
                        style={[
                          styles.avatarImg,
                          styles.tAvatar,
                          !isTablet && styles.tAvatarSm,
                          { borderColor: statusColor },
                        ]}
                      />
                    ) : (
                      <View
                        style={[
                          styles.avatar,
                          styles.tAvatar,
                          !isTablet && styles.tAvatarSm,
                          {
                            backgroundColor: C.primary,
                            borderColor: statusColor,
                          },
                        ]}
                      >
                        <Text style={[styles.avatarText, { fontSize: 12 }]}>
                          {item.firstName[0]}
                          {item.lastName[0]}
                        </Text>
                      </View>
                    )}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        style={[
                          styles.empName,
                          { fontSize: isTablet ? 14 : 13 },
                        ]}
                        numberOfLines={2}
                      >
                        {item.firstName} {item.lastName}
                      </Text>
                      {!!item.employeeId && (
                        <Text style={styles.empCode} numberOfLines={1}>
                          {item.employeeId}
                        </Text>
                      )}
                      {(item as any).loanBalance > 0 && (
                        <View style={styles.loanBadge}>
                          <Text style={styles.loanBadgeText}>
                            Loan: ₹
                            {((item as any).loanBalance / 1000).toFixed(1)}K
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>

                  {isTablet ? (
                    <>
                      <View style={{ flex: T_COLS_TABLET.desig }}>
                        <Text style={styles.tText} numberOfLines={2}>
                          {desig}
                        </Text>
                      </View>
                      <View style={{ flex: T_COLS_TABLET.phone }}>
                        {phoneEl}
                      </View>
                      <View style={{ flex: T_COLS_TABLET.salary }}>
                        {salaryEl}
                      </View>
                      <View
                        style={{
                          flex: T_COLS_TABLET.type,
                          alignItems: 'flex-start',
                        }}
                      >
                        {typePill}
                      </View>
                      <View
                        style={{
                          flex: T_COLS_TABLET.status,
                          alignItems: 'flex-start',
                        }}
                      >
                        {statusBadge}
                      </View>
                    </>
                  ) : (
                    <>
                      <View
                        style={{
                          width: T_PHONE_W.status,
                          gap: 6,
                          alignItems: 'flex-start',
                        }}
                      >
                        {statusBadge}
                      </View>
                    </>
                  )}

                  {isTablet ? (
                    <View
                      style={{
                        flex: T_COLS_TABLET.act,
                        alignItems: 'flex-end',
                      }}
                    >
                      {actions}
                    </View>
                  ) : (
                    <View
                      style={{
                        width: T_PHONE_W.act,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'flex-end',
                        gap: 8,
                      }}
                    >
                      {actions}
                      <TouchableOpacity
                        onPress={e => {
                          e.stopPropagation?.();
                          toggleExpand(item._id);
                        }}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityLabel={
                          isOpen ? 'Hide details' : 'Show details'
                        }
                      >
                        {isOpen ? (
                          <ChevronUp size={18} color={C.primary} />
                        ) : (
                          <ChevronDown size={18} color={C.primary} />
                        )}
                      </TouchableOpacity>
                    </View>
                  )}
                </TouchableOpacity>
                {panel}
              </View>
            );
          }}
        />
      )}

      {/* ── Employee Detail Modal (single modal, view-stack inside) ── */}
      <Modal
        visible={!!detailEmp}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (actionModal) {
            setActionModal(null);
          } else if (showMore) {
            setShowMore(false);
          } else {
            setDetailEmp(null);
          }
        }}
      >
        <View style={CENTER.overlay}>
          <View style={CENTER.card}>
            {detailEmp && (
              <SafeAreaView style={styles.safe} edges={[]}>
                {/* Header — changes based on current view */}
                <View style={styles.modalHeader}>
                  {actionModal ? (
                    <TouchableOpacity
                      onPress={() => setActionModal(null)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <X
                        size={18}
                        color={C.black}
                        style={{ transform: [{ rotate: '180deg' }] }}
                      />
                      <Text style={[styles.modalTitle, { fontSize: 16 }]}>
                        {ACTION_ITEMS.find(a => a.key === actionModal)?.label}
                      </Text>
                    </TouchableOpacity>
                  ) : showMore ? (
                    <TouchableOpacity
                      onPress={() => setShowMore(false)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <ArrowLeft size={20} color={C.black} />
                      <Text style={[styles.modalTitle, { fontSize: 16 }]}>
                        More Details
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity onPress={() => setDetailEmp(null)}>
                      <ArrowLeft size={22} color={C.black} />
                    </TouchableOpacity>
                  )}
                  {!actionModal && !showMore ? (
                    <TouchableOpacity onPress={() => setShowMore(true)}>
                      <FileText size={22} color={C.black} />
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      onPress={() => {
                        setActionModal(null);
                        setShowMore(false);
                        setDetailEmp(null);
                      }}
                    >
                      <X size={22} color={C.black} />
                    </TouchableOpacity>
                  )}
                </View>

                {/* ── MAIN DETAIL VIEW ── */}
                {!actionModal && !showMore && (
                  <ScrollView
                    contentContainerStyle={{ paddingBottom: 40 }}
                    showsVerticalScrollIndicator={false}
                  >
                    <View
                      style={{
                        borderBottomWidth: 2,
                        borderBottomColor: C.black,
                      }}
                    >
                      {(detailEmp as any).avatar ? (
                        <Image
                          source={{ uri: (detailEmp as any).avatar }}
                          style={{ width: '100%', height: 260 }}
                          resizeMode="cover"
                        />
                      ) : (
                        <View
                          style={{
                            width: '100%',
                            height: 260,
                            backgroundColor: C.primary,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Text
                            style={{
                              color: C.white,
                              fontSize: 64,
                              fontWeight: '400',
                            }}
                          >
                            {detailEmp.firstName[0]}
                            {detailEmp.lastName[0]}
                          </Text>
                        </View>
                      )}
                    </View>

                    <View style={{ padding: 16, gap: 14 }}>
                      <View>
                        <View
                          style={{
                            flexDirection: 'row',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 10,
                          }}
                        >
                          <Text
                            style={{
                              flex: 1,
                              fontSize: 22,
                              fontWeight: '400',
                              color: C.black,
                            }}
                            numberOfLines={2}
                          >
                            {detailEmp.firstName} {detailEmp.lastName}
                          </Text>
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: '400',
                              color: C.black,
                            }}
                          >
                            {detailEmp.employeeId}
                          </Text>
                        </View>
                        <Text
                          style={{
                            fontSize: 13,
                            color: C.textMuted,
                            marginTop: 2,
                          }}
                        >
                          {detailEmp.designation || '—'}
                        </Text>
                      </View>

                      {/* Email / Phone / Salary chips */}
                      <View
                        style={{
                          flexDirection: 'row',
                          flexWrap: 'wrap',
                          gap: 8,
                        }}
                      >
                        {(
                          [
                            [
                              Mail,
                              detailEmp.email,
                              detailEmp.email
                                ? () =>
                                    Linking.openURL(`mailto:${detailEmp.email}`)
                                : undefined,
                            ],
                            [
                              Phone,
                              (detailEmp as any).phone,
                              (detailEmp as any).phone
                                ? () =>
                                    Linking.openURL(
                                      `tel:${(detailEmp as any).phone}`,
                                    )
                                : undefined,
                            ],
                            [
                              IndianRupee,
                              (detailEmp as any).monthlySalary ||
                              detailEmp.salary ||
                              0
                                ? Number(
                                    (detailEmp as any).monthlySalary ||
                                      detailEmp.salary ||
                                      0,
                                  ).toLocaleString('en-IN')
                                : '',
                              undefined,
                            ],
                          ] as [
                            React.ComponentType<any>,
                            string,
                            (() => void) | undefined,
                          ][]
                        )
                          .filter(([, v]) => !!v)
                          .map(([Icon, value, onPress], i) => (
                            <TouchableOpacity
                              key={i}
                              disabled={!onPress}
                              onPress={onPress}
                              activeOpacity={0.7}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 6,
                                paddingVertical: 6,
                                paddingHorizontal: 12,
                                borderWidth: 2,
                                borderColor: C.black,
                                borderRadius: 999,
                                maxWidth: '100%',
                              }}
                            >
                              <Icon size={13} color={C.primary} />
                              <Text
                                style={{
                                  fontSize: 12,
                                  fontWeight: '400',
                                  color: C.black,
                                  flexShrink: 1,
                                }}
                                numberOfLines={1}
                              >
                                {value}
                              </Text>
                            </TouchableOpacity>
                          ))}
                      </View>

                      {/* Quick actions */}
                      <View>
                        <Text style={styles.sectionDividerText}>
                          Quick Actions
                        </Text>
                        <View style={styles.actionGrid}>
                          {ACTION_ITEMS.map(
                            ({ key, label, icon: Icon, color }) => (
                              <TouchableOpacity
                                key={key}
                                style={styles.actionCell}
                                onPress={() => openAction(key)}
                                activeOpacity={0.75}
                              >
                                <View
                                  style={[
                                    styles.actionIcon,
                                    {
                                      backgroundColor: color + '18',
                                      borderColor: color,
                                    },
                                  ]}
                                >
                                  <Icon size={20} color={color} />
                                </View>
                                <Text style={styles.actionLabel}>{label}</Text>
                              </TouchableOpacity>
                            ),
                          )}
                        </View>
                      </View>
                    </View>
                  </ScrollView>
                )}

                {/* ── MORE DETAILS VIEW ── */}
                {!actionModal && showMore && (
                  <ScrollView
                    contentContainerStyle={{
                      padding: 16,
                      gap: 14,
                      paddingBottom: 40,
                    }}
                    showsVerticalScrollIndicator={false}
                  >
                    <InfoSection
                      title="Employment"
                      icon={Briefcase}
                      rows={[
                        [Briefcase, 'Designation', detailEmp.designation],
                        [
                          Building2,
                          'Department',
                          getDeptName(detailEmp.department),
                        ],
                        [
                          Timer,
                          'Employment Type',
                          titleCase(detailEmp.employmentType),
                        ],
                        [
                          CalendarDays,
                          'Joining Date',
                          (detailEmp as any).joinDate || detailEmp.joiningDate
                            ? new Date(
                                (detailEmp as any).joinDate ||
                                  detailEmp.joiningDate,
                              ).toLocaleDateString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })
                            : '',
                        ],
                        [
                          UserCheck,
                          'Status',
                          detailEmp.status.replace('_', ' ').toUpperCase(),
                        ],
                        [
                          IndianRupee,
                          'Monthly Salary',
                          (detailEmp as any).monthlySalary ||
                          detailEmp.salary ||
                          0
                            ? `₹${Number(
                                (detailEmp as any).monthlySalary ||
                                  detailEmp.salary ||
                                  0,
                              ).toLocaleString('en-IN')}`
                            : '',
                        ],
                        [
                          Landmark,
                          'Loan Balance',
                          (detailEmp as any).loanBalance > 0
                            ? `₹${(detailEmp as any).loanBalance.toLocaleString(
                                'en-IN',
                              )}`
                            : '',
                        ],
                        [
                          Wallet,
                          'Advance Balance',
                          (detailEmp as any).advanceBalance > 0
                            ? `₹${(
                                detailEmp as any
                              ).advanceBalance.toLocaleString('en-IN')}`
                            : '',
                        ],
                      ]}
                    />

                    {/* Contact Information */}
                    <InfoSection
                      title="Contact Information"
                      icon={Phone}
                      rows={[
                        [Mail, 'Email', detailEmp.email],
                        [Phone, 'Phone', (detailEmp as any).phone],
                        [
                          PhoneCall,
                          'Alternate Phone',
                          (detailEmp as any).alternatePhone,
                        ],
                        [
                          Mail,
                          'Personal Email',
                          (detailEmp as any).personalEmail,
                        ],
                        [User, 'Gender', (detailEmp as any).gender],
                        [
                          CalendarDays,
                          'Date of Birth',
                          (detailEmp as any).dateOfBirth
                            ? new Date(
                                (detailEmp as any).dateOfBirth,
                              ).toLocaleDateString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })
                            : '',
                        ],
                        [
                          Siren,
                          'Emergency Contact',
                          (detailEmp as any).emergencyContact,
                        ],
                        [House, 'Address', (detailEmp as any).address],
                        [
                          MapPin,
                          'Permanent Address',
                          (detailEmp as any).permanentAddress,
                        ],
                        [Building2, 'City', (detailEmp as any).city],
                        [Map, 'State', (detailEmp as any).state],
                        [Hash, 'Pincode', (detailEmp as any).pincode],
                      ]}
                    />

                    {/* Banking & Compliance */}
                    <InfoSection
                      title="Banking & Compliance"
                      icon={Briefcase}
                      rows={[
                        [Landmark, 'Bank', (detailEmp as any).bankName],
                        [
                          CreditCard,
                          'Account No.',
                          (detailEmp as any).bankAccount,
                        ],
                        [
                          UserCheck,
                          'Account Holder',
                          (detailEmp as any).accountHolderName,
                        ],
                        [Hash, 'IFSC', (detailEmp as any).ifscCode],
                        [IdCard, 'PAN', (detailEmp as any).panNumber],
                        [
                          Fingerprint,
                          'Aadhar',
                          (detailEmp as any).aadharNumber
                            ? '[Aadhaar Redacted]'
                            : '',
                        ],
                        [FileText, 'PF No.', (detailEmp as any).pfNumber],
                        [ShieldCheck, 'UAN', (detailEmp as any).uanNumber],
                        [ShieldCheck, 'ESIC', (detailEmp as any).esicNumber],
                      ]}
                    />

                    {/* Personal Details */}
                    <InfoSection
                      title="Personal Details"
                      icon={Users}
                      hideEmpty
                      rows={[
                        [User, 'Father', (detailEmp as any).fatherName],
                        [User, 'Mother', (detailEmp as any).motherName],
                        [Heart, 'Spouse', (detailEmp as any).spouseName],
                        [
                          HeartHandshake,
                          'Marital Status',
                          (detailEmp as any).maritalStatus,
                        ],
                        [Droplet, 'Blood Group', (detailEmp as any).bloodGroup],
                        [Globe, 'Nationality', (detailEmp as any).nationality],
                        [Church, 'Religion', (detailEmp as any).religion],
                      ]}
                    />

                    {/* Professional Background */}
                    <InfoSection
                      title="Professional Background"
                      icon={Briefcase}
                      hideEmpty
                      rows={[
                        [
                          GraduationCap,
                          'Qualification',
                          (detailEmp as any).qualification,
                        ],
                        [
                          Briefcase,
                          'Experience',
                          (detailEmp as any).totalExperience,
                        ],
                        [
                          Building,
                          'Previous Company',
                          (detailEmp as any).previousCompany,
                        ],
                      ]}
                    />

                    {/* Edit profile button */}
                    <View style={{ flexDirection: 'row', gap: 10 }}>
                      <TouchableOpacity
                        style={[styles.submitBtn, { flex: 1 }]}
                        onPress={() => {
                          setDetailEmp(null);
                          openEdit(detailEmp);
                        }}
                      >
                        <Edit2 size={14} color={C.white} />
                        <Text style={styles.submitBtnText}>Edit Profile</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.navBtn, { flex: 1 }]}
                        onPress={() => setDetailEmp(null)}
                      >
                        <Text style={styles.navBtnText}>Close</Text>
                      </TouchableOpacity>
                    </View>
                  </ScrollView>
                )}

                {/* ── ACTION VIEW (replaces detail content in-place) ── */}
                {!!actionModal && (
                  <ScrollView
                    contentContainerStyle={{
                      padding: 20,
                      gap: 14,
                      paddingBottom: 40,
                    }}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                        padding: 12,
                        backgroundColor:
                          (ACTION_ITEMS.find(a => a.key === actionModal)
                            ?.color || C.primary) + '12',
                        borderWidth: 2,
                        borderRadius: 8,
                        borderColor:
                          ACTION_ITEMS.find(a => a.key === actionModal)
                            ?.color || C.primary,
                      }}
                    >
                      <View
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 18,
                          backgroundColor:
                            ACTION_ITEMS.find(a => a.key === actionModal)
                              ?.color || C.primary,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text
                          style={{
                            color: C.white,
                            fontWeight: '400',
                            fontSize: 13,
                          }}
                        >
                          {detailEmp.firstName[0]}
                          {detailEmp.lastName[0]}
                        </Text>
                      </View>
                      <View>
                        <Text
                          style={{
                            fontSize: 14,
                            fontWeight: '400',
                            color: C.black,
                          }}
                        >
                          {detailEmp.firstName} {detailEmp.lastName}
                        </Text>
                        <Text style={{ fontSize: 11, color: C.textMuted }}>
                          {detailEmp.employeeId}
                        </Text>
                      </View>
                    </View>

                    {/* ALLOWANCE / PENALTY / OVERTIME */}
                    {isTxType(actionModal) && (
                      <>
                        {actionModal === 'overtime' ? (
                          <View>
                            <Text style={styles.fieldLabel}>Hours *</Text>
                            <TextInput
                              style={styles.fieldInput}
                              keyboardType="numeric"
                              placeholder="e.g. 2.5"
                              placeholderTextColor={C.textLight}
                              value={actionForm.hours || ''}
                              onChangeText={v =>
                                setActionForm((p: any) => ({ ...p, hours: v }))
                              }
                            />
                          </View>
                        ) : (
                          <View>
                            <Text style={styles.fieldLabel}>Amount (₹) *</Text>
                            <TextInput
                              style={styles.fieldInput}
                              keyboardType="numeric"
                              placeholder="e.g. 500"
                              placeholderTextColor={C.textLight}
                              value={actionForm.amount || ''}
                              onChangeText={v =>
                                setActionForm((p: any) => ({ ...p, amount: v }))
                              }
                            />
                          </View>
                        )}
                        <DatePickerField
                          label="Date *"
                          value={actionForm.date || ''}
                          onChange={v =>
                            setActionForm((p: any) => ({ ...p, date: v }))
                          }
                        />
                        <View>
                          <Text style={styles.fieldLabel}>
                            {TX_CONFIG[actionModal].remarkLabel}
                          </Text>
                          <TextInput
                            style={[styles.fieldInput, { minHeight: 70 }]}
                            multiline
                            placeholder={TX_CONFIG[actionModal].placeholder}
                            placeholderTextColor={C.textLight}
                            value={actionForm.remark || ''}
                            onChangeText={v =>
                              setActionForm((p: any) => ({ ...p, remark: v }))
                            }
                          />
                        </View>
                        {actionModal === 'overtime' &&
                        parseFloat(actionForm.hours || '0') > 0 ? (
                          <View
                            style={{
                              backgroundColor: '#FFFBEB',
                              borderWidth: 2,
                              borderColor: '#FBBF24',
                              borderRadius: 8,
                              padding: 10,
                            }}
                          >
                            <Text style={{ fontSize: 12, color: '#92400E' }}>
                              OT amount is auto-calculated on payroll run: daily
                              rate ÷ shift hours ×{' '}
                              {parseFloat(actionForm.hours)}h
                            </Text>
                          </View>
                        ) : null}
                      </>
                    )}

                    {/* LOAN */}
                    {actionModal === 'loan' && (
                      <>
                        <View>
                          <Text style={styles.fieldLabel}>
                            Loan Amount (₹) *
                          </Text>
                          <TextInput
                            style={styles.fieldInput}
                            keyboardType="numeric"
                            placeholder="e.g. 10000"
                            placeholderTextColor={C.textLight}
                            value={actionForm.amount || ''}
                            onChangeText={v =>
                              setActionForm((p: any) => ({ ...p, amount: v }))
                            }
                          />
                        </View>
                        <View>
                          <Text style={styles.fieldLabel}>Monthly EMI (₹)</Text>
                          <TextInput
                            style={styles.fieldInput}
                            keyboardType="numeric"
                            placeholder="e.g. 1000"
                            placeholderTextColor={C.textLight}
                            value={actionForm.monthlyEmi || ''}
                            onChangeText={v =>
                              setActionForm((p: any) => ({
                                ...p,
                                monthlyEmi: v,
                              }))
                            }
                          />
                        </View>
                        <View>
                          <Text style={styles.fieldLabel}>Reason</Text>
                          <TextInput
                            style={[styles.fieldInput, { minHeight: 70 }]}
                            multiline
                            placeholder="Loan purpose…"
                            placeholderTextColor={C.textLight}
                            value={actionForm.reason || ''}
                            onChangeText={v =>
                              setActionForm((p: any) => ({ ...p, reason: v }))
                            }
                          />
                        </View>
                      </>
                    )}

                    {/* ADVANCE */}
                    {actionModal === 'advance' && (
                      <>
                        <View>
                          <Text style={styles.fieldLabel}>
                            Advance Amount (₹) *
                          </Text>
                          <TextInput
                            style={styles.fieldInput}
                            keyboardType="numeric"
                            placeholder="e.g. 2000"
                            placeholderTextColor={C.textLight}
                            value={actionForm.amount || ''}
                            onChangeText={v =>
                              setActionForm((p: any) => ({ ...p, amount: v }))
                            }
                          />
                        </View>
                        <View>
                          <Text style={styles.fieldLabel}>Reason</Text>
                          <TextInput
                            style={[styles.fieldInput, { minHeight: 70 }]}
                            multiline
                            placeholder="Advance purpose…"
                            placeholderTextColor={C.textLight}
                            value={actionForm.reason || ''}
                            onChangeText={v =>
                              setActionForm((p: any) => ({ ...p, reason: v }))
                            }
                          />
                        </View>
                      </>
                    )}

                    {/* PAY SALARY */}
                    {actionModal === 'salary' && (
                      <>
                        <View style={{ flexDirection: 'row', gap: 12 }}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.fieldLabel}>Month *</Text>
                            <TextInput
                              style={styles.fieldInput}
                              keyboardType="numeric"
                              placeholder="1–12"
                              placeholderTextColor={C.textLight}
                              value={actionForm.month || ''}
                              onChangeText={v =>
                                setActionForm((p: any) => ({ ...p, month: v }))
                              }
                            />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.fieldLabel}>Year *</Text>
                            <TextInput
                              style={styles.fieldInput}
                              keyboardType="numeric"
                              placeholder="2025"
                              placeholderTextColor={C.textLight}
                              value={actionForm.year || ''}
                              onChangeText={v =>
                                setActionForm((p: any) => ({ ...p, year: v }))
                              }
                            />
                          </View>
                        </View>
                        <View
                          style={{
                            padding: 12,
                            backgroundColor: '#FFF7ED',
                            borderWidth: 2,
                            borderColor: C.warning,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 12,
                              color: C.warning,
                              fontWeight: '400',
                            }}
                          >
                            This will process and mark salary as paid for the
                            selected month.
                          </Text>
                        </View>
                      </>
                    )}

                    {/* CREDENTIALS */}
                    {actionModal === 'credentials' && (
                      <View>
                        <Text style={styles.fieldLabel}>New Password *</Text>
                        <TextInput
                          style={styles.fieldInput}
                          secureTextEntry
                          placeholder="Min 6 characters"
                          placeholderTextColor={C.textLight}
                          value={actionForm.password || ''}
                          onChangeText={v =>
                            setActionForm((p: any) => ({ ...p, password: v }))
                          }
                        />
                      </View>
                    )}

                    {/* ATTENDANCE LOG */}
                    {actionModal === 'attendance' &&
                      (actionRecordsLoading ? (
                        <ActivityIndicator color={C.primary} />
                      ) : actionRecords.length === 0 ? (
                        <Text
                          style={{
                            color: C.textMuted,
                            textAlign: 'center',
                            marginTop: 20,
                          }}
                        >
                          No attendance records found
                        </Text>
                      ) : (
                        <View style={{ gap: 8 }}>
                          {actionRecords.map((r: any) => (
                            <View
                              key={r._id}
                              style={{
                                borderWidth: 2,
                                borderColor: C.black,
                                padding: 12,
                                backgroundColor: C.white,
                                flexDirection: 'row',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                              }}
                            >
                              <View>
                                <Text
                                  style={{
                                    fontSize: 13,
                                    fontWeight: '400',
                                    color: C.black,
                                  }}
                                >
                                  {r.date
                                    ? new Date(r.date).toLocaleDateString(
                                        'en-IN',
                                        {
                                          day: '2-digit',
                                          month: 'short',
                                          year: 'numeric',
                                        },
                                      )
                                    : '—'}
                                </Text>
                                <View
                                  style={{
                                    flexDirection: 'row',
                                    gap: 8,
                                    marginTop: 4,
                                  }}
                                >
                                  {r.checkIn && (
                                    <View
                                      style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: 3,
                                      }}
                                    >
                                      <LogIn size={10} color={C.success} />
                                      <Text
                                        style={{
                                          fontSize: 11,
                                          color: C.textMuted,
                                        }}
                                      >
                                        {new Date(r.checkIn).toLocaleTimeString(
                                          [],
                                          {
                                            hour: '2-digit',
                                            minute: '2-digit',
                                          },
                                        )}
                                      </Text>
                                    </View>
                                  )}
                                  {r.checkOut && (
                                    <View
                                      style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: 3,
                                      }}
                                    >
                                      <LogOut size={10} color={C.danger} />
                                      <Text
                                        style={{
                                          fontSize: 11,
                                          color: C.textMuted,
                                        }}
                                      >
                                        {new Date(
                                          r.checkOut,
                                        ).toLocaleTimeString([], {
                                          hour: '2-digit',
                                          minute: '2-digit',
                                        })}
                                      </Text>
                                    </View>
                                  )}
                                </View>
                              </View>
                              <View
                                style={{
                                  paddingHorizontal: 8,
                                  paddingVertical: 3,
                                  borderWidth: 2,
                                  borderColor: C.black,
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 12,
                                    fontWeight: '400',
                                    color: C.black,
                                  }}
                                >
                                  {r.status?.toUpperCase()}
                                </Text>
                              </View>
                            </View>
                          ))}
                        </View>
                      ))}

                    {/* PAYMENT HISTORY */}
                    {actionModal === 'payroll' &&
                      (actionRecordsLoading ? (
                        <ActivityIndicator color={C.primary} />
                      ) : actionRecords.length === 0 ? (
                        <Text
                          style={{
                            color: C.textMuted,
                            textAlign: 'center',
                            marginTop: 20,
                          }}
                        >
                          No payroll records found
                        </Text>
                      ) : (
                        <View style={{ gap: 8 }}>
                          {actionRecords.map((r: any) => (
                            <View
                              key={r._id}
                              style={{
                                borderWidth: 2,
                                borderColor: C.black,
                                padding: 12,
                                backgroundColor: C.white,
                                flexDirection: 'row',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                              }}
                            >
                              <View>
                                <Text
                                  style={{
                                    fontSize: 13,
                                    fontWeight: '400',
                                    color: C.black,
                                  }}
                                >
                                  {r.month}/{r.year}
                                </Text>
                                <Text
                                  style={{
                                    fontSize: 12,
                                    color: C.textMuted,
                                    marginTop: 2,
                                  }}
                                >
                                  Net: ₹{(r.netSalary || 0).toLocaleString()}
                                </Text>
                              </View>
                              <View
                                style={{
                                  paddingHorizontal: 8,
                                  paddingVertical: 3,
                                  borderWidth: 2,
                                  borderColor:
                                    r.status === 'paid' ? C.success : C.warning,
                                  backgroundColor:
                                    r.status === 'paid' ? '#F0FDF4' : '#FFF7ED',
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 12,
                                    fontWeight: '400',
                                    color:
                                      r.status === 'paid'
                                        ? C.success
                                        : C.warning,
                                  }}
                                >
                                  {r.status?.toUpperCase()}
                                </Text>
                              </View>
                            </View>
                          ))}
                        </View>
                      ))}

                    {/* LEAVE BALANCE */}
                    {actionModal === 'leaves' &&
                      (actionRecordsLoading ? (
                        <ActivityIndicator color={C.primary} />
                      ) : (
                        <View style={{ gap: 8 }}>
                          {(['pending', 'approved', 'rejected'] as const).map(
                            status => {
                              const count = actionRecords.filter(
                                (l: any) => l.status === status,
                              ).length;
                              const colors: Record<string, string> = {
                                pending: C.warning,
                                approved: C.success,
                                rejected: C.danger,
                              };
                              return (
                                <View
                                  key={status}
                                  style={{
                                    flexDirection: 'row',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    padding: 14,
                                    borderWidth: 2,
                                    borderRadius: 8,
                                    borderColor: colors[status],
                                    backgroundColor: colors[status] + '10',
                                  }}
                                >
                                  <Text
                                    style={{
                                      fontSize: 13,
                                      fontWeight: '400',
                                      color: colors[status],
                                      textTransform: 'capitalize',
                                    }}
                                  >
                                    {status}
                                  </Text>
                                  <Text
                                    style={{
                                      fontSize: 22,
                                      fontWeight: '400',
                                      color: colors[status],
                                    }}
                                  >
                                    {count}
                                  </Text>
                                </View>
                              );
                            },
                          )}
                          {actionRecords.length === 0 && (
                            <Text
                              style={{
                                color: C.textMuted,
                                textAlign: 'center',
                                marginTop: 20,
                              }}
                            >
                              No leave records found
                            </Text>
                          )}
                        </View>
                      ))}

                    {[
                      'allowance',
                      'bonus',
                      'penalty',
                      'overtime',
                      'loan',
                      'advance',
                      'salary',
                      'credentials',
                    ].includes(actionModal) && (
                      <TouchableOpacity
                        style={[
                          styles.submitBtn,
                          isTxType(actionModal) && {
                            backgroundColor: TX_CONFIG[actionModal].color,
                          },
                        ]}
                        onPress={submitAction}
                        disabled={actionLoading}
                      >
                        {actionLoading ? (
                          <ActivityIndicator color={C.white} />
                        ) : (
                          <Text style={styles.submitBtnText}>
                            {isTxType(actionModal)
                              ? TX_CONFIG[actionModal].button
                              : 'Confirm'}
                          </Text>
                        )}
                      </TouchableOpacity>
                    )}
                  </ScrollView>
                )}
              </SafeAreaView>
            )}
          </View>
        </View>
      </Modal>

      <Modal visible={showForm} transparent animationType="fade">
        <View style={CENTER.overlay}>
          <View style={CENTER.card}>
            <SafeAreaView style={styles.safe} edges={[]}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>
                  {editingEmp ? 'Edit Employee' : 'Add Employee'}
                </Text>
                <TouchableOpacity onPress={closeForm}>
                  <X size={22} color={C.black} />
                </TouchableOpacity>
              </View>

              {/* Tabs */}
              <View style={styles.tabBar}>
                {TABS.map((tab, i) => (
                  <TouchableOpacity
                    key={tab}
                    style={[
                      styles.tabItem,
                      activeTab === i && styles.tabItemActive,
                    ]}
                    onPress={() => setActiveTab(i)}
                  >
                    <Text
                      style={[
                        styles.tabText,
                        activeTab === i && styles.tabTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {tab}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ padding: 20, gap: 16 }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {/* ── Tab 1: Basic Info ── */}
                {activeTab === 0 && (
                  <>
                    {/* Photo picker */}
                    <View style={styles.photoPicker}>
                      <TouchableOpacity
                        onPress={pickPhoto}
                        style={styles.photoWrap}
                        activeOpacity={0.8}
                      >
                        {avatarUri ? (
                          <Image
                            source={{ uri: avatarUri }}
                            style={styles.photoImg}
                          />
                        ) : (
                          <View style={styles.photoPlaceholder}>
                            <Text style={styles.photoInitials}>
                              {form.firstName
                                ? form.firstName[0].toUpperCase()
                                : '?'}
                              {form.lastName
                                ? form.lastName[0].toUpperCase()
                                : ''}
                            </Text>
                          </View>
                        )}
                        <View style={styles.photoEditBadge}>
                          <Text style={styles.photoEditText}>EDIT</Text>
                        </View>
                      </TouchableOpacity>
                      <Text style={styles.photoHint}>Tap to update photo</Text>
                    </View>

                    <View style={{ flexDirection: 'row', gap: 12 }}>
                      <View style={{ flex: 1 }}>
                        {F('First Name *', 'firstName', {
                          placeholder: 'John',
                        })}
                      </View>
                      <View style={{ flex: 1 }}>
                        {F('Last Name *', 'lastName', { placeholder: 'Doe' })}
                      </View>
                    </View>

                    {F('Work Email *', 'email', {
                      placeholder: 'john@company.com',
                      keyboardType: 'email-address',
                      autoCapitalize: 'none',
                    })}

                    <View>
                      <FieldLabel icon={Phone} text="Mobile" optional />
                      <PhoneField
                        value={form.phone}
                        onChange={v => {
                          setForm(p => ({ ...p, phone: v }));
                          setFormDirty(true);
                        }}
                        placeholder="Mobile number"
                      />
                    </View>

                    {F('Designation *', 'designation', {
                      placeholder: 'e.g. Software Engineer',
                    })}

                    <DatePickerField
                      label="Joining Date *"
                      icon={CalendarDays}
                      value={form.joinDate}
                      onChange={v => {
                        setForm(p => ({ ...p, joinDate: v }));
                        setFormDirty(true);
                        if (formErrors.joinDate)
                          setFormErrors(p => ({ ...p, joinDate: '' }));
                      }}
                    />

                    <View
                      style={{
                        flexDirection: 'row',
                        gap: 8,
                        alignItems: 'flex-end',
                      }}
                    >
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <FieldLabel icon={User} text="Gender" optional />
                        <PickerField
                          title="Select gender"
                          value={form.gender}
                          placeholder="Gender"
                          options={GENDERS.map(g => ({
                            value: g,
                            label: g.charAt(0).toUpperCase() + g.slice(1),
                          }))}
                          onChange={v => {
                            setForm(p => ({ ...p, gender: v }));
                            setFormDirty(true);
                          }}
                        />
                      </View>

                      <View style={{ flex: 1, minWidth: 0 }}>
                        <FieldLabel
                          icon={Building2}
                          text="Department"
                          optional
                        />
                        <PickerField
                          title="Select department"
                          value={form.department}
                          placeholder="Department"
                          options={[
                            { value: '', label: 'None' },
                            ...departments.map(d => ({
                              value: d._id,
                              label: d.name,
                            })),
                          ]}
                          onChange={v => {
                            setForm(p => ({ ...p, department: v }));
                            setFormDirty(true);
                          }}
                        />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <FieldLabel icon={Briefcase} text="Employment Type" />
                        <PickerField
                          title="Select employment type"
                          value={form.employmentType}
                          placeholder="Select employment type"
                          options={EMP_TYPES.map(t => ({
                            value: t,
                            label: t
                              .replace('_', ' ')
                              .replace(/\b\w/g, c => c.toUpperCase()),
                          }))}
                          onChange={v => {
                            setForm(p => ({ ...p, employmentType: v }));
                            setFormDirty(true);
                          }}
                        />
                      </View>
                    </View>

                    {!editingEmp && canAssignRole && (
                      <>
                        <View>
                          <FieldLabel icon={ShieldCheck} text="Role" />
                          <PickerField
                            title="Select role"
                            value={form.role}
                            placeholder="Select role"
                            options={[
                              { value: 'employee', label: 'Employee' },
                              {
                                value: 'department_head',
                                label: 'Department Head',
                              },
                              ...(authUser?.role === 'super_admin'
                                ? [
                                    {
                                      value: 'hr_manager',
                                      label: 'HR Manager',
                                    },
                                    { value: 'super_admin', label: 'Admin' },
                                  ]
                                : []),
                            ]}
                            onChange={v => {
                              setForm(p => ({
                                ...p,
                                role: v,
                                headOfDepartment:
                                  v === 'department_head'
                                    ? p.headOfDepartment
                                    : '',
                              }));
                              setFormDirty(true);
                            }}
                          />
                        </View>
                        {form.role === 'department_head' && (
                          <View>
                            <FieldLabel
                              icon={Building2}
                              text="Head of Department"
                              required
                            />
                            <PickerField
                              title="Select department"
                              value={form.headOfDepartment}
                              placeholder="Select department"
                              options={departments.map(d => ({
                                value: d._id,
                                label: d.name,
                              }))}
                              onChange={v => {
                                setForm(p => ({ ...p, headOfDepartment: v }));
                                setFormDirty(true);
                                if (formErrors.headOfDepartment)
                                  setFormErrors(p => ({
                                    ...p,
                                    headOfDepartment: '',
                                  }));
                              }}
                            />
                            {!!formErrors.headOfDepartment && (
                              <Text style={styles.fieldError}>
                                {formErrors.headOfDepartment}
                              </Text>
                            )}
                          </View>
                        )}
                      </>
                    )}

                    {editingEmp && (
                      <View>
                        <FieldLabel icon={ShieldCheck} text="Status" />
                        <PickerField
                          title="Select status"
                          value={form.status}
                          options={STATUSES.map(s => ({
                            value: s,
                            label: s
                              .replace('_', ' ')
                              .replace(/\b\w/g, c => c.toUpperCase()),
                          }))}
                          onChange={v => {
                            setForm(p => ({ ...p, status: v }));
                            setFormDirty(true);
                          }}
                        />
                      </View>
                    )}

                    {!editingEmp &&
                      F('Default Password', 'defaultPassword', {
                        placeholder: 'Leave blank to auto-generate',
                        secureTextEntry: true,
                      })}
                  </>
                )}

                {/* ── Tab 2: Attendance ── */}
                {activeTab === 1 && (
                  <>
                    <View>
                      <FieldLabel
                        icon={CalendarDays}
                        text="Work Days Per Week"
                      />
                      <View
                        style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}
                      >
                        {WORK_DAYS.map(d => (
                          <TouchableOpacity
                            key={d}
                            style={[
                              styles.selChip,
                              form.workScheduleType === 'standard' &&
                                form.workDaysPerWeek === d &&
                                styles.selChipActive,
                            ]}
                            onPress={() =>
                              setForm(p => ({
                                ...p,
                                workDaysPerWeek: d,
                                workScheduleType: 'standard',
                                customWorkDays: [],
                              }))
                            }
                          >
                            <Text
                              style={[
                                styles.selChipText,
                                form.workScheduleType === 'standard' &&
                                  form.workDaysPerWeek === d && {
                                    color: C.white,
                                  },
                              ]}
                            >
                              {d} Days
                            </Text>
                          </TouchableOpacity>
                        ))}
                        <TouchableOpacity
                          style={[
                            styles.selChip,
                            form.workScheduleType === 'custom' &&
                              styles.selChipActive,
                          ]}
                          onPress={() =>
                            setForm(p => ({ ...p, workScheduleType: 'custom' }))
                          }
                        >
                          <Text
                            style={[
                              styles.selChipText,
                              form.workScheduleType === 'custom' && {
                                color: C.white,
                              },
                            ]}
                          >
                            Custom
                          </Text>
                        </TouchableOpacity>
                      </View>
                      {form.workScheduleType === 'custom' && (
                        <View style={{ marginTop: 10 }}>
                          <Text style={styles.toggleHint}>
                            Select the days this employee works
                          </Text>
                          <View
                            style={{
                              flexDirection: 'row',
                              flexWrap: 'wrap',
                              gap: 8,
                              marginTop: 8,
                            }}
                          >
                            {WEEK_DAYS.map(({ day, label }) => {
                              const on = form.customWorkDays.includes(day);
                              return (
                                <TouchableOpacity
                                  key={day}
                                  style={[
                                    styles.selChip,
                                    on && styles.selChipActive,
                                  ]}
                                  onPress={() =>
                                    setForm(p => ({
                                      ...p,
                                      customWorkDays: on
                                        ? p.customWorkDays.filter(
                                            d => d !== day,
                                          )
                                        : [...p.customWorkDays, day],
                                    }))
                                  }
                                >
                                  <Text
                                    style={[
                                      styles.selChipText,
                                      on && { color: C.white },
                                    ]}
                                  >
                                    {label}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                          {formErrors.customWorkDays ? (
                            <Text style={{ color: C.danger, marginTop: 6 }}>
                              {formErrors.customWorkDays}
                            </Text>
                          ) : form.customWorkDays.length > 0 ? (
                            <Text style={[styles.toggleHint, { marginTop: 6 }]}>
                              {form.customWorkDays.length} day(s) selected -
                              attendance is tracked only on these days
                            </Text>
                          ) : null}
                        </View>
                      )}
                    </View>
                    <View style={styles.toggleRow}>
                      <View style={{ flex: 1 }}>
                        <FieldLabel icon={Timer} text="Enable Overtime" />
                        <Text style={styles.toggleHint}>
                          Allow OT calculation for this employee
                        </Text>
                      </View>
                      <Switch
                        value={form.enableOvertime}
                        onValueChange={v =>
                          setForm(p => ({ ...p, enableOvertime: v }))
                        }
                        trackColor={{ true: C.primary, false: '#D1D5DB' }}
                        thumbColor={C.white}
                      />
                    </View>
                    {F('Biometric User ID', 'biometricUserId', {
                      placeholder: 'Device user ID',
                      keyboardType: 'numeric',
                    })}
                    <View>
                      <FieldLabel icon={Timer} text="Shift" optional />
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 8, marginTop: 4 }}
                      >
                        <TouchableOpacity
                          style={[
                            styles.selChip,
                            !form.shift &&
                              !form.isCustomShift &&
                              styles.selChipActive,
                          ]}
                          onPress={() =>
                            setForm(p => ({
                              ...p,
                              shift: '',
                              isCustomShift: false,
                            }))
                          }
                        >
                          <Text
                            style={[
                              styles.selChipText,
                              !form.shift &&
                                !form.isCustomShift && { color: C.white },
                            ]}
                          >
                            None
                          </Text>
                        </TouchableOpacity>
                        {shifts.map(sh => (
                          <TouchableOpacity
                            key={sh._id}
                            style={[
                              styles.selChip,
                              !form.isCustomShift &&
                                form.shift === sh._id &&
                                styles.selChipActive,
                            ]}
                            onPress={() =>
                              setForm(p => ({
                                ...p,
                                shift: sh._id,
                                isCustomShift: false,
                              }))
                            }
                          >
                            <Text
                              style={[
                                styles.selChipText,
                                !form.isCustomShift &&
                                  form.shift === sh._id && { color: C.white },
                              ]}
                            >
                              {sh.name}
                            </Text>
                          </TouchableOpacity>
                        ))}
                        <TouchableOpacity
                          style={[
                            styles.selChip,
                            form.isCustomShift && styles.selChipActive,
                          ]}
                          onPress={() =>
                            setForm(p => ({
                              ...p,
                              shift: '',
                              isCustomShift: true,
                            }))
                          }
                        >
                          <Text
                            style={[
                              styles.selChipText,
                              form.isCustomShift && { color: C.white },
                            ]}
                          >
                            Custom
                          </Text>
                        </TouchableOpacity>
                      </ScrollView>
                      {form.isCustomShift && (
                        <View style={{ gap: 12, marginTop: 12 }}>
                          <View style={{ flexDirection: 'row', gap: 12 }}>
                            <View style={{ flex: 1 }}>
                              <TimePickerField
                                label="Start Time"
                                value={form.customShiftStart}
                                onChange={v =>
                                  setForm(p => ({ ...p, customShiftStart: v }))
                                }
                              />
                            </View>
                            <View style={{ flex: 1 }}>
                              <TimePickerField
                                label="End Time"
                                value={form.customShiftEnd}
                                onChange={v =>
                                  setForm(p => ({ ...p, customShiftEnd: v }))
                                }
                              />
                            </View>
                          </View>
                          <View style={{ flexDirection: 'row', gap: 12 }}>
                            <View style={{ flex: 1 }}>
                              {F('Break (minutes)', 'customShiftBreak', {
                                keyboardType: 'numeric',
                                placeholder: '30',
                              })}
                            </View>
                            <View style={{ flex: 1 }}>
                              {F('OT After (hours)', 'customShiftOtAfter', {
                                keyboardType: 'numeric',
                                placeholder: '9',
                              })}
                            </View>
                          </View>
                          {formErrors.customShift ? (
                            <Text style={{ color: C.danger }}>
                              {formErrors.customShift}
                            </Text>
                          ) : (
                            <Text style={styles.toggleHint}>
                              This custom shift applies only to this employee
                              for attendance and payroll.
                            </Text>
                          )}
                        </View>
                      )}
                    </View>

                    {/* Mobile geofenced attendance */}
                    <Text
                      style={[
                        styles.fieldLabel,
                        { marginTop: 8, color: C.primary },
                      ]}
                    >
                      Mobile Geofenced Attendance
                    </Text>
                    <View style={styles.toggleRow}>
                      <View style={{ flex: 1 }}>
                        <FieldLabel
                          icon={Camera}
                          text="Allow Mobile Camera Check-in/out"
                        />
                        <Text style={styles.toggleHint}>
                          Employee can mark attendance from the app with a
                          selfie, from anywhere or only at a specific location
                        </Text>
                      </View>
                      <Switch
                        value={form.geofenceAttendanceEnabled}
                        onValueChange={v => {
                          setForm(p => ({
                            ...p,
                            geofenceAttendanceEnabled: v,
                          }));
                          setFormDirty(true);
                        }}
                        trackColor={{ true: C.primary, false: '#D1D5DB' }}
                        thumbColor={C.white}
                      />
                    </View>
                    {form.geofenceAttendanceEnabled && (
                      <>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          {(['any', 'specific'] as const).map(m => (
                            <TouchableOpacity
                              key={m}
                              style={[
                                styles.selChip,
                                { flex: 1, alignItems: 'center' },
                                form.geofenceMode === m && styles.selChipActive,
                              ]}
                              onPress={() => {
                                setForm(p => ({ ...p, geofenceMode: m }));
                                setFormDirty(true);
                              }}
                            >
                              <Text
                                style={[
                                  styles.selChipText,
                                  form.geofenceMode === m && { color: C.white },
                                ]}
                              >
                                {m === 'any'
                                  ? 'Any Location'
                                  : 'Specific Location'}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                        {form.geofenceMode === 'any' ? (
                          <Text style={styles.toggleHint}>
                            Can check in/out from anywhere. Only face
                            verification is required, no location restriction.
                          </Text>
                        ) : (
                          <>
                            <View>
                              <FieldLabel
                                icon={MapPin}
                                text="Find office location"
                                optional
                              />
                              <View style={{ flexDirection: 'row', gap: 8 }}>
                                <TextInput
                                  style={[styles.fieldInput, { flex: 1 }]}
                                  value={placeQuery}
                                  onChangeText={setPlaceQuery}
                                  onSubmitEditing={findPlace}
                                  returnKeyType="search"
                                  placeholder="Office name / address, or paste a Google Maps link"
                                  placeholderTextColor={C.textLight}
                                />
                                <TouchableOpacity
                                  style={{
                                    backgroundColor: C.primary,
                                    borderWidth: 2,
                                    borderColor: C.black,
                                    paddingHorizontal: 16,
                                    justifyContent: 'center',
                                  }}
                                  onPress={findPlace}
                                  disabled={placeBusy}
                                >
                                  <Text style={{ color: C.white }}>
                                    {placeBusy ? '...' : 'Find'}
                                  </Text>
                                </TouchableOpacity>
                              </View>
                              {placeResults.map(r => (
                                <TouchableOpacity
                                  key={String(r.place_id)}
                                  style={{
                                    borderWidth: 1,
                                    borderTopWidth: 0,
                                    borderColor: '#00000040',
                                    padding: 10,
                                  }}
                                  onPress={() => {
                                    setForm(p => ({
                                      ...p,
                                      geofenceLat: String(r.lat),
                                      geofenceLng: String(r.lon),
                                    }));
                                    setPlaceResults([]);
                                    setFormDirty(true);
                                  }}
                                >
                                  <Text
                                    style={{ fontSize: 12, color: C.black }}
                                  >
                                    {r.display_name}
                                  </Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                            {F('Latitude *', 'geofenceLat', {
                              keyboardType: 'numbers-and-punctuation',
                              placeholder: 'e.g. 28.6139',
                            })}
                            {F('Longitude *', 'geofenceLng', {
                              keyboardType: 'numbers-and-punctuation',
                              placeholder: 'e.g. 77.2090',
                            })}
                            {F(
                              Number(form.geofenceRadiusMeters) >= 1000
                                ? `Radius (meters) = ${
                                    Number(form.geofenceRadiusMeters) / 1000
                                  } km`
                                : 'Radius in METERS (100 km = 100000)',
                              'geofenceRadiusMeters',
                              {
                                keyboardType: 'numeric',
                                placeholder: '200',
                              },
                            )}
                            <TouchableOpacity
                              style={[
                                styles.selChip,
                                {
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  alignSelf: 'flex-start',
                                  gap: 6,
                                },
                              ]}
                              onPress={useMyLocation}
                            >
                              <MapPin size={14} color={C.primary} />
                              <Text style={styles.selChipText}>
                                Use my current location
                              </Text>
                            </TouchableOpacity>
                          </>
                        )}
                      </>
                    )}
                  </>
                )}

                {/* ── Tab 3: Salary ── */}
                {/* ── Tab 3: Salary ── */}
                {activeTab === 2 && (
                  <>
                    {/* Monthly salary (CTC when PF is on) */}
                    {F(
                      (form.pfEnabled
                        ? 'Monthly CTC (₹)'
                        : 'Monthly Salary (₹)') + (editingEmp ? '' : ' *'),
                      'monthlySalary',
                      {
                        keyboardType: 'numeric',
                        placeholder: '50000',
                      },
                    )}

                    {/* PF deduction */}
                    <View style={[styles.toggleRow, { paddingHorizontal: 0 }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.toggleLabel}>PF deduction</Text>
                        <Text style={styles.toggleDesc}>
                          Salary above becomes CTC; employer + employee PF are
                          carved out
                        </Text>
                      </View>
                      <Switch
                        value={form.pfEnabled}
                        onValueChange={v => {
                          setForm(f => ({ ...f, pfEnabled: v }));
                          setFormDirty(true);
                        }}
                        trackColor={{ false: '#E5E7EB', true: C.primary }}
                        thumbColor={C.white}
                      />
                    </View>
                    {form.pfEnabled && (
                      <>
                        {F('PF Number *', 'pfNumber', {
                          placeholder: 'PF account no.',
                          autoCapitalize: 'characters',
                        })}
                        {(() => {
                          const ctc = parseFloat(form.monthlySalary) || 0;
                          if (!ctc) return null;
                          const pf = (w: number) =>
                            Math.round(Math.min(Math.max(w, 0), 15000) * 12) /
                            100;
                          const employerPf = pf(ctc);
                          const gross = ctc - employerPf;
                          const employeePf = pf(gross);
                          const inr = (n: number) =>
                            '₹' +
                            n.toLocaleString('en-IN', {
                              maximumFractionDigits: 2,
                            });
                          const rows: [string, string][] = [
                            ['Monthly CTC', inr(ctc)],
                            [
                              '− Employer PF (12%, cap ₹15,000)',
                              inr(employerPf),
                            ],
                            ['Gross salary', inr(gross)],
                            [
                              '− Employee PF (12%, cap ₹15,000)',
                              inr(employeePf),
                            ],
                          ];
                          return (
                            <View
                              style={{
                                borderWidth: 1,
                                borderColor: C.border,
                                borderRadius: 10,
                                padding: 12,
                                marginBottom: 12,
                              }}
                            >
                              <Text style={styles.fieldLabel}>
                                In-hand calculation
                              </Text>
                              {rows.map(([l, v]) => (
                                <View
                                  key={l}
                                  style={{
                                    flexDirection: 'row',
                                    justifyContent: 'space-between',
                                    paddingVertical: 2,
                                  }}
                                >
                                  <Text style={styles.toggleDesc}>{l}</Text>
                                  <Text style={styles.toggleLabel}>{v}</Text>
                                </View>
                              ))}
                              <View
                                style={{
                                  flexDirection: 'row',
                                  justifyContent: 'space-between',
                                  marginTop: 6,
                                  paddingTop: 6,
                                  borderTopWidth: 1,
                                  borderTopColor: C.border,
                                }}
                              >
                                <Text style={styles.toggleLabel}>
                                  In-hand per month
                                </Text>
                                <Text
                                  style={[
                                    styles.toggleLabel,
                                    { color: C.primary },
                                  ]}
                                >
                                  {inr(gross - employeePf)}
                                </Text>
                              </View>
                            </View>
                          );
                        })()}
                      </>
                    )}

                    {/* Row 2: UAN Number & ESIC Number */}
                    <View style={{ flexDirection: 'row', gap: 12 }}>
                      <View style={{ flex: 1 }}>
                        {F('UAN Number', 'uanNumber', {
                          placeholder: 'UAN number',
                          keyboardType: 'numeric',
                        })}
                      </View>
                      <View style={{ flex: 1 }}>
                        {F('ESIC Number', 'esicNumber', {
                          placeholder: 'ESIC number',
                        })}
                      </View>
                    </View>

                    {/* Salary History (when editing) */}
                    {editingEmp &&
                      ((editingEmp as any).salaryHistory?.length || 0) > 0 && (
                        <View style={{ marginTop: 4, marginBottom: 12 }}>
                          <Text style={styles.fieldLabel}>Salary History</Text>
                          <View
                            style={{
                              borderWidth: 2,
                              borderRadius: 8,
                              borderColor: C.black,
                              marginTop: 6,
                            }}
                          >
                            {[...((editingEmp as any).salaryHistory || [])]
                              .sort(
                                (a: any, b: any) =>
                                  new Date(b.effectiveFrom).getTime() -
                                  new Date(a.effectiveFrom).getTime(),
                              )
                              .map((h: any, i: number) => (
                                <View
                                  key={h._id || i}
                                  style={{
                                    flexDirection: 'row',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    paddingHorizontal: 12,
                                    paddingVertical: 10,
                                    borderTopWidth: i > 0 ? 1 : 0,
                                    borderTopColor: C.black,
                                  }}
                                >
                                  <Text
                                    style={{ fontSize: 12, color: C.textMuted }}
                                  >
                                    {new Date(
                                      h.effectiveFrom,
                                    ).toLocaleDateString('en-IN', {
                                      day: '2-digit',
                                      month: 'short',
                                      year: 'numeric',
                                    })}
                                    {h.changedByName
                                      ? ` — ${h.changedByName}`
                                      : ''}
                                  </Text>
                                  <Text
                                    style={{
                                      fontSize: 13,
                                      fontWeight: '400',
                                      color: C.black,
                                    }}
                                  >
                                    ₹{h.amount.toLocaleString('en-IN')}
                                  </Text>
                                </View>
                              ))}
                          </View>
                        </View>
                      )}
                  </>
                )}

                {/* ── Tab 4: Other Info ── */}
                {activeTab === 3 && (
                  <>
                    <DatePickerField
                      label="Date of Birth"
                      icon={CalendarDays}
                      optional
                      value={form.dateOfBirth}
                      onChange={v => setForm(p => ({ ...p, dateOfBirth: v }))}
                      maximumDate={new Date()}
                    />
                    <View>
                      <FieldLabel
                        icon={PhoneCall}
                        text="Emergency Contact"
                        optional
                      />
                      <PhoneField
                        value={form.emergencyContact}
                        onChange={v => {
                          setForm(p => ({ ...p, emergencyContact: v }));
                          setFormDirty(true);
                        }}
                        placeholder="Emergency number"
                      />
                    </View>
                    {F('Current Address', 'address', {
                      placeholder: 'House no., street, area',
                      multiline: true,
                    })}
                    {AddressBlock('')}
                    <View style={styles.toggleRow}>
                      <View style={{ flex: 1 }}>
                        <FieldLabel
                          icon={Building2}
                          text="Permanent address same as current"
                        />
                        <Text style={styles.toggleHint}>
                          Turn off to enter a different permanent address
                        </Text>
                      </View>
                      <Switch
                        value={sameAddress}
                        onValueChange={setSameAddress}
                        trackColor={{ true: C.primary, false: '#D1D5DB' }}
                        thumbColor={C.white}
                      />
                    </View>
                    {!sameAddress && (
                      <>
                        {F('Permanent Address', 'permanentAddress', {
                          placeholder: 'House no., street, area',
                          multiline: true,
                        })}
                        {AddressBlock('permanent')}
                      </>
                    )}
                    <View style={{ gap: 12 }}>
                      <View>
                        {F('PAN Number', 'panNumber', {
                          placeholder: 'ABCDE1234F',
                          autoCapitalize: 'characters',
                          maxLength: 10,
                        })}
                      </View>
                      <View>
                        {F('Aadhar Number', 'aadharNumber', {
                          placeholder: '12-digit Aadhar',
                          keyboardType: 'numeric',
                          maxLength: 12,
                        })}
                      </View>
                    </View>
                    {(
                      [
                        ['panDoc', 'PAN Document'],
                        ['aadhaarDoc', 'Aadhaar Document'],
                        ['resumeDoc', 'Resume / CV'],
                      ] as [DocKey, string][]
                    ).map(([k, label]) => (
                      <View key={k}>
                        <FieldLabel icon={FileText} text={label} optional />
                        <TouchableOpacity
                          style={[
                            styles.fieldInput,
                            {
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 8,
                            },
                          ]}
                          onPress={() => pickDoc(k)}
                        >
                          <Text
                            numberOfLines={1}
                            style={{
                              flex: 1,
                              color: docFiles[k] ? C.black : C.textLight,
                            }}
                          >
                            {docFiles[k]
                              ? docFiles[k]!.name
                              : (editingEmp as any)?.[k]
                              ? 'Uploaded - tap to replace'
                              : 'Tap to upload (PDF/JPG/PNG, max 5MB)'}
                          </Text>
                          {docFiles[k] ? (
                            <TouchableOpacity
                              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                              onPress={() =>
                                setDocFiles(p => {
                                  const n = { ...p };
                                  delete n[k];
                                  return n;
                                })
                              }
                            >
                              <X size={16} color={C.danger} />
                            </TouchableOpacity>
                          ) : (
                            <Upload size={16} color={C.textMuted} />
                          )}
                        </TouchableOpacity>
                      </View>
                    ))}
                    <View style={{ gap: 12 }}>
                      <View>
                        {F('Father Name', 'fatherName', {
                          placeholder: "Father's name",
                        })}
                      </View>
                      <View>
                        {F('Mother Name', 'motherName', {
                          placeholder: "Mother's name",
                        })}
                      </View>
                    </View>
                    <View style={{ gap: 12 }}>
                      <View>
                        <FieldLabel
                          icon={HeartHandshake}
                          text="Marital Status"
                          optional
                        />
                        <PickerField
                          title="Select marital status"
                          value={form.maritalStatus}
                          placeholder="Marital Status"
                          options={[
                            { value: 'single', label: 'Single' },
                            { value: 'married', label: 'Married' },
                            { value: 'divorced', label: 'Divorced' },
                            { value: 'widowed', label: 'Widowed' },
                          ]}
                          onChange={v => {
                            setForm(p => ({ ...p, maritalStatus: v }));
                            setFormDirty(true);
                          }}
                        />
                      </View>

                      <View>
                        <FieldLabel
                          icon={Droplet}
                          text="Blood Group"
                          optional
                        />
                        <PickerField
                          title="Select blood group"
                          value={form.bloodGroup}
                          placeholder="Blood Group"
                          options={[
                            { value: 'A+', label: 'A+' },
                            { value: 'A-', label: 'A-' },
                            { value: 'B+', label: 'B+' },
                            { value: 'B-', label: 'B-' },
                            { value: 'O+', label: 'O+' },
                            { value: 'O-', label: 'O-' },
                            { value: 'AB+', label: 'AB+' },
                            { value: 'AB-', label: 'AB-' },
                          ]}
                          onChange={v => {
                            setForm(p => ({ ...p, bloodGroup: v }));
                            setFormDirty(true);
                          }}
                        />
                      </View>
                    </View>

                    {form.maritalStatus === 'married' &&
                      F('Spouse Name', 'spouseName', {
                        placeholder: "Spouse's name",
                      })}
                    {form.maritalStatus === 'married' && (
                      <DatePickerField
                        label="Marriage Anniversary"
                        icon={HeartHandshake}
                        optional
                        value={form.marriageAnniversary}
                        onChange={v => {
                          setForm(p => ({ ...p, marriageAnniversary: v }));
                          setFormDirty(true);
                        }}
                      />
                    )}
                    <View>
                      <FieldLabel
                        icon={Phone}
                        text="Alternate Phone"
                        optional
                      />
                      <PhoneField
                        value={form.alternatePhone}
                        onChange={v => {
                          setForm(p => ({ ...p, alternatePhone: v }));
                          setFormDirty(true);
                        }}
                        placeholder="Alternate number"
                      />
                    </View>

                    {F('Qualification', 'qualification', {
                      placeholder: 'e.g. B.Tech, MBA',
                    })}
                    <View style={{ gap: 12 }}>
                      <View>
                        {F('Total Experience', 'totalExperience', {
                          placeholder: 'e.g. 3 years',
                        })}
                      </View>
                      <View>
                        {F('Previous Company', 'previousCompany', {
                          placeholder: 'Last employer name',
                        })}
                      </View>
                    </View>

                    <View style={styles.sectionDivider}>
                      <Text style={styles.sectionDividerText}>
                        Bank Details
                      </Text>
                    </View>
                    {F('Account Holder Name', 'accountHolderName', {
                      placeholder: 'As per bank records',
                    })}
                    {F('Bank Account Number', 'bankAccountNumber', {
                      placeholder: 'Account number',
                      keyboardType: 'numeric',
                    })}
                    {F('IFSC Code', 'ifscCode', {
                      placeholder: 'e.g. SBIN0001234',
                      autoCapitalize: 'characters',
                    })}
                    {(() => {
                      const isOther =
                        form.bankOther ||
                        (!!form.bankName && !BANKS.includes(form.bankName));
                      return (
                        <>
                          <View>
                            <FieldLabel
                              icon={Landmark}
                              text="Bank Name"
                              optional
                            />
                            <PickerField
                              title="Select bank"
                              value={isOther ? BANK_OTHER : form.bankName}
                              placeholder="Select bank"
                              options={[
                                ...Array.from(new Set(BANKS)).map(b => ({
                                  value: b,
                                  label: b,
                                })),
                                { value: BANK_OTHER, label: 'Other' },
                              ]}
                              onChange={v => {
                                setForm(p =>
                                  v === BANK_OTHER
                                    ? { ...p, bankOther: true, bankName: '' }
                                    : { ...p, bankOther: false, bankName: v },
                                );
                                setFormDirty(true);
                              }}
                            />
                          </View>
                          {isOther &&
                            F('Other Bank Name', 'bankName', {
                              placeholder: 'Type the bank name',
                            })}
                        </>
                      );
                    })()}
                  </>
                )}

                {activeTab === TABS.length - 1 && !editingEmp && (
                  <OfferLetterOption
                    draft={{ ...form, salary: form.monthlySalary }}
                    value={offer}
                    onChange={setOffer}
                  />
                )}

                {/* Nav + Submit */}
                <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                  {activeTab > 0 && (
                    <TouchableOpacity
                      style={styles.navBtn}
                      onPress={() => setActiveTab(p => p - 1)}
                    >
                      <Text style={styles.navBtnText}>← Previous</Text>
                    </TouchableOpacity>
                  )}
                  {activeTab < TABS.length - 1 ? (
                    <TouchableOpacity
                      style={[styles.submitBtn, { flex: 1 }]}
                      onPress={() => setActiveTab(p => p + 1)}
                    >
                      <Text style={styles.submitBtnText}>Next →</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={[styles.submitBtn, { flex: 1 }]}
                      onPress={handleSave}
                      disabled={saving}
                    >
                      {saving ? (
                        <ActivityIndicator color={C.white} />
                      ) : (
                        <>
                          <Check size={16} color={C.white} />
                          <Text style={styles.submitBtnText}>
                            {editingEmp ? 'Update Employee' : 'Create Employee'}
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  )}
                </View>
              </ScrollView>
            </SafeAreaView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

type InfoRow = [React.ComponentType<any>, string, string | undefined];

function InfoSection({
  title,
  icon: HeaderIcon,
  rows,
  hideEmpty,
}: {
  title: string;
  icon: React.ComponentType<any>;
  rows: InfoRow[];
  hideEmpty?: boolean;
}) {
  const visible = hideEmpty ? rows.filter(r => !!r[2]) : rows;
  if (hideEmpty && visible.length === 0) return null;
  return (
    <View style={{ gap: 8 }}>
      <View style={styles.infoSectionHeader}>
        <HeaderIcon size={14} color={C.primary} />
        <Text style={styles.infoSectionTitle}>{title}</Text>
      </View>
      {visible.map(([Icon, label, value]) => (
        <View key={label} style={styles.infoRowCard}>
          <View style={styles.infoRowIcon}>
            <Icon size={16} color={C.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.infoRowLabel}>{label}</Text>
            <Text style={styles.infoRowValue}>{value || '—'}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  toggleLabel: { fontSize: 13, fontWeight: '600', color: C.black },
  toggleDesc: { fontSize: 11, color: '#6B7280', marginTop: 1 },
  safe: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: C.white,
    borderBottomWidth: 2,
    borderBottomColor: C.black,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerTitle: { fontSize: 20, fontWeight: '400', color: C.black },
  addBtn: { padding: 4 },
  loader: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', paddingTop: 60, gap: 12 },
  emptyText: { fontSize: 14, fontWeight: '400', color: C.textMuted },
  colWrapper: { gap: 12 },
  cardCol: { flex: 1 },
  // Employees table
  tHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 2,
    borderColor: C.black,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
  },
  tHeadText: {
    fontSize: 10,
    color: C.textMuted,
    textTransform: 'capitalize',
    letterSpacing: 0.6,
    fontWeight: '400',
  },
  tRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 10,
    backgroundColor: C.white,
    borderLeftWidth: 2,
    borderRightWidth: 2,
    borderColor: C.black,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  tFoot: {
    height: 8,
    backgroundColor: C.white,
    borderWidth: 2,
    borderTopWidth: 0,
    borderColor: C.black,
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
  },
  tDetail: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    padding: 12,
    backgroundColor: '#F8FAFC',
    borderLeftWidth: 2,
    borderRightWidth: 2,
    borderColor: C.black,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  tDetailItem: { width: '47%', gap: 4, alignItems: 'flex-start' },
  tDetailLabel: {
    fontSize: 9,
    color: C.textMuted,
    textTransform: 'capitalize',
    letterSpacing: 0.6,
  },
  tEmpCell: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  tAvatar: { width: 36, height: 36, borderRadius: 18 },
  tAvatarSm: { width: 32, height: 32, borderRadius: 16 },
  tText: { fontSize: 12, color: C.black, fontWeight: '400' },
  tIconText: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tActionBtn: { width: 28, height: 28, borderRadius: 14 },
  tMoreBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowMenuOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  rowMenuTitle: {
    fontSize: 12,
    color: C.textMuted,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 4,
    textTransform: 'capitalize',
    letterSpacing: 0.5,
  },
  card: {
    backgroundColor: C.white,
    borderWidth: 2,
    borderRadius: 8,
    borderRightWidth: 5,
    borderBottomWidth: 5,
    borderRightColor: '#0A0A0A',
    borderBottomColor: '#0A0A0A',
    borderColor: C.black,
    padding: 14,
  },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start' },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: C.black,
  },
  avatarImg: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: C.black,
  },
  avatarText: { color: C.white, fontWeight: '400', fontSize: 14 },
  empName: { fontSize: 15, fontWeight: '400', color: C.black },
  empCode: { fontSize: 11, color: '#94A3B8', marginTop: 1 },
  empIdChip: {
    alignSelf: 'flex-start',
    fontSize: 11,
    fontWeight: '400',
    color: '#475569',
    backgroundColor: '#F1F5F9',
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    paddingHorizontal: 6,
    paddingVertical: 1,
    marginBottom: 3,
  },
  menuOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.25)',
    alignItems: 'flex-end',
    paddingTop: 96,
    paddingHorizontal: 12,
  },
  menuSheet: {
    minWidth: 230,
    borderWidth: 2,
    borderRadius: 8,
    borderRightWidth: 4,
    borderBottomWidth: 4,
    borderColor: C.black,
    backgroundColor: C.white,
    paddingVertical: 4,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  menuText: { fontSize: 14, color: C.black },
  bulkBar: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#EFF6FF',
    borderBottomWidth: 2,
    borderBottomColor: C.black,
  },
  bulkText: { fontWeight: '400', fontSize: 12, color: C.black },
  bulkLink: { fontWeight: '400', fontSize: 12, color: C.primary },
  bulkBtn: {
    borderWidth: 2,
    borderColor: C.black,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  bulkBtnText: { color: C.white, fontWeight: '400', fontSize: 11 },
  empDesig: {
    fontSize: 12,
    color: C.textMuted,
    fontWeight: '400',
    marginTop: 1,
  },
  statusBadge: {
    borderWidth: 2,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  statusText: { fontSize: 9, fontWeight: '400' },
  editBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: C.primary,
    backgroundColor: C.primary + '14',
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: C.danger,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardMeta: {
    marginTop: 10,
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'stretch',
    gap: 6,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderWidth: 2,
    borderRightWidth: 4,
    borderBottomWidth: 4,
    borderColor: C.black,
    borderRadius: 6,
    backgroundColor: C.white,
  },
  metaText: { fontSize: 11, color: C.black, fontWeight: '400', flexShrink: 1 },
  cardBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
  },
  typePill: {
    borderWidth: 2,
    borderRadius: 8,
    borderColor: C.primary,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  typePillText: { fontSize: 9, fontWeight: '400', color: C.primary },
  loanBadge: {
    backgroundColor: '#FEF2F2',
    borderWidth: 2,
    borderColor: C.danger,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginTop: 4,
    alignSelf: 'flex-start',
  },
  loanBadgeText: { fontSize: 12, fontWeight: '400', color: C.danger },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    backgroundColor: C.white,
    borderBottomWidth: 2,
    borderBottomColor: C.black,
  },
  modalTitle: { fontSize: 20, fontWeight: '400', color: C.black },
  tabBar: {
    flexDirection: 'row',
    height: 40,
    backgroundColor: C.white,
    borderBottomWidth: 2,
    borderBottomColor: C.black,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
  },
  tabItemActive: { borderBottomColor: C.primary },
  tabText: {
    fontSize: 12,
    fontWeight: '400',
    color: C.textMuted,
    textTransform: 'capitalize',
    textAlign: 'center',
  },
  tabTextActive: { color: C.primary, fontWeight: '400' },
  photoPicker: { alignItems: 'center', paddingVertical: 8 },
  photoWrap: { position: 'relative' },
  photoImg: {
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 2,
    borderColor: C.black,
  },
  photoPlaceholder: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: C.primary,
    borderWidth: 2,
    borderColor: C.black,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoInitials: { color: C.white, fontSize: 28, fontWeight: '400' },
  photoEditBadge: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    backgroundColor: C.black,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoEditText: { color: C.white, fontSize: 7, fontWeight: '400' },
  photoHint: { fontSize: 11, color: C.black, fontWeight: '400', marginTop: 8 },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '400',
    textTransform: 'capitalize',
    color: C.black,
    marginBottom: 5,
    letterSpacing: 0.5,
  },
  fieldError: {
    fontSize: 11,
    color: C.danger,
    fontWeight: '400',
    marginTop: 3,
    marginLeft: 2,
  },
  fieldInput: {
    borderWidth: 2,
    borderRadius: 8,
    borderRightWidth: 5,
    borderBottomWidth: 5,
    borderRightColor: '#0A0A0A',
    borderBottomColor: '#0A0A0A',
    borderColor: C.black,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    fontWeight: '400',
    color: C.black,
    backgroundColor: C.white,
  },
  selChip: {
    borderWidth: 2,
    borderRadius: 8,
    borderColor: C.black,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  selChipActive: { backgroundColor: C.primary },
  selChipText: { fontSize: 11, fontWeight: '400', color: C.black },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderWidth: 2,
    borderRadius: 8,
    borderColor: C.black,
    backgroundColor: C.white,
  },
  toggleHint: {
    fontSize: 11,
    color: C.textMuted,
    fontWeight: '400',
    marginTop: 1,
  },
  sectionDivider: {
    borderBottomWidth: 2,
    borderBottomColor: C.black,
    paddingBottom: 6,
  },
  sectionDividerText: {
    fontSize: 11,
    fontWeight: '400',
    color: C.black,
    textTransform: 'capitalize',
    letterSpacing: 1,
  },
  navBtn: {
    borderWidth: 2,
    borderRadius: 8,
    borderRightWidth: 5,
    borderBottomWidth: 5,
    borderRightColor: '#0A0A0A',
    borderBottomColor: '#0A0A0A',
    borderColor: C.black,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.white,
  },
  navBtnText: { fontWeight: '400', fontSize: 13, color: C.black },
  submitBtn: {
    backgroundColor: C.primary,
    borderWidth: 2,
    borderRadius: 8,
    borderRightWidth: 5,
    borderBottomWidth: 5,
    borderRightColor: '#0A0A0A',
    borderBottomColor: '#0A0A0A',
    borderColor: C.black,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  submitBtnText: {
    color: C.white,
    fontWeight: '400',
    fontSize: 14,
    textTransform: 'capitalize',
  },
  actionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 8,
  },
  actionCell: {
    width: '47%',
    borderWidth: 2,
    borderRadius: 8,
    borderRightWidth: 5,
    borderBottomWidth: 5,
    borderRightColor: '#0A0A0A',
    borderBottomColor: '#0A0A0A',
    borderColor: C.black,
    backgroundColor: C.white,
    padding: 12,
    alignItems: 'center',
    gap: 8,
  },
  actionIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: {
    fontSize: 11,
    fontWeight: '400',
    color: C.black,
    textAlign: 'center',
    textTransform: 'capitalize',
    letterSpacing: 0.3,
  },
  infoSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 2,
    borderRadius: 8,
    borderRightWidth: 5,
    borderBottomWidth: 5,
    borderRightColor: '#0A0A0A',
    borderBottomColor: '#0A0A0A',
    borderColor: C.black,
    backgroundColor: C.primary + '10',
  },
  infoRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 2,
    borderRadius: 8,
    borderRightWidth: 5,
    borderBottomWidth: 5,
    borderRightColor: '#0A0A0A',
    borderBottomColor: '#0A0A0A',
    borderColor: C.black,
    backgroundColor: C.white,
  },
  infoRowIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.primary + '14',
  },
  infoRowLabel: {
    fontSize: 10,
    fontWeight: '400',
    color: C.textMuted,
    textTransform: 'capitalize',
    letterSpacing: 0.4,
  },
  infoRowValue: {
    fontSize: 14,
    fontWeight: '400',
    color: C.black,
    marginTop: 1,
  },
  infoSectionTitle: {
    fontSize: 11,
    fontWeight: '400',
    color: C.black,
    textTransform: 'capitalize',
    letterSpacing: 0.5,
  },
});
