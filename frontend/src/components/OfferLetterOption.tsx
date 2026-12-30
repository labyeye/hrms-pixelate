import { useEffect, useState } from "react";
import { offerLetterAPI } from "@/services/api";

export type Channel = "whatsapp" | "email";
export type OfferLetterChoice = { templateId: string; send: Channel[] };

/** Opens the designed PDF in a new tab. Throws the server's reason (missing values, non-English text). */
export async function openLetterPdf(templateId: string, body: object) {
  const tab = window.open("", "_blank"); // open inside the click, or popup blockers stop it
  try {
    const url = URL.createObjectURL(await offerLetterAPI.pdf(templateId, body));
    if (tab) tab.location.href = url;
  } catch (e) {
    tab?.close();
    throw e;
  }
}

/** " Sent on WhatsApp. Email not sent: <reason>." */
export const sentSummary = (sent: Partial<Record<Channel, { ok: boolean; error?: string }>> = {}) =>
  Object.entries(sent)
    .map(([c, r]) => {
      const name = c === "whatsapp" ? "WhatsApp" : "Email";
      return r.ok ? ` Sent on ${name}.` : ` ${name} not sent: ${r.error}.`;
    })
    .join("");

/** The optional "Send offer letter" box on the Add Employee form. value null = not wanted. */
export function OfferLetterOption({
  draft,
  value,
  onChange,
}: {
  draft: Record<string, any>; // the form as it stands
  value: OfferLetterChoice | null;
  onChange: (v: OfferLetterChoice | null) => void;
}) {
  const [templates, setTemplates] = useState<any[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    offerLetterAPI
      .getAll()
      .then((r: any) => setTemplates(r.data || []))
      .catch((e: any) => setError(e.message));
  }, []);

  const preferred = templates.find((t) => /offer/i.test(t.name)) || templates[0];
  const to = { whatsapp: draft.phone, email: draft.personalEmail || draft.email };

  return (
    <div className="mt-6 border-2 border-black p-4 space-y-3">
      <label className="flex items-center gap-2 text-sm font-bold">
        <input
          type="checkbox"
          checked={!!value}
          disabled={!preferred}
          onChange={(e) => {
            setError("");
            onChange(e.target.checked ? { templateId: preferred._id, send: [] } : null);
          }}
        />
        Make an offer letter for this employee (optional)
      </label>
      {value && (
        <>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Letter"
              value={value.templateId}
              onChange={(e) => onChange({ ...value, templateId: e.target.value })}
              className="border-2 border-black px-3 py-2 text-sm bg-white flex-1 min-w-[180px]"
            >
              {templates.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                setError("");
                openLetterPdf(value.templateId, { draft }).catch((e: any) => setError(e.message));
              }}
              className="border-2 border-black px-4 py-2 text-sm font-bold bg-white hover:bg-gray-50"
            >
              Preview
            </button>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {(["whatsapp", "email"] as Channel[]).map((c) => (
              <label key={c} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  disabled={!to[c]}
                  checked={value.send.includes(c) && !!to[c]}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      send: e.target.checked ? [...value.send, c] : value.send.filter((x) => x !== c),
                    })
                  }
                />
                {c === "whatsapp" ? "Send on WhatsApp" : "Send by email"} ({to[c] || "not filled"})
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            The PDF is saved in the employee&apos;s documents when you add them.
          </p>
        </>
      )}
      {error && <p role="alert" className="text-xs font-bold text-red-600">{error}</p>}
    </div>
  );
}
