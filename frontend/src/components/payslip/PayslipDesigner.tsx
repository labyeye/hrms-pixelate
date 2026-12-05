import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import { settingsAPI } from "@/services/api";
import { useToast } from "@/hooks/use-toast";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

type El = {
  kind: "field" | "text" | "logo" | "line";
  field: string;
  text: string;
  x: number;
  y: number; // text baseline, points from the top
  w: number;
  size: number;
  bold: boolean;
  color: string;
  align: "left" | "center" | "right";
  spacing: number;
};
type Template = { bg: string; elements: El[] };

const blankEl = (over: Partial<El>): El => ({
  kind: "text",
  field: "",
  text: "",
  x: 40,
  y: 40,
  w: 0,
  size: 11,
  bold: false,
  color: "#000000",
  align: "left",
  spacing: 0,
  ...over,
});

const btn = "border-2 border-black px-3 py-1.5 text-xs font-bold bg-white hover:bg-[#024BAB]/10 disabled:opacity-50";
const input = "w-full border-2 border-black px-2 py-1 text-xs bg-white";

export function PayslipDesigner() {
  const { toast } = useToast();
  const [tpl, setTpl] = useState<Template | null>(null);
  const [meta, setMeta] = useState<{ fields: Record<string, string>; sample: Record<string, string>; def: Template }>();
  const [sel, setSel] = useState<number | null>(null);
  const [page, setPage] = useState({ w: 595, h: 842 });
  const [scale, setScale] = useState(1);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const drag = useRef<{ i: number; sx: number; sy: number; x: number; y: number } | null>(null);

  const fail = (e: any) => toast({ title: "Payslip designer", description: e.message, variant: "destructive" });

  useEffect(() => {
    settingsAPI
      .payslipTemplate()
      .then(({ data }) => {
        setTpl(data.template);
        setMeta({ fields: data.fields, sample: data.sample, def: data.defaultTemplate });
      })
      .catch(fail);
  }, []);

  // Background: the server renders it (no elements), pdf.js paints it on the canvas.
  const bg = tpl?.bg;
  useEffect(() => {
    if (!bg) return;
    let stale = false;
    (async () => {
      const bytes = await settingsAPI.payslipPreview({ bg, elements: [] });
      const doc = await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise;
      const p = await doc.getPage(1);
      if (stale || !canvas.current) return;
      const base = p.getViewport({ scale: 1 });
      const fit = Math.min(1.6, (wrap.current?.clientWidth || base.width) / base.width);
      const viewport = p.getViewport({ scale: fit * 2 });
      const c = canvas.current;
      c.width = viewport.width;
      c.height = viewport.height;
      setPage({ w: base.width, h: base.height });
      setScale(fit);
      await p.render({ canvasContext: c.getContext("2d")!, canvas: c, viewport }).promise;
    })().catch(fail);
    return () => {
      stale = true;
    };
  }, [bg]);

  if (!tpl || !meta) return <p className="text-sm">Loading…</p>;

  const change = (next: Template) => {
    setTpl(next);
    setDirty(true);
  };
  const patch = (i: number, p: Partial<El>) =>
    change({ ...tpl, elements: tpl.elements.map((e, j) => (j === i ? { ...e, ...p } : e)) });
  const add = (over: Partial<El>) => {
    change({ ...tpl, elements: [...tpl.elements, blankEl(over)] });
    setSel(tpl.elements.length);
  };
  const remove = (i: number) => {
    change({ ...tpl, elements: tpl.elements.filter((_, j) => j !== i) });
    setSel(null);
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const save = (template: Template | null) =>
    run(async () => {
      await settingsAPI.update({ payslipTemplate: template });
      if (!template) setTpl(meta.def);
      setDirty(false);
      toast({ title: template ? "Payslip design saved" : "Default cheque restored" });
    });

  const preview = () => {
    const tab = window.open("", "_blank"); // open inside the click, or popup blockers stop it
    run(async () => {
      const bytes = await settingsAPI.payslipPreview(tpl);
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      if (tab) tab.location.href = url;
    });
  };

  const el = sel === null ? null : tpl.elements[sel];
  const label = (e: El) =>
    e.kind === "logo" ? "LOGO" : e.kind === "line" ? "" : e.kind === "text" ? e.text || "Text" : e.text + (meta.sample[e.field] ?? "");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className={`${btn} cursor-pointer`}>
          Upload your design (PDF / PNG / JPG)
          <input
            type="file"
            accept="application/pdf,image/png,image/jpeg"
            className="hidden"
            onChange={(ev) => {
              const file = ev.target.files?.[0];
              ev.target.value = "";
              if (file) run(async () => change({ ...tpl, bg: await settingsAPI.uploadPayslipBackground(file) }));
            }}
          />
        </label>
        <button className={btn} onClick={() => change({ ...tpl, bg: "blank" })}>Blank A4</button>
        <button className={btn} onClick={() => change({ ...tpl, bg: "cheque" })}>Cheque</button>
        <span className="flex-1" />
        <button className={btn} disabled={busy} onClick={preview}>Preview PDF</button>
        <button className={btn} disabled={busy} onClick={() => confirm("Remove your design and use the default cheque?") && save(null)}>Reset</button>
        <button className={`${btn} !bg-[#024BAB] text-white`} disabled={busy || !dirty} onClick={() => save(tpl)}>Save design</button>
      </div>
      <p className="text-xs text-gray-600">
        Add a value, then drag it where it should print. Arrow keys move the selected item (Shift = 10 pt), Delete removes it. Saved design is used for WhatsApp and downloads.
      </p>

      <div className="flex flex-col lg:flex-row gap-3">
        <div ref={wrap} className="flex-1 min-w-0 overflow-auto bg-gray-100 p-2">
          <div
            className="relative bg-white shadow mx-auto select-none outline-none"
            style={{ width: page.w * scale, height: page.h * scale }}
            tabIndex={0}
            onPointerDown={() => setSel(null)}
            onKeyDown={(ev) => {
              if (sel === null || !el) return;
              const step = ev.shiftKey ? 10 : 1;
              const move: Record<string, [number, number]> = {
                ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
              };
              if (move[ev.key]) {
                ev.preventDefault();
                patch(sel, { x: el.x + move[ev.key][0], y: el.y + move[ev.key][1] });
              } else if (ev.key === "Delete" || ev.key === "Backspace") remove(sel);
            }}
          >
            <canvas ref={canvas} className="absolute inset-0 w-full h-full" />
            {tpl.elements.map((e, i) => {
              const isText = e.kind === "text" || e.kind === "field";
              const shift = isText && !e.spacing ? (e.align === "right" ? "-100%" : e.align === "center" ? "-50%" : "0") : "0";
              return (
                <div
                  key={i}
                  className={`absolute cursor-move touch-none ${sel === i ? "outline outline-2 outline-[#024BAB]" : "hover:outline hover:outline-1 hover:outline-dashed"}`}
                  style={{
                    left: e.x * scale,
                    top: (isText ? e.y - e.size * 0.8 : e.y) * scale,
                    transform: `translateX(${shift})`,
                    fontFamily: "Helvetica, Arial, sans-serif",
                    fontSize: e.size * scale,
                    lineHeight: 1.27,
                    fontWeight: e.bold ? 700 : 400,
                    color: e.color,
                    textAlign: e.align,
                    width: e.kind === "logo" || e.kind === "line" ? (e.w || (e.kind === "logo" ? 60 : 100)) * scale : e.w ? e.w * scale : undefined,
                    height: e.kind === "logo" ? (e.w || 60) * scale : undefined,
                    whiteSpace: e.w ? "normal" : "pre",
                    borderTop: e.kind === "line" ? `2px solid ${e.color}` : undefined,
                    minHeight: e.kind === "line" ? 6 : undefined,
                    background: e.kind === "logo" ? "rgba(2,75,171,.12)" : undefined,
                  }}
                  onPointerDown={(ev) => {
                    ev.stopPropagation();
                    (ev.currentTarget.parentElement as HTMLElement).focus();
                    ev.currentTarget.setPointerCapture(ev.pointerId);
                    setSel(i);
                    drag.current = { i, sx: ev.clientX, sy: ev.clientY, x: e.x, y: e.y };
                  }}
                  onPointerMove={(ev) => {
                    const d = drag.current;
                    if (!d || d.i !== i) return;
                    patch(i, {
                      x: Math.max(0, Math.round(d.x + (ev.clientX - d.sx) / scale)),
                      y: Math.max(0, Math.round(d.y + (ev.clientY - d.sy) / scale)),
                    });
                  }}
                  onPointerUp={() => (drag.current = null)}
                >
                  {e.spacing
                    ? [...label(e)].map((c, j) => (
                        <span key={j} style={{ display: "inline-block", width: e.spacing * scale }}>{c}</span>
                      ))
                    : label(e)}
                </div>
              );
            })}
          </div>
        </div>

        <div className="w-full lg:w-64 space-y-3 text-xs">
          <div>
            <p className="font-bold mb-1">Add</p>
            <select className={input} value="" onChange={(ev) => add({ kind: "field", field: ev.target.value })}>
              <option value="" disabled>Salary / employee value…</option>
              {Object.entries(meta.fields).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
            <div className="flex gap-1 mt-1">
              <button className={btn} onClick={() => add({ kind: "text", text: "Label" })}>Text</button>
              <button className={btn} onClick={() => add({ kind: "logo", w: 60 })}>Logo</button>
              <button className={btn} onClick={() => add({ kind: "line", w: 200 })}>Line</button>
            </div>
          </div>

          {el && sel !== null && (
            <div className="border-2 border-black p-2 space-y-2">
              <p className="font-bold">{el.kind === "field" ? meta.fields[el.field] : el.kind.toUpperCase()}</p>
              {(el.kind === "text" || el.kind === "field") && (
                <label className="block">
                  {el.kind === "field" ? "Text before the value" : "Text"}
                  <input className={input} value={el.text} maxLength={300} onChange={(ev) => patch(sel, { text: ev.target.value })} />
                </label>
              )}
              <div className="grid grid-cols-2 gap-2">
                {([
                  ["x", "X"],
                  ["y", "Y"],
                  ["w", el.kind === "logo" || el.kind === "line" ? "Width" : "Wrap width"],
                  ["size", "Font size"],
                  ["spacing", "Letter boxes"],
                ] as const).map(([key, name]) => (
                  <label key={key}>
                    {name}
                    <input type="number" min={0} className={input} value={el[key]} onChange={(ev) => patch(sel, { [key]: Number(ev.target.value) })} />
                  </label>
                ))}
                <label>
                  Colour
                  <input type="color" className="w-full h-7 border-2 border-black" value={el.color} onChange={(ev) => patch(sel, { color: ev.target.value })} />
                </label>
              </div>
              {(el.kind === "text" || el.kind === "field") && (
                <div className="flex gap-2">
                  <select className={input} value={el.align} onChange={(ev) => patch(sel, { align: ev.target.value as El["align"] })}>
                    <option value="left">Left</option>
                    <option value="center">Center</option>
                    <option value="right">Right</option>
                  </select>
                  <button className={`${btn} ${el.bold ? "!bg-[#024BAB] text-white" : ""}`} onClick={() => patch(sel, { bold: !el.bold })}>B</button>
                </div>
              )}
              <button className={`${btn} w-full text-red-600`} onClick={() => remove(sel)}>Remove</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
