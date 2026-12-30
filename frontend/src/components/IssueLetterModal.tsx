import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { employeeAPI, offerLetterAPI } from "@/services/api";
import { openLetterPdf, sentSummary, type Channel } from "@/components/OfferLetterOption";

const escapeHtml = (s: string) =>
  s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

// For letters the PDF can't print (Hindi etc.): the browser's own print dialog, plain page.
function printLetter(title: string, content: string) {
  const w = window.open("", "_blank");
  if (!w) return alert("Allow pop-ups to print the letter.");
  w.document.write(
    `<!doctype html><meta charset="utf-8"><title>${escapeHtml(title)}</title>` +
      `<body style="font:14px/1.6 Arial,sans-serif;margin:48px;white-space:pre-wrap">${escapeHtml(content)}`,
  );
  w.document.close();
  w.focus();
  w.print();
}

export default function IssueLetterModal({
  template,
  onClose,
}: {
  template: { _id: string; name: string };
  onClose: () => void;
}) {
  const [employees, setEmployees] = useState<any[]>([]);
  const [employeeId, setEmployeeId] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [fields, setFields] = useState<string[]>([]);
  const [result, setResult] = useState({ content: "", missing: [] as string[] });
  const [busy, setBusy] = useState(false);
  const [send, setSend] = useState<Channel[]>([]);
  const employee = employees.find((e) => e._id === employeeId);

  useEffect(() => {
    employeeAPI
      .getAll({ limit: "5000" })
      .then((r: any) => setEmployees(r.data || []))
      .catch((e: any) => alert(e.message));
  }, []);

  useEffect(() => {
    let stale = false;
    const t = setTimeout(() => {
      offerLetterAPI
        .issue(template._id, { employeeId: employeeId || undefined, values })
        .then((r: any) => {
          if (stale) return;
          setResult(r.data);
          // Keep a box on screen once it has appeared, so typing doesn't remove it.
          setFields((f) => [...new Set([...f, ...r.data.missing])]);
        })
        .catch((e: any) => !stale && alert(e.message));
    }, 300);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [template._id, employeeId, values]);

  const save = async () => {
    setBusy(true);
    try {
      const r: any = await offerLetterAPI.issue(template._id, { employeeId, values, save: true, send });
      alert(`Letter saved in the employee's documents.${sentSummary(r.data.sent)}`);
      onClose();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  };

  const incomplete = !result.content || result.missing.length > 0;

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="border-2 bg-white w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between p-5 border-b-2 border-black">
          <h3 className="font-bold text-lg">Issue: {template.name}</h3>
          <button onClick={onClose}>
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5 space-y-3 flex-1 overflow-y-auto">
          <select
            value={employeeId}
            onChange={(e) => {
              setEmployeeId(e.target.value);
              setValues({});
              setFields([]);
              setSend([]);
            }}
            className="w-full border-2 border-black px-3 py-2 text-sm bg-white"
          >
            <option value="">New candidate (type details below)</option>
            {employees.map((e) => (
              <option key={e._id} value={e._id}>
                {e.firstName} {e.lastName} ({e.employeeId})
                {e.status && e.status !== "active" ? ` - ${e.status}` : ""}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            {fields.map((k) => (
              <input
                key={k}
                value={values[k] || ""}
                onChange={(e) => setValues({ ...values, [k]: e.target.value })}
                placeholder={k}
                aria-label={k}
                className="border-2 border-black px-3 py-2 text-sm"
              />
            ))}
          </div>
          <pre className="text-sm whitespace-pre-wrap border-2 border-black p-3">
            {result.content}
          </pre>
        </div>
        {employee && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-5 pt-3 text-sm">
            <span className="font-bold">Also send on</span>
            {(
              [
                ["whatsapp", "WhatsApp", employee.phone],
                ["email", "Email", employee.personalEmail || employee.email],
              ] as [Channel, string, string | undefined][]
            ).map(([id, name, to]) => (
              <label key={id} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  disabled={!to}
                  checked={send.includes(id)}
                  onChange={(e) =>
                    setSend(e.target.checked ? [...send, id] : send.filter((c) => c !== id))
                  }
                />
                {name} ({to || "not added"})
              </label>
            ))}
          </div>
        )}
        <div className="flex gap-3 p-5 border-t-2 border-black">
          <button
            disabled={incomplete}
            onClick={() =>
              openLetterPdf(template._id, { employeeId: employeeId || undefined, values }).catch((e: any) =>
                /English letters only/.test(e.message)
                  ? printLetter(template.name, result.content)
                  : alert(e.message),
              )
            }
            className="flex-1 bg-[#024BAB] text-white border-2 border-black py-2.5 text-sm font-bold disabled:opacity-40"
          >
            Print / Save PDF
          </button>
          <button
            disabled={incomplete || !employeeId || busy}
            onClick={save}
            className="flex-1 border-2 border-black py-2.5 text-sm font-bold disabled:opacity-40"
          >
            {busy ? "Please wait…" : send.length ? "Save & Send" : "Save to Employee Documents"}
          </button>
        </div>
      </div>
    </div>
  );
}
