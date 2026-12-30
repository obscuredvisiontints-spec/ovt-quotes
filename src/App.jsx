import React, { useState, useMemo, useRef, useEffect } from "react";
import { Plus, Trash2, Save, FolderOpen, X, Printer, ChevronRight, Eye, EyeOff, Mail, Download, FileSpreadsheet, Copy, Settings } from "lucide-react";
import jsPDF from "jspdf";
import PhotoAlbum from "./PhotoAlbum.jsx";
import { deleteAlbum, countPhotos } from "./photos.js";

const TEAL = "#00C9C8";
const TEAL_DEEP = "#00918f";
const INK = "#0B0F0F";
const GRAPHITE = "#1a1a1a";
const STEEL = "#6b7280";
const PAPER = "#F7F8F8";

const DEFAULT_FILM_PRESETS = [
  { id: "reflective", group: "Film", label: "Reflective", products: "Silver 20, 30, 40, Bronze 20, 35", rate: 12.50 },
  { id: "dual-neutral", group: "Film", label: "Dual Reflective / Neutral", products: "Visio 5, 15, 25, 35, Nocturna 10, 20, 30, 40", rate: 12.75 },
  { id: "ceramic", group: "Film", label: "Ceramic", products: "Keramos 35, 45, 55", rate: 14.50 },
  { id: "specialty-ceramic", group: "Film", label: "Specialty Ceramic", products: "Clarion 70", rate: 15.50 },
  { id: "exterior", group: "Film", label: "Exterior", products: "Silver Reflective 15, 40, Neutral 20, Clarion 60", rate: 14.50 },
  { id: "decorative", group: "Film", label: "Decorative", products: "Frost, Whiteout, Blackout", rate: 12.25 },
  { id: "fortis-4mil", group: "Protection", label: "Fortis 4mil", products: "Fortis 4mil", rate: 14.50 },
  { id: "fortis-8mil", group: "Protection", label: "Fortis 8mil (Clear, Interior)", products: "Fortis 8mil", rate: 15.00 },
  { id: "fortis-14mil", group: "Protection", label: "Fortis 14mil / 7 Exterior", products: "Fortis 14mil, 7 Exterior", rate: 16.50 },
  { id: "fortis-8mil-premium", group: "Protection", label: "Fortis 8mil Neutral 35 (Tinted)", products: "Fortis 8mil, Neutral 35", rate: 17.50 },
  { id: "fortis-13-frost", group: "Protection", label: "Fortis 13 - Frost", products: "Fortis 13 - Frost", rate: 17.50 },
];

const UNIT_LABELS = {
  flat: "Flat fee",
  linear_ft: "$/linear ft",
  sqft: "$/sq ft",
  equipment_percent: "% of rental cost",
};
const UNIT_QTY_LABELS = {
  flat: "Count",
  linear_ft: "Linear feet",
  sqft: "Sq ft",
  equipment_percent: "Rental cost ($)",
};

const DEFAULT_ADDON_PRESETS = [
  { id: "wet-glaze", name: "Structural Attachment (Wet Glaze)", unit: "linear_ft", rate: 7.50, note: "$6.50–$8.50 per linear ft" },
  { id: "ext-silicone", name: "Exterior Silicone Caulking", unit: "linear_ft", rate: 5.00, note: "$4–$6 per linear ft" },
  { id: "removal-only", name: "Removal Only", unit: "sqft", rate: 6.00, note: "" },
  { id: "removal-retint", name: "Removal & Retint", unit: "sqft", rate: 4.00, note: "" },
  { id: "ladder", name: "Ladder Required", unit: "flat", rate: 100, note: "" },
  { id: "height-20-25", name: "Height Charge 20'-25'", unit: "sqft", rate: 2.00, note: "" },
  { id: "height-30-35", name: "Height Charge 30'-35'", unit: "sqft", rate: 3.00, note: "" },
  { id: "height-35-40", name: "Height Charge 35'-40'", unit: "sqft", rate: 4.00, note: "" },
  { id: "scaffolding", name: "Scaffolding", unit: "flat", rate: 150, note: "" },
  { id: "scissor-lift", name: "Scissor Lift Rental Markup", unit: "equipment_percent", rate: 12, note: "Enter the rental cost — adds this % on top" },
  { id: "difficult-access", name: "Difficult Access", unit: "sqft", rate: 3.50, note: "$2–$5 per sq ft depending on severity" },
];

const uid = () => Math.random().toString(36).slice(2, 10);
// Which film a window counts as: the product you typed in, otherwise the preset.
// Same grouping the roll planner uses, so names match everywhere.
const filmGroupOf = (w, presets) => {
  const typed = (w.filmName || "").trim();
  const preset = presets.find((f) => f.id === w.film);
  return typed ? { key: `p:${typed.toLowerCase()}`, label: typed } : { key: `c:${w.film}`, label: preset?.label || "Film" };
};
// Fresh copies (new ids all the way down) for duplicating rooms and floors.
const cloneWindow = (w) => ({ ...w, id: uid(), addOns: (w.addOns || []).map((a) => ({ ...a, id: uid() })) });
const cloneRoom = (r, suffix = " (copy)") => ({ ...r, id: uid(), name: `${r.name}${suffix}`, windows: r.windows.map(cloneWindow) });
const money = (n) => (isNaN(n) ? "$0.00" : n.toLocaleString("en-CA", { style: "currency", currency: "CAD" }));
const sqftOf = (w) => ((parseFloat(w.width) || 0) * (parseFloat(w.length) || 0) / 144) * (parseInt(w.qty) || 0);
const feetInches = (totalIn) => {
  let feet = Math.floor(totalIn / 12);
  let inches = Math.round(totalIn - feet * 12);
  if (inches === 12) { feet += 1; inches = 0; }
  return `${feet}' ${inches}"`;
};
const perimeterFt = (w) => {
  const width = parseFloat(w.width) || 0;
  const length = parseFloat(w.length) || 0;
  return (2 * (width + length)) / 12;
};
// Linear feet of edge for a window row: one pane's perimeter x the number of panes.
const edgeFt = (w) => perimeterFt(w) * (parseInt(w.qty) || 1);
// Edge length that counts toward totals — same pane count as the sq ft math.
const countedEdgeFt = (w) => perimeterFt(w) * (parseInt(w.qty) || 0);
const autoLinearQty = (w) => {
  const v = edgeFt(w);
  return v > 0 ? Math.round(v * 10) / 10 : "";
};
// Is a linear-foot add-on still following the window's size? New ones are
// flagged as they're created; older ones count as following if they were left
// at the auto-filled value. Typing your own number turns following off.
const isAutoQty = (a, w) => {
  if (a.unit !== "linear_ft") return false;
  if (a.qtyAuto === true) return true;
  if (a.qtyAuto === false) return false;
  const cur = parseFloat(a.qty) || 0;
  return [perimeterFt(w), edgeFt(w)].some((v) => Math.abs(cur - Math.round(v * 10) / 10) < 0.06);
};

// Once a device has its own saved price list, a plain "use what's saved" load
// would permanently hide any new built-in preset added in a future update
// (the saved list simply doesn't know it exists yet). This rebuilds the list
// in the app's defined order, keeps any rate/label edits already made to a
// built-in item, and appends anything genuinely custom onto the end — so new
// built-ins always show up, in the right spot, without losing your edits.
function mergePresets(persisted, defaults) {
  if (!persisted || persisted.length === 0) return defaults;
  const persistedById = new Map(persisted.map((p) => [p.id, p]));
  const merged = defaults.map((d) => (persistedById.has(d.id) ? { ...d, ...persistedById.get(d.id) } : d));
  const defaultIds = new Set(defaults.map((d) => d.id));
  const customExtras = persisted.filter((p) => !defaultIds.has(p.id));
  return [...merged, ...customExtras];
}


const DEFAULT_ROLL_WIDTHS = [36, 48, 60, 72];

// A full roll of film is 100' of linear length.
const ROLL_LENGTH_IN = 1200;
// When a piece is wider than the widest roll, it gets covered with side-by-side
// strips that overlap by this much at each seam.
const SPLICE_OVERLAP_IN = 1;

// Pieces whose shorter side is still wider than the roll can't be cut in one
// pull — they need a splice. Direction matters for these (the long side has to
// run along the roll, with strips side by side across it), so they're broken
// into strips with a locked orientation instead of being free to rotate like
// everything else.
function expandSplicePieces(rawPieces, rollWidth, crossBuffer, rollBuffer) {
  const out = [];
  rawPieces.forEach((p) => {
    const shortSide = Math.min(p.width, p.height);
    const longSide = Math.max(p.width, p.height);
    if (shortSide + crossBuffer <= rollWidth) {
      out.push(p);
      return;
    }
    let needed = shortSide + crossBuffer;
    const strips = [];
    while (needed > rollWidth) {
      strips.push(rollWidth);
      needed = needed - rollWidth + SPLICE_OVERLAP_IN;
    }
    strips.push(needed);
    strips.forEach((stripWidth, k) => {
      out.push({
        ...p,
        id: `${p.id}-s${k + 1}`,
        label: `${p.label} (splice ${k + 1}/${strips.length})`,
        width: stripWidth,
        height: longSide,
        isSplice: true,
        lockOrientation: true,
      });
    });
  });
  return out;
}

// Divides the finished cuts across physical 100' rolls: fill Roll 1 as full as
// possible, and whatever doesn't fit moves on to Roll 2, and so on.
function splitIntoRolls(shelves, kerf) {
  const rolls = [];
  shelves.forEach((shelf) => {
    let target = rolls.find((r) => r.used + shelf.height + (r.shelves.length > 0 ? kerf : 0) <= ROLL_LENGTH_IN);
    if (!target) {
      target = { shelves: [], used: 0 };
      rolls.push(target);
    }
    target.used += shelf.height + (target.shelves.length > 0 ? kerf : 0);
    target.shelves.push(shelf);
  });
  return rolls.map((r) => ({ ...r, unused: Math.max(ROLL_LENGTH_IN - r.used, 0) }));
}

// Waste = film pulled off the roll that doesn't end up as a piece (the hatched
// areas and trim allowance). The unused tail of a 100' roll isn't counted — that
// stays usable stock, it isn't lost.
const rollAreaStats = (roll, rollWidth) => {
  const pieceArea = roll.shelves.reduce((sum, sh) => sum + sh.pieces.reduce((t, p) => t + p.width * p.height, 0), 0) / 144;
  const usedArea = (rollWidth * roll.used) / 144;
  return { pieceArea, usedArea };
};
const plansWaste = (plans) => {
  let usedArea = 0, pieceArea = 0;
  plans.forEach((p) => p.rolls.forEach((r) => {
    const st = rollAreaStats(r, p.width);
    usedArea += st.usedArea;
    pieceArea += st.pieceArea;
  }));
  const wasteArea = Math.max(usedArea - pieceArea, 0);
  return { usedArea, pieceArea, wasteArea, wastePct: usedArea > 0 ? (wasteArea / usedArea) * 100 : 0 };
};

// First-Fit Decreasing Height shelf packing: pieces already have {cross, length} in inches
// (cross = dimension that must sit under the roll width, length = dimension pulled along the roll).
// Professional cut-optimization software (OptiCutter included) allows a piece
// to rotate to whichever orientation wastes the least material, and always
// tries to reuse space on an existing cut before ever starting a new one — a
// new cut is the expensive move, since it always costs extra roll length.
// The old version locked every piece into one fixed orientation before
// packing even started, which is exactly what caused pieces that could fit
// sideways on the current cut to force a wasteful new one instead.
function packShelves(rawPieces, rollWidth, kerf, crossBuffer, rollBuffer, opts = {}) {
  const { sortBy = "maxdim", newShelf = "short", grow = true } = opts;
  const withOrientations = expandSplicePieces(rawPieces, rollWidth, crossBuffer, rollBuffer).map((p) => {
    if (p.lockOrientation) {
      // Spliced strip: direction is fixed — strip width across, long side along the roll.
      return { ...p, orientations: [{ cross: p.width, length: p.height + rollBuffer, across: p.width, along: p.height }] };
    }
    const optA = { cross: p.width + crossBuffer, length: p.height + rollBuffer, across: p.width, along: p.height };
    const optB = { cross: p.height + crossBuffer, length: p.width + rollBuffer, across: p.height, along: p.width };
    let orientations = p.width !== p.height ? [optA, optB] : [optA];
    orientations = orientations.filter((o) => o.cross <= rollWidth);
    if (orientations.length === 0) orientations = [optA.cross <= optB.cross ? optA : optB];
    return { ...p, orientations };
  });

  // Largest pieces first (classic decreasing-size heuristic) — this ordering
  // stays sound regardless of which orientation a piece ultimately uses.
  const sortKey = (p) =>
    sortBy === "area" ? p.width * p.height : sortBy === "mindim" ? Math.min(p.width, p.height) : Math.max(p.width, p.height);
  const sorted = [...withOrientations].sort((a, b) => sortKey(b) - sortKey(a));

  const shelves = [];
  sorted.forEach((p) => {
    // Where this piece costs the least extra film: tucking it into an existing
    // cut costs nothing if it's no longer than that cut, or just the
    // difference if it makes the cut a bit longer. Starting a fresh cut costs
    // the piece's full length. Whichever is cheapest wins, with the tightest
    // fit on width breaking ties.
    let best = null;
    shelves.forEach((shelf) => {
      p.orientations.forEach((orientation) => {
        const addWidth = (shelf.pieces.length > 0 ? kerf : 0) + orientation.cross;
        if (shelf.remaining >= addWidth && (grow || orientation.length <= shelf.height)) {
          const cost = Math.max(0, orientation.length - shelf.height);
          const leftover = shelf.remaining - addWidth;
          if (!best || cost < best.cost - 1e-6 || (Math.abs(cost - best.cost) < 1e-6 && leftover < best.leftover)) {
            best = { shelf, orientation, cost, leftover, addWidth };
          }
        }
      });
    });
    const freshOrientation = p.orientations.reduce(
      (pick, o) => (newShelf === "long" ? (o.length > pick.length ? o : pick) : (o.length < pick.length ? o : pick)),
      p.orientations[0]
    );
    if (best && best.cost <= freshOrientation.length + kerf) {
      best.shelf.pieces.push({ ...p, cross: best.orientation.cross, length: best.orientation.length, across: best.orientation.across, along: best.orientation.along });
      best.shelf.remaining -= best.addWidth;
      best.shelf.height = Math.max(best.shelf.height, best.orientation.length);
    } else {
      shelves.push({ height: freshOrientation.length, remaining: rollWidth - freshOrientation.cross, pieces: [{ ...p, cross: freshOrientation.cross, length: freshOrientation.length, across: freshOrientation.across, along: freshOrientation.along }] });
    }
  });

  const totalLength = shelves.reduce((s, sh, idx) => s + sh.height + (idx > 0 ? kerf : 0), 0);
  return { shelves, totalLength };
}

// No single packing rule wins every time, so — like a real cut optimizer —
// try several (different piece orderings, and starting new cuts either with
// the piece laid short-side-along or long-side-along the roll) and keep
// whichever uses the least film.
function packBest(rawPieces, rollWidth, kerf, crossBuffer, rollBuffer) {
  let best = null;
  ["maxdim", "area", "mindim"].forEach((sortBy) => {
    ["short", "long"].forEach((newShelf) => {
      [true, false].forEach((grow) => {
        const r = packShelves(rawPieces, rollWidth, kerf, crossBuffer, rollBuffer, { sortBy, newShelf, grow });
        if (!best || r.totalLength < best.totalLength - 0.001) best = r;
      });
    });
  });
  return best;
}

function addOnLineTotal(line) {
  const rate = parseFloat(line.rate) || 0;
  const qty = parseFloat(line.qty) || 0;
  if (line.unit === "equipment_percent") return qty * (rate / 100);
  if (line.unit === "flat") return rate * (qty || 1);
  return rate * qty;
}

function HexBadge({ size = 34 }) {
  return (
    <div
      style={{
        width: size, height: size * 0.87,
        background: `linear-gradient(135deg, ${TEAL}, ${TEAL_DEEP})`,
        clipPath: "polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)",
        flexShrink: 0,
      }}
    />
  );
}
function SectionTitle({ children }) {
  return <div style={{ fontSize: 12, letterSpacing: 1.2, textTransform: "uppercase", fontWeight: 800, color: GRAPHITE }}>{children}</div>;
}
// A section title that can be tapped to hide/show the section. When it's
// hidden, an optional one-line summary stays visible so nothing important
// (like an active discount) gets forgotten.
function SectionHeader({ title, collapsed, onToggle, summary }) {
  return (
    <button onClick={onToggle} className="w-full flex items-center justify-between gap-2 text-left">
      <SectionTitle>{title}</SectionTitle>
      <span className="flex items-center gap-2 shrink-0">
        {collapsed && summary ? <span className="text-xs" style={{ color: STEEL }}>{summary}</span> : null}
        <span className="text-xs font-semibold" style={{ color: TEAL_DEEP }}>{collapsed ? "Show" : "Hide"}</span>
      </span>
    </button>
  );
}
function TinyLabel({ children }) {
  return <div style={{ fontSize: 9, color: STEEL }} className="mb-0.5">{children}</div>;
}
function MiniLabel({ children }) {
  return <div style={{ fontSize: 10, letterSpacing: 0.5, textTransform: "uppercase", color: STEEL }} className="mb-1">{children}</div>;
}

function WindowRow({ w, idx, filmPresets, addOnPresets, onUpdate, onRemove, onDuplicate, onToggleHidden, onAddAddOn, onUpdateAddOn, onRemoveAddOn, highlighted }) {
  const sqft = sqftOf(w);
  const preset = filmPresets.find((f) => f.id === w.film);
  const rate = preset?.rate || 0;
  const filmTotal = sqft * rate;
  const windowAddOns = w.addOns || [];
  const addOnsTotal = windowAddOns.reduce((s, a) => s + addOnLineTotal(a), 0);
  const total = filmTotal + addOnsTotal;
  const filmGroup = filmPresets.filter((f) => f.group === "Film");
  const protectionGroup = filmPresets.filter((f) => f.group === "Protection");
  const perim = perimeterFt(w);

  if (w.hidden) {
    return (
      <div style={{ border: "1px dashed #ddd", borderRadius: 6, background: "#fafafa" }} className="px-2.5 py-2 flex items-center justify-between">
        <span className="text-xs font-semibold" style={{ color: STEEL }}>{w.name || `Window ${idx + 1}`} <span className="font-normal">(hidden — excluded from totals)</span></span>
        <div className="flex items-center gap-1">
          <button onClick={onToggleHidden} className="flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded" style={{ background: "#fff", color: TEAL_DEEP, border: `1px solid ${TEAL}` }}>
            <Eye size={12} /> Show
          </button>
          <button onClick={onRemove} className="text-red-500 p-1"><Trash2 size={13} /></button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ border: `1px solid ${highlighted ? TEAL : "#eee"}`, borderRadius: 6, background: highlighted ? "#f0fffe" : "#fff" }} className="p-2.5">
      <div className="flex items-center gap-2">
        <div style={{ background: INK, color: "#fff", borderRadius: "50%", width: 20, height: 20, fontSize: 10, fontWeight: 800, flexShrink: 0 }} className="flex items-center justify-center">
          {idx + 1}
        </div>
        <input
          value={w.name || ""}
          onChange={(e) => onUpdate("name", e.target.value)}
          placeholder={`Window ${idx + 1} (e.g. "Sink", "Back Door")`}
          className="flex-1 text-sm px-2 py-1.5 rounded border font-semibold"
          style={{ borderColor: "#ddd" }}
        />
      </div>
      <div className="grid grid-cols-12 gap-2 items-end mt-2">
        <div className="col-span-4">
          <MiniLabel>Width (in)</MiniLabel>
          <input type="number" value={w.width} onChange={(e) => onUpdate("width", e.target.value)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
        </div>
        <div className="col-span-4">
          <MiniLabel>Length (in)</MiniLabel>
          <input type="number" value={w.length} onChange={(e) => onUpdate("length", e.target.value)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
        </div>
        <div className="col-span-3">
          <MiniLabel>Qty</MiniLabel>
          <input type="number" value={w.qty} onChange={(e) => onUpdate("qty", e.target.value)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
        </div>
      </div>
      <div className="flex items-center justify-end gap-3 mt-2 pt-1.5" style={{ borderTop: "1px solid #f3f4f6" }}>
        <button onClick={onDuplicate} className="flex items-center gap-1 text-xs font-semibold px-2 py-1.5" style={{ color: TEAL_DEEP }} title="Duplicate this window"><Copy size={14} /> Duplicate</button>
        <button onClick={onToggleHidden} className="flex items-center gap-1 text-xs font-semibold px-2 py-1.5" style={{ color: STEEL }} title="Hide window"><EyeOff size={14} /> Hide</button>
        <button onClick={onRemove} className="flex items-center gap-1 text-xs font-semibold px-2 py-1.5 text-red-500" title="Delete window"><Trash2 size={14} /> Delete</button>
      </div>
      <div className="mt-2">
        <MiniLabel>Film / Protection Type</MiniLabel>
        <select value={w.film} onChange={(e) => onUpdate("film", e.target.value)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }}>
          <optgroup label="Film">
            {filmGroup.map((f) => (
              <option key={f.id} value={f.id}>{money(f.rate)}/sq ft — {f.label} ({f.products})</option>
            ))}
          </optgroup>
          <optgroup label="Protection">
            {protectionGroup.map((f) => (
              <option key={f.id} value={f.id}>{money(f.rate)}/sq ft — {f.label} ({f.products})</option>
            ))}
          </optgroup>
        </select>
      </div>
      <div className="mt-2">
        <MiniLabel>Film Used (actual product)</MiniLabel>
        <input
          value={w.filmName}
          onChange={(e) => onUpdate("filmName", e.target.value)}
          placeholder="e.g. Keramos 45"
          className="w-full text-sm px-2 py-1.5 rounded border"
          style={{ borderColor: "#ddd" }}
        />
      </div>
      <div className="mt-2">
        <MiniLabel>Notes</MiniLabel>
        <textarea
          value={w.notes || ""}
          onChange={(e) => onUpdate("notes", e.target.value)}
          placeholder="e.g. hard to reach, needs ladder..."
          rows={2}
          className="w-full text-sm px-2 py-1.5 rounded border resize-none"
          style={{ borderColor: "#ddd" }}
        />
      </div>

      {sqft > 0 && (
        <div className="text-xs mt-1.5" style={{ color: STEEL }}>
          Perimeter: {perim.toFixed(1)} linear ft{(parseInt(w.qty) || 1) > 1 ? ` each · ${edgeFt(w).toFixed(1)} ft total for ${parseInt(w.qty)} panes` : ""} (for caulking / silicone)
        </div>
      )}

      <div className="mt-2.5" style={{ borderTop: "1px dashed #e5e7eb", paddingTop: 8 }}>
        <div className="flex items-center justify-between flex-wrap gap-1.5">
          <MiniLabel>Caulking / Add-Ons for this window</MiniLabel>
          <select
            onChange={(e) => { if (e.target.value) { onAddAddOn(e.target.value); e.target.value = ""; } }}
            defaultValue=""
            className="text-xs px-2 py-1 rounded border"
            style={{ borderColor: "#ddd" }}
          >
            <option value="" disabled>+ Add charge...</option>
            {addOnPresets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        {windowAddOns.length > 0 && (
          <div className="space-y-1.5 mt-1.5">
            {windowAddOns.map((a) => {
              const rateLabel = a.unit === "linear_ft" ? "$ per lin ft" : a.unit === "sqft" ? "$ per sq ft" : a.unit === "equipment_percent" ? "% markup" : "$ each";
              const qtyLabel = a.unit === "linear_ft" ? "Linear ft" : a.unit === "sqft" ? "Sq ft" : a.unit === "equipment_percent" ? "Rental cost $" : "Count";
              const following = isAutoQty(a, w);
              return (
                <div key={a.id} className="p-1.5 rounded" style={{ background: "#fafafa", border: "1px solid #f0f0f0" }}>
                  <div className="flex items-center gap-1.5">
                    <input value={a.name} onChange={(e) => onUpdateAddOn(a.id, "name", e.target.value)} className="flex-1 min-w-0 text-xs px-2 py-1 rounded border font-semibold" style={{ borderColor: "#ddd" }} />
                    <button onClick={() => onRemoveAddOn(a.id)} className="text-red-500 p-1 shrink-0" title="Remove"><Trash2 size={13} /></button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 mt-1.5 items-end">
                    <div>
                      <TinyLabel>{rateLabel}</TinyLabel>
                      <input type="number" step="0.25" value={a.rate} onChange={(e) => onUpdateAddOn(a.id, "rate", parseFloat(e.target.value) || 0)} className="w-full text-xs px-2 py-1 rounded border" style={{ borderColor: "#ddd" }} />
                    </div>
                    <div>
                      <TinyLabel>{qtyLabel}</TinyLabel>
                      <input type="number" step="0.5" value={a.qty} onChange={(e) => onUpdateAddOn(a.id, "qty", e.target.value)} className="w-full text-xs px-2 py-1 rounded border" style={{ borderColor: "#ddd" }} />
                    </div>
                    <div className="text-right">
                      <TinyLabel>Total</TinyLabel>
                      <div className="text-xs font-bold py-1" style={{ fontFamily: "ui-monospace, monospace" }}>{money(addOnLineTotal(a))}</div>
                    </div>
                  </div>
                  {a.unit === "linear_ft" && (
                    following ? (
                      <div className="text-xs mt-1" style={{ color: TEAL_DEEP, fontSize: 10 }}>Follows the window size — updates if you change it</div>
                    ) : (
                      <button
                        onClick={() => { onUpdateAddOn(a.id, "qty", autoLinearQty(w)); onUpdateAddOn(a.id, "qtyAuto", true); }}
                        className="text-xs mt-1 font-semibold"
                        style={{ color: TEAL_DEEP, fontSize: 10 }}
                      >
                        &#8635; Match window size ({autoLinearQty(w) || 0} ft)
                      </button>
                    )
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="mt-2 pt-2 space-y-1 text-xs" style={{ borderTop: "1px solid #f3f4f6", color: STEEL }}>
        <div className="flex justify-between">
          <span>Film &middot; {sqft.toFixed(2)} sq ft &times; {money(rate)}</span>
          <span style={{ fontFamily: "ui-monospace, monospace" }}>{money(filmTotal)}</span>
        </div>
        <div className="flex justify-between">
          <span>Caulking / add-ons</span>
          <span style={{ fontFamily: "ui-monospace, monospace" }}>{money(addOnsTotal)}</span>
        </div>
        <div className="flex justify-between text-sm" style={{ color: INK, fontWeight: 800 }}>
          <span>Window total</span>
          <span style={{ fontFamily: "ui-monospace, monospace" }}>{money(total)}</span>
        </div>
      </div>
    </div>
  );
}

function RoomCard({ room, filmPresets, addOnPresets, onRename, onRemoveRoom, onAddWindow, onUpdateWindow, onRemoveWindow, onDuplicateWindow, onToggleWindowHidden, onAddWindowAddOn, onUpdateWindowAddOn, onRemoveWindowAddOn, onApplyFilmToAll, onDuplicate, onToggleHidden }) {
  const visibleWindows = room.windows.filter((w) => !w.hidden);
  const commonFilm = room.windows.length > 0 && room.windows.every((w) => w.film === room.windows[0].film) ? room.windows[0].film : "";
  const roomSqft = visibleWindows.reduce((s, w) => s + sqftOf(w), 0);
  const roomEdge = visibleWindows.reduce((s, w) => s + countedEdgeFt(w), 0);
  const roomTotal = visibleWindows.reduce((s, w) => {
    const rate = filmPresets.find((f) => f.id === w.film)?.rate || 0;
    const addOnsTotal = (w.addOns || []).reduce((a, line) => a + addOnLineTotal(line), 0);
    return s + sqftOf(w) * rate + addOnsTotal;
  }, 0);

  if (room.hidden) {
    return (
      <div style={{ border: "1px dashed #ddd", borderRadius: 8, background: "#fafafa" }} className="px-3 py-2.5 flex items-center justify-between">
        <span className="text-sm font-semibold" style={{ color: STEEL }}>{room.name} <span className="text-xs font-normal">(hidden — excluded from totals)</span></span>
        <div className="flex items-center gap-2">
          <button onClick={onToggleHidden} className="flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded" style={{ background: "#fff", color: TEAL_DEEP, border: `1px solid ${TEAL}` }}>
            <Eye size={13} /> Show
          </button>
          <button onClick={onRemoveRoom} className="text-red-500 p-1"><Trash2 size={14} /></button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ border: "1px solid #eee", borderRadius: 8 }} className="p-3">
      <div className="mb-2">
        <input
          value={room.name}
          onChange={(e) => onRename(e.target.value)}
          style={{ fontWeight: 700, fontSize: 13, border: "none", background: "transparent", width: "100%" }}
          className="focus:outline-none"
        />
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mt-1">
          <span className="text-xs" style={{ color: STEEL }}>
            {roomSqft.toFixed(2)} sf &middot; {roomEdge.toFixed(1)} lin ft &middot; <span style={{ fontWeight: 700, color: INK }}>{money(roomTotal)}</span>
          </span>
          <div className="flex flex-wrap items-center gap-1">
            <button onClick={onDuplicate} className="flex items-center gap-1 text-xs font-semibold px-2 py-1.5" style={{ color: TEAL_DEEP }} title="Duplicate room"><Copy size={13} /> Duplicate</button>
            <button onClick={onToggleHidden} className="flex items-center gap-1 text-xs font-semibold px-2 py-1.5" style={{ color: STEEL }} title="Hide room"><EyeOff size={13} /> Hide</button>
            <button onClick={onRemoveRoom} className="flex items-center gap-1 text-xs font-semibold px-2 py-1.5 text-red-500" title="Delete room"><Trash2 size={13} /> Delete</button>
          </div>
        </div>
      </div>

      {room.windows.length > 0 && (
        <div className="mb-2 p-2" style={{ background: PAPER, borderRadius: 6 }}>
          <MiniLabel>Same film for every window in this room?</MiniLabel>
          <select
            value={commonFilm}
            onChange={(e) => { if (e.target.value) onApplyFilmToAll(e.target.value); }}
            className="w-full text-sm px-2 py-1.5 rounded border mt-0.5"
            style={{ borderColor: "#ddd" }}
          >
            <option value="">— mixed, pick one to apply to all —</option>
            <optgroup label="Film">
              {filmPresets.filter((f) => f.group === "Film").map((f) => (
                <option key={f.id} value={f.id}>{f.label}</option>
              ))}
            </optgroup>
            <optgroup label="Protection">
              {filmPresets.filter((f) => f.group === "Protection").map((f) => (
                <option key={f.id} value={f.id}>{f.label}</option>
              ))}
            </optgroup>
          </select>
          <div className="text-xs mt-1" style={{ color: STEEL }}>Applies to every window below right now — you can still change individual ones after.</div>
        </div>
      )}

      <div className="space-y-2">
        {room.windows.map((w, idx) => (
          <WindowRow
            key={w.id}
            w={w}
            idx={idx}
            filmPresets={filmPresets}
            addOnPresets={addOnPresets}
            onUpdate={(field, value) => onUpdateWindow(w.id, field, value)}
            onRemove={() => onRemoveWindow(w.id)}
            onDuplicate={() => onDuplicateWindow(w.id)}
            onToggleHidden={() => onToggleWindowHidden(w.id)}
            onAddAddOn={(presetId) => onAddWindowAddOn(w.id, presetId)}
            onUpdateAddOn={(addOnId, field, value) => onUpdateWindowAddOn(w.id, addOnId, field, value)}
            onRemoveAddOn={(addOnId) => onRemoveWindowAddOn(w.id, addOnId)}
          />
        ))}
      </div>

      <button
        onClick={() => onAddWindow({})}
        className="w-full flex items-center justify-center gap-1.5 text-xs font-semibold py-2 mt-2 rounded"
        style={{ background: PAPER, color: TEAL_DEEP, border: `1px solid ${TEAL}` }}
      >
        <Plus size={13} /> Add Window
      </button>
    </div>
  );
}

const ZOOM_STEPS = [1, 1.5, 2, 3, 4, 6];

// One physical 100' roll: the cut diagram (zoomable, tap a piece to mark it as
// cut) plus the written list of cuts underneath, where the tapped piece gets
// boxed so you can see exactly which window it is.
function RollView({ roll, rollNumber, rollWidth, cutMarks, onToggleCut, selectedId, onSelect }) {
  const [zoomIdx, setZoomIdx] = useState(0);
  const zoom = ZOOM_STEPS[zoomIdx];
  const diagramWidth = 280 * zoom;
  const scale = diagramWidth / rollWidth;
  const allPieces = roll.shelves.flatMap((sh) => sh.pieces);
  const cutCount = allPieces.filter((p) => cutMarks[p.id]).length;
  const selectedPiece = allPieces.find((p) => p.id === selectedId);
  const unusedBlockHeight = Math.min(Math.max(roll.unused * scale, 28), 70);
  const waste = plansWaste([{ width: rollWidth, rolls: [roll] }]);

  return (
    <div style={{ border: "1px solid #e5e7eb", borderRadius: 6 }} className="p-2.5">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <div className="text-sm font-bold">Roll {rollNumber}</div>
          <div className="text-xs" style={{ color: STEEL }}>
            {rollWidth}" wide &middot; {feetInches(roll.used)} used of 100' &middot; {feetInches(roll.unused)} left
          </div>
          <div className="text-xs font-semibold" style={{ color: waste.wastePct > 25 ? "#b45309" : TEAL_DEEP }}>
            Waste: {waste.wastePct.toFixed(1)}% ({waste.wasteArea.toFixed(1)} of {waste.usedArea.toFixed(1)} sq ft)
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={() => setZoomIdx((i) => Math.max(0, i - 1))} disabled={zoomIdx === 0} className="w-8 h-8 rounded text-base font-bold" style={{ border: `1px solid ${TEAL}`, color: TEAL_DEEP, background: "#fff", opacity: zoomIdx === 0 ? 0.4 : 1 }} title="Zoom out">&minus;</button>
          <span className="text-xs font-semibold text-center" style={{ minWidth: 30, color: STEEL }}>{zoom}&times;</span>
          <button onClick={() => setZoomIdx((i) => Math.min(ZOOM_STEPS.length - 1, i + 1))} disabled={zoomIdx === ZOOM_STEPS.length - 1} className="w-8 h-8 rounded text-base font-bold" style={{ border: `1px solid ${TEAL}`, color: TEAL_DEEP, background: "#fff", opacity: zoomIdx === ZOOM_STEPS.length - 1 ? 0.4 : 1 }} title="Zoom in">+</button>
        </div>
      </div>
      <div className="text-xs mt-1" style={{ color: STEEL }}>
        {cutCount} of {allPieces.length} pieces cut &middot; tap a piece to mark it cut
      </div>

      <div
        onClick={() => onSelect(null)}
        style={{ width: zoom === 1 ? diagramWidth + 4 : "100%", maxHeight: 460, overflow: "auto", border: `2px solid ${INK}`, borderRadius: 4, marginTop: 8, touchAction: "pan-x pan-y" }}
      >
        <div style={{ width: diagramWidth }}>
          {roll.shelves.map((shelf, si) => {
            const unused = Math.max(shelf.remaining, 0);
            return (
              <div key={si} style={{ display: "flex", width: diagramWidth, height: Math.max(shelf.height * scale, 18), borderBottom: "1px dashed #999" }}>
                {shelf.pieces.map((p, pi) => {
                  const isCut = !!cutMarks[p.id];
                  const isSelected = p.id === selectedId;
                  const leftover = shelf.height - p.length;
                  const across = p.across ?? p.width;
                  const along = p.along ?? p.height;
                  return (
                    <div
                      key={p.id}
                      style={{ width: Math.max(p.cross * scale, 4), flexShrink: 0, height: "100%", display: "flex", flexDirection: "column", borderRight: "1px solid #999" }}
                    >
                      <div
                        onClick={(e) => { e.stopPropagation(); onToggleCut(p.id); onSelect(p.id); }}
                        title={`${p.label}: ${p.width.toFixed(1)}\u00d7${p.height.toFixed(1)}"`}
                        style={{
                          position: "relative",
                          boxSizing: "border-box",
                          height: Math.min(p.length, shelf.height) * scale,
                          flex: leftover > 0.5 ? "0 0 auto" : "1 1 auto",
                          cursor: "pointer",
                          border: "1px solid #9ca3af",
                          background: isCut ? "#e5e7eb" : p.isSplice ? "#fff4d6" : pi % 2 === 0 ? "#e6fffe" : "#d4f7f6",
                          boxShadow: isSelected ? `inset 0 0 0 3px ${TEAL_DEEP}` : p.isSplice ? "inset 0 0 0 2px #f59e0b" : "none",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          fontSize: Math.min(8 + zoom * 2, 15),
                          textAlign: "center",
                          color: isCut ? "#9ca3af" : GRAPHITE,
                          overflow: "hidden",
                        }}
                      >
                        {across.toFixed(0)}&times;{along.toFixed(0)}
                        {isCut && (
                          <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}>
                            <line x1="0" y1="0" x2="100" y2="100" stroke="#dc2626" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                            <line x1="100" y1="0" x2="0" y2="100" stroke="#dc2626" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                          </svg>
                        )}
                      </div>
                      {leftover > 0.5 && (
                        <div
                          title={`${leftover.toFixed(1)}" of film left under this piece`}
                          style={{
                            flex: "1 1 auto",
                            background: "repeating-linear-gradient(45deg, #f4f4f5, #f4f4f5 5px, #e5e7eb 5px, #e5e7eb 10px)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: 8,
                            color: "#9ca3af",
                            overflow: "hidden",
                          }}
                        >
                          {leftover * scale >= 12 && p.cross * scale >= 30 ? `${leftover.toFixed(0)}"` : ""}
                        </div>
                      )}
                    </div>
                  );
                })}
                {unused > 0.5 && (
                  <div
                    title={`${unused.toFixed(1)}" unused on this cut`}
                    style={{
                      width: Math.max(unused * scale, 3),
                      flexShrink: 0,
                      height: "100%",
                      background: "repeating-linear-gradient(45deg, #f4f4f5, #f4f4f5 5px, #e5e7eb 5px, #e5e7eb 10px)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 8,
                      color: "#9ca3af",
                      overflow: "hidden",
                    }}
                  >
                    {unused >= 6 ? `${unused.toFixed(0)}"` : ""}
                  </div>
                )}
              </div>
            );
          })}
          {roll.unused > 0.5 && (
            <div
              style={{
                width: diagramWidth,
                height: unusedBlockHeight,
                background: "repeating-linear-gradient(45deg, #f4f4f5, #f4f4f5 5px, #e5e7eb 5px, #e5e7eb 10px)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 10,
                color: "#6b7280",
              }}
            >
              {feetInches(roll.unused)} left on this roll
            </div>
          )}
        </div>
      </div>

      {selectedPiece && (
        <div className="text-xs mt-2 px-2 py-1.5 rounded" style={{ background: "#e6fffe", border: `1px solid ${TEAL_DEEP}`, color: INK }}>
          <span style={{ fontWeight: 700 }}>Selected:</span> {selectedPiece.label} ({selectedPiece.width.toFixed(1)}&times;{selectedPiece.height.toFixed(1)}")
          {cutMarks[selectedPiece.id] ? " — marked cut" : ""}
        </div>
      )}

      <div className="mt-2 space-y-2">
        {roll.shelves.map((shelf, si) => (
          <div key={si} className="text-xs" style={{ color: STEEL }}>
            <div>
              <span style={{ fontWeight: 700, color: INK }}>Cut {si + 1}</span> &middot; {shelf.height.toFixed(1)}" of roll
              {shelf.remaining > 0.5 && ` · ${shelf.remaining.toFixed(1)}" unused width`}
            </div>
            <div className="flex flex-wrap gap-1 mt-1">
              {shelf.pieces.map((p) => {
                const isSelected = p.id === selectedId;
                const isCut = !!cutMarks[p.id];
                return (
                  <button
                    key={p.id}
                    onClick={(e) => { e.stopPropagation(); onSelect(isSelected ? null : p.id); }}
                    className="text-left rounded"
                    style={{
                      padding: "3px 6px",
                      border: isSelected ? `2px solid ${TEAL_DEEP}` : "1px solid #e5e7eb",
                      background: isSelected ? "#e6fffe" : "#fff",
                      color: isCut ? "#9ca3af" : GRAPHITE,
                      textDecoration: isCut ? "line-through" : "none",
                    }}
                  >
                    {p.label} ({p.width.toFixed(1)}&times;{p.height.toFixed(1)}")
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {allPieces.some((p) => p.isSplice) && (
        <div className="text-xs mt-2" style={{ color: "#b45309" }}>Amber pieces are spliced strips — direction is locked, strips run side by side with a {SPLICE_OVERLAP_IN}" overlap.</div>
      )}
    </div>
  );
}

export default function App() {
  const [customer, setCustomer] = useState({ name: "", address: "", city: "", projectName: "", phone: "", email: "", date: new Date().toISOString().slice(0, 10) });
  const [filmPresets, setFilmPresets] = useState(DEFAULT_FILM_PRESETS);
  const [floors, setFloors] = useState([
    { id: uid(), name: "Main Floor", hidden: false, rooms: [{ id: uid(), name: "Living Room", hidden: false, windows: [] }] },
  ]);
  const [tripFee, setTripFee] = useState(0);
  const [taxRate, setTaxRate] = useState(13);
  const [rollWidths, setRollWidths] = useState(DEFAULT_ROLL_WIDTHS);
  const [rollBuffer, setRollBuffer] = useState(1.5);
  const [crossBuffer, setCrossBuffer] = useState(0);
  const [kerf, setKerf] = useState(0.03125);
  const [rollOverrides, setRollOverrides] = useState({});
  const [expandedGroups, setExpandedGroups] = useState({});
  const [splitMode, setSplitMode] = useState({});
  const [cutMarks, setCutMarks] = useState({});
  const [albumId, setAlbumId] = useState(() => uid());
  const [collapsed, setCollapsed] = useState({ photos: true });
  const uiLoaded = useRef(false);
  const toggleSection = (k) => setCollapsed((c) => ({ ...c, [k]: !c[k] }));
  const [selectedPieceId, setSelectedPieceId] = useState(null);
  const toggleCut = (id) => setCutMarks((m) => {
    const next = { ...m };
    if (next[id]) delete next[id]; else next[id] = true;
    return next;
  });
  const [addOnPresets, setAddOnPresets] = useState(DEFAULT_ADDON_PRESETS);
  const [appliedAddOns, setAppliedAddOns] = useState([]);
  const [kmTraveled, setKmTraveled] = useState(0);
  const [fuelRatePerKm, setFuelRatePerKm] = useState(0.5);
  const [discountType, setDiscountType] = useState("percent");
  const [discountValue, setDiscountValue] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [noTax, setNoTax] = useState(false);
  const [saved, setSaved] = useState([]);
  const [showSaved, setShowSaved] = useState(false);
  const [status, setStatus] = useState("");
  const [currentQuoteId, setCurrentQuoteId] = useState(null);
  const [businessInfo, setBusinessInfo] = useState({ phone: "", email: "", website: "obscuredvisiontints.ca" });
  const [showBusinessInfo, setShowBusinessInfo] = useState(false);
  const [showFilmPriceList, setShowFilmPriceList] = useState(false);
  const [qbConnected, setQbConnected] = useState(null);
  const [qbBusy, setQbBusy] = useState(false);

  // Picks up the redirect back from Intuit's login (?qb=connected / ?qb=error)
  // and checks whether QuickBooks is currently connected on this deployment.
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const qb = params.get("qb");
      if (qb === "connected") {
        setStatus("QuickBooks connected.");
        setTimeout(() => setStatus(""), 3000);
        window.history.replaceState({}, "", window.location.pathname);
      } else if (qb === "error") {
        setStatus("QuickBooks connection failed — try again.");
        setTimeout(() => setStatus(""), 4000);
        window.history.replaceState({}, "", window.location.pathname);
      }
    } catch (e) {}
    (async () => {
      try {
        const res = await fetch("/api/qb/status");
        const data = await res.json();
        setQbConnected(!!data.connected);
      } catch (e) {
        setQbConnected(false);
      }
    })();
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const d = await window.storage.get("draft:current");
        if (d && d.value) {
          const draft = JSON.parse(d.value);
          const hasContent = draft?.customer?.name || draft?.customer?.projectName || draft?.floors?.some((fl) => fl.rooms?.some((r) => r.windows?.length));
          if (draft && hasContent) {
            setCustomer((c) => ({ ...c, ...draft.customer }));
            if (draft.filmPresets) setFilmPresets(draft.filmPresets);
            if (draft.floors) setFloors(draft.floors);
            if (draft.tripFee != null) setTripFee(draft.tripFee);
            if (draft.taxRate != null) setTaxRate(draft.taxRate);
            if (draft.addOnPresets) setAddOnPresets(draft.addOnPresets);
            if (draft.appliedAddOns) setAppliedAddOns(draft.appliedAddOns);
            if (draft.kmTraveled != null) setKmTraveled(draft.kmTraveled);
            if (draft.fuelRatePerKm != null) setFuelRatePerKm(draft.fuelRatePerKm);
            if (draft.discountType) setDiscountType(draft.discountType);
            if (draft.discountValue != null) setDiscountValue(draft.discountValue);
            if (draft.paymentMethod != null) setPaymentMethod(draft.paymentMethod);
            if (draft.noTax != null) setNoTax(draft.noTax);
            if (draft.cutMarks) setCutMarks(draft.cutMarks);
            if (draft.albumId) setAlbumId(draft.albumId);
            setCurrentQuoteId(draft.currentQuoteId || null);
            setStatus("Picked up right where you left off.");
            setTimeout(() => setStatus(""), 3000);
          }
        }
      } catch (e) {}
    })();
  }, []);

  // Auto-saves the in-progress quote to this device's storage a moment after
  // every change, so backgrounding the app (a call comes in, you switch apps)
  // never loses work — even if the OS fully closes the page in the background.
  useEffect(() => {
    (async () => {
      try {
        const r = await window.storage.get("ui:collapsed");
        if (r && r.value) setCollapsed((c) => ({ ...c, ...JSON.parse(r.value) }));
      } catch (e) {}
      uiLoaded.current = true;
    })();
  }, []);
  useEffect(() => {
    if (!uiLoaded.current) return;
    window.storage.set("ui:collapsed", JSON.stringify(collapsed)).catch(() => {});
  }, [collapsed]);

  const draftTimeout = useRef(null);
  useEffect(() => {
    if (draftTimeout.current) clearTimeout(draftTimeout.current);
    draftTimeout.current = setTimeout(async () => {
      try {
        const draft = { customer, filmPresets, floors, tripFee, taxRate, addOnPresets, appliedAddOns, kmTraveled, fuelRatePerKm, discountType, discountValue, paymentMethod, noTax, cutMarks, albumId, currentQuoteId, savedAt: Date.now() };
        await window.storage.set("draft:current", JSON.stringify(draft));
      } catch (e) {}
    }, 800);
    return () => clearTimeout(draftTimeout.current);
  }, [customer, filmPresets, floors, tripFee, taxRate, addOnPresets, appliedAddOns, kmTraveled, fuelRatePerKm, discountType, discountValue, paymentMethod, noTax, cutMarks, albumId, currentQuoteId]);

  // Your contact info is a one-time business setting, not tied to any single
  // quote — loaded once on open, and quietly re-saved whenever you edit it.
  useEffect(() => {
    (async () => {
      try {
        const b = await window.storage.get("business-info");
        if (b && b.value) setBusinessInfo((prev) => ({ ...prev, ...JSON.parse(b.value) }));
      } catch (e) {}
    })();
  }, []);
  const businessInfoTimeout = useRef(null);
  useEffect(() => {
    if (businessInfoTimeout.current) clearTimeout(businessInfoTimeout.current);
    businessInfoTimeout.current = setTimeout(async () => {
      try { await window.storage.set("business-info", JSON.stringify(businessInfo)); } catch (e) {}
    }, 800);
    return () => clearTimeout(businessInfoTimeout.current);
  }, [businessInfo]);

  // Your price list (film rates and add-on rates) works the same way — edits
  // made in those settings sections become your permanent default going
  // forward, independent of any single quote.
  useEffect(() => {
    (async () => {
      try {
        const fp = await window.storage.get("pricelist:film");
        if (fp && fp.value) {
          const merged = mergePresets(JSON.parse(fp.value), DEFAULT_FILM_PRESETS);
          setFilmPresets(merged);
          window.storage.set("pricelist:film", JSON.stringify(merged)).catch(() => {});
        }
      } catch (e) {}
      try {
        const ap = await window.storage.get("pricelist:addons");
        if (ap && ap.value) {
          const merged = mergePresets(JSON.parse(ap.value), DEFAULT_ADDON_PRESETS);
          setAddOnPresets(merged);
          window.storage.set("pricelist:addons", JSON.stringify(merged)).catch(() => {});
        }
      } catch (e) {}
    })();
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await window.storage.list("roomquote:");
        if (res && res.keys) {
          const items = await Promise.all(
            res.keys.map(async (k) => {
              try { const r = await window.storage.get(k); return r ? JSON.parse(r.value) : null; } catch { return null; }
            })
          );
          setSaved(items.filter(Boolean).sort((a, b) => b.savedAt - a.savedAt));
        }
      } catch (e) {}
    })();
  }, []);

  const addFloor = () => setFloors((f) => [...f, { id: uid(), name: `Floor ${f.length + 1}`, hidden: false, rooms: [{ id: uid(), name: "Room 1", hidden: false, windows: [] }] }]);
  const removeFloor = (id) => setFloors((f) => f.filter((fl) => fl.id !== id));
  const renameFloor = (id, name) => setFloors((f) => f.map((fl) => (fl.id === id ? { ...fl, name } : fl)));
  const toggleFloorHidden = (id) => setFloors((f) => f.map((fl) => (fl.id === id ? { ...fl, hidden: !fl.hidden } : fl)));

  const addRoom = (floorId) =>
    setFloors((f) => f.map((fl) => (fl.id === floorId ? { ...fl, rooms: [...fl.rooms, { id: uid(), name: `Room ${fl.rooms.length + 1}`, hidden: false, windows: [] }] } : fl)));
  // Duplicate a room (windows, add-ons and all) right below the original, or a
  // whole floor with all its rooms. Everything gets fresh ids so the copy is
  // fully independent of the original.
  const duplicateRoom = (floorId, roomId) =>
    setFloors((f) =>
      f.map((fl) => (fl.id !== floorId ? fl : { ...fl, rooms: fl.rooms.flatMap((r) => (r.id === roomId ? [r, cloneRoom(r)] : [r])) }))
    );
  const duplicateFloor = (floorId) =>
    setFloors((f) =>
      f.flatMap((fl) =>
        fl.id === floorId ? [fl, { ...fl, id: uid(), name: `${fl.name} (copy)`, rooms: fl.rooms.map((r) => cloneRoom(r, "")) }] : [fl]
      )
    );
  const removeRoom = (floorId, roomId) =>
    setFloors((f) => f.map((fl) => (fl.id === floorId ? { ...fl, rooms: fl.rooms.filter((r) => r.id !== roomId) } : fl)));
  const toggleRoomHidden = (floorId, roomId) =>
    setFloors((f) => f.map((fl) => (fl.id === floorId ? { ...fl, rooms: fl.rooms.map((r) => (r.id === roomId ? { ...r, hidden: !r.hidden } : r)) } : fl)));
  const renameRoom = (floorId, roomId, name) =>
    setFloors((f) => f.map((fl) => (fl.id === floorId ? { ...fl, rooms: fl.rooms.map((r) => (r.id === roomId ? { ...r, name } : r)) } : fl)));

  const addWindow = (floorId, roomId, pin) => {
    const id = uid();
    setFloors((f) =>
      f.map((fl) =>
        fl.id === floorId
          ? {
              ...fl,
              rooms: fl.rooms.map((r) =>
                r.id === roomId
                  ? { ...r, windows: [...r.windows, { id, name: "", width: "", length: "", qty: 1, film: filmPresets[0].id, filmName: "", notes: "", hidden: false, addOns: [], ...pin }] }
                  : r
              ),
            }
          : fl
      )
    );
    return id;
  };
  const updateWindow = (floorId, roomId, winId, field, value) =>
    setFloors((f) =>
      f.map((fl) =>
        fl.id === floorId
          ? {
              ...fl,
              rooms: fl.rooms.map((r) =>
                r.id !== roomId
                  ? r
                  : {
                      ...r,
                      windows: r.windows.map((w) => {
                        if (w.id !== winId) return w;
                        const next = { ...w, [field]: value };
                        if (field === "width" || field === "length" || field === "qty") {
                          // Add-ons priced by linear foot follow the window's size.
                          next.addOns = (w.addOns || []).map((a) =>
                            isAutoQty(a, w) ? { ...a, qty: autoLinearQty(next), qtyAuto: true } : a
                          );
                        }
                        return next;
                      }),
                    }
              ),
            }
          : fl
      )
    );
  const removeWindow = (floorId, roomId, winId) =>
    setFloors((f) =>
      f.map((fl) =>
        fl.id === floorId ? { ...fl, rooms: fl.rooms.map((r) => (r.id === roomId ? { ...r, windows: r.windows.filter((w) => w.id !== winId) } : r)) } : fl
      )
    );

  // Clones a window right after itself — the point being to split one physical
  // window into two entries (e.g. interior film on one, exterior film + silicone
  // caulking on the other) without re-typing the same dimensions.
  const duplicateWindow = (floorId, roomId, winId) =>
    setFloors((f) =>
      f.map((fl) =>
        fl.id === floorId
          ? {
              ...fl,
              rooms: fl.rooms.map((r) => {
                if (r.id !== roomId) return r;
                const idx = r.windows.findIndex((w) => w.id === winId);
                if (idx === -1) return r;
                const original = r.windows[idx];
                const clone = { ...original, id: uid(), addOns: (original.addOns || []).map((a) => ({ ...a, id: uid() })) };
                const nextWindows = [...r.windows];
                nextWindows.splice(idx + 1, 0, clone);
                return { ...r, windows: nextWindows };
              }),
            }
          : fl
      )
    );

  const toggleWindowHidden = (floorId, roomId, winId) =>
    setFloors((f) =>
      f.map((fl) =>
        fl.id === floorId
          ? { ...fl, rooms: fl.rooms.map((r) => (r.id === roomId ? { ...r, windows: r.windows.map((w) => (w.id === winId ? { ...w, hidden: !w.hidden } : w)) } : r)) }
          : fl
      )
    );

  // Per-window add-ons (caulking, exterior silicone, etc.) so a duplicated window
  // can carry its own charge while its sibling doesn't. Linear-ft charges default
  // their quantity to the window's own perimeter, since that's almost always right.
  const addWindowAddOn = (floorId, roomId, winId, presetId) => {
    const preset = addOnPresets.find((a) => a.id === presetId);
    if (!preset) return;
    setFloors((f) =>
      f.map((fl) =>
        fl.id === floorId
          ? {
              ...fl,
              rooms: fl.rooms.map((r) =>
                r.id !== roomId
                  ? r
                  : {
                      ...r,
                      windows: r.windows.map((w) => {
                        if (w.id !== winId) return w;
                        let defaultQty = preset.unit === "flat" ? 1 : "";
                        if (preset.unit === "linear_ft") defaultQty = autoLinearQty(w);
                        const newAddOn = { id: uid(), presetId: preset.id, name: preset.name, unit: preset.unit, rate: preset.rate, qty: defaultQty, qtyAuto: preset.unit === "linear_ft" };
                        return { ...w, addOns: [...(w.addOns || []), newAddOn] };
                      }),
                    }
              ),
            }
          : fl
      )
    );
  };
  const updateWindowAddOn = (floorId, roomId, winId, addOnId, field, value) =>
    setFloors((f) =>
      f.map((fl) =>
        fl.id === floorId
          ? {
              ...fl,
              rooms: fl.rooms.map((r) =>
                r.id !== roomId
                  ? r
                  : {
                      ...r,
                      windows: r.windows.map((w) =>
                        w.id !== winId ? w : { ...w, addOns: (w.addOns || []).map((a) => (a.id === addOnId ? { ...a, [field]: value, ...(field === "qty" ? { qtyAuto: false } : {}) } : a)) }
                      ),
                    }
              ),
            }
          : fl
      )
    );
  const removeWindowAddOn = (floorId, roomId, winId, addOnId) =>
    setFloors((f) =>
      f.map((fl) =>
        fl.id === floorId
          ? {
              ...fl,
              rooms: fl.rooms.map((r) =>
                r.id !== roomId
                  ? r
                  : { ...r, windows: r.windows.map((w) => (w.id !== winId ? w : { ...w, addOns: (w.addOns || []).filter((a) => a.id !== addOnId) })) }
              ),
            }
          : fl
      )
    );

  // Bulk-sets one film across every window currently in a room — a one-time
  // action, not a lasting link, so any window can still be changed
  // individually right after.
  const applyFilmToAllWindows = (floorId, roomId, filmId) =>
    setFloors((f) =>
      f.map((fl) =>
        fl.id === floorId
          ? { ...fl, rooms: fl.rooms.map((r) => (r.id !== roomId ? r : { ...r, windows: r.windows.map((w) => ({ ...w, film: filmId })) })) }
          : fl
      )
    );

  const persistFilmPresets = (list) => { window.storage.set("pricelist:film", JSON.stringify(list)).catch(() => {}); };
  const updateFilmPreset = (id, field, value) => setFilmPresets((fp) => { const next = fp.map((f) => (f.id === id ? { ...f, [field]: value } : f)); persistFilmPresets(next); return next; });
  const addFilmPreset = (group) => setFilmPresets((fp) => { const next = [...fp, { id: uid(), group, label: "New Option", products: "", rate: 0 }]; persistFilmPresets(next); return next; });
  const removeFilmPreset = (id) => setFilmPresets((fp) => { const next = fp.filter((f) => f.id !== id); persistFilmPresets(next); return next; });

  const updateRollWidth = (idx, value) => setRollWidths((rw) => rw.map((w, i) => (i === idx ? value : w)));

  const persistAddOnPresets = (list) => { window.storage.set("pricelist:addons", JSON.stringify(list)).catch(() => {}); };
  const updateAddOnPreset = (id, field, value) => setAddOnPresets((ap) => { const next = ap.map((a) => (a.id === id ? { ...a, [field]: value } : a)); persistAddOnPresets(next); return next; });
  const addAddOnPreset = () => setAddOnPresets((ap) => { const next = [...ap, { id: uid(), name: "New Add-On", unit: "flat", rate: 0, note: "" }]; persistAddOnPresets(next); return next; });
  const removeAddOnPreset = (id) => setAddOnPresets((ap) => { const next = ap.filter((a) => a.id !== id); persistAddOnPresets(next); return next; });

  const addAppliedAddOn = (presetId) => {
    const preset = addOnPresets.find((a) => a.id === presetId);
    if (!preset) return;
    setAppliedAddOns((list) => [
      ...list,
      { id: uid(), presetId: preset.id, name: preset.name, unit: preset.unit, rate: preset.rate, qty: preset.unit === "flat" ? 1 : "" },
    ]);
  };
  const updateAppliedAddOn = (id, field, value) => setAppliedAddOns((list) => list.map((a) => (a.id === id ? { ...a, [field]: value } : a)));
  const removeAppliedAddOn = (id) => setAppliedAddOns((list) => list.filter((a) => a.id !== id));

  // Group every window pane (across visible floors/rooms) by the actual roll product used —
  // falls back to the preset label if no product name was typed in, since only identical
  // products come off the same physical roll.
  const rollPlan = useMemo(() => {
    const groups = {};
    floors.filter((fl) => !fl.hidden).forEach((fl) => {
      fl.rooms.filter((r) => !r.hidden).forEach((r) => {
        r.windows.forEach((w, wi) => {
          if (w.hidden) return;
          const width = parseFloat(w.width) || 0;
          const height = parseFloat(w.length) || 0;
          const qty = parseInt(w.qty) || 0;
          if (width <= 0 || height <= 0 || qty <= 0) return;
          const preset = filmPresets.find((f) => f.id === w.film);
          const productName = (w.filmName || "").trim();
          const key = productName ? `p:${productName.toLowerCase()}` : `c:${w.film}`;
          const displayName = productName || (preset ? `${preset.label} (no product typed in yet)` : "Unspecified");
          if (!groups[key]) groups[key] = { key, displayName, pieces: [] };
          for (let i = 0; i < qty; i++) {
            groups[key].pieces.push({
              id: `${w.id}-${i}`,
              label: `${fl.name} • ${r.name} • ${w.name ? w.name : `Window ${wi + 1}`}${qty > 1 ? ` (${i + 1}/${qty})` : ""}`,
              width,
              height,
            });
          }
        });
      });
    });
    return Object.values(groups);
  }, [floors, filmPresets]);

  const rollResults = useMemo(() => {
    const sortedWidths = [...rollWidths].filter((w) => w > 0).sort((a, b) => a - b);
    return rollPlan.map((g) => {
      // This feasibility check always assumes the best-case (shorter side
      // across the roll) — that's the smallest footprint a piece could ever
      // need, so it's the right basis for "does any stocked width even work."
      // The actual packing below is free to pick either orientation per shelf.
      const feasibilityPieces = g.pieces.map((p) => ({
        ...p,
        cross: Math.min(p.width, p.height) + crossBuffer,
        length: Math.max(p.width, p.height) + rollBuffer,
      }));
      const maxCross = Math.max(...feasibilityPieces.map((p) => p.cross));
      const fitWidths = sortedWidths.filter((w) => w >= maxCross);
      const oversized = fitWidths.length === 0;
      const recommended = oversized ? sortedWidths[sortedWidths.length - 1] : fitWidths[0];
      const availableWidths = oversized ? sortedWidths : fitWidths;
      const overriden = rollOverrides[g.key];
      const chosenWidth = overriden && availableWidths.includes(overriden) ? overriden : recommended;
      const packed = packBest(g.pieces, chosenWidth, kerf, crossBuffer, rollBuffer);

      // Alternative: instead of forcing every piece onto one wide roll just
      // because a couple of big pieces need it, see what happens if each
      // piece instead goes on the SMALLEST stocked width that actually fits
      // it — a handful of 60-72" pieces no longer drag a bunch of small
      // pieces onto a roll wider (and pricier) than they ever needed.
      // Combined-roll option: try every combination of your stocked widths
      // (e.g. 72" + 36"), send each piece to the smallest roll in that
      // combination it fits on, and keep whichever combination uses the least
      // film. Total film is judged by area (width x length) — a narrow roll is
      // cheaper per foot, so a plan can be LONGER in linear inches and still
      // use less film. It's always offered when there's a combination to
      // offer, with the numbers shown, so you can decide.
      let splitPlan = null;
      const minCrossOf = (p) => Math.min(p.width, p.height) + crossBuffer;
      if (sortedWidths.length > 1 && g.pieces.length > 1) {
        const tierCache = new Map();
        const packTier = (w, pcs) => {
          const key = `${w}|${pcs.map((p) => p.id).join(",")}`;
          if (!tierCache.has(key)) tierCache.set(key, packBest(pcs, w, kerf, crossBuffer, rollBuffer));
          return tierCache.get(key);
        };
        let bestCombo = null;
        for (let mask = 1; mask < 1 << sortedWidths.length; mask++) {
          const set = sortedWidths.filter((_, i) => mask & (1 << i));
          if (set.length < 2) continue;
          const assign = new Map(set.map((w) => [w, []]));
          g.pieces.forEach((p) => {
            const w = set.find((x) => x >= minCrossOf(p)) ?? set[set.length - 1];
            assign.get(w).push(p);
          });
          // A width nothing lands on is just a smaller combination, which is tried separately.
          if (set.some((w) => assign.get(w).length === 0)) continue;
          const tiers = set.map((w) => {
            const pcs = assign.get(w);
            const r = packTier(w, pcs);
            return { width: w, shelves: r.shelves, totalLength: r.totalLength, pieceCount: pcs.length, rolls: splitIntoRolls(r.shelves, kerf) };
          });
          const area = tiers.reduce((sum, t) => sum + t.width * t.totalLength, 0) / 144;
          const length = tiers.reduce((sum, t) => sum + t.totalLength, 0);
          const rollCount = tiers.reduce((sum, t) => sum + t.rolls.length, 0);
          if (!bestCombo || area < bestCombo.area - 0.01 || (Math.abs(area - bestCombo.area) <= 0.01 && rollCount < bestCombo.rollCount)) {
            bestCombo = { tiers, area, length, rollCount };
          }
        }
        if (bestCombo) {
          const singleArea = (chosenWidth * packed.totalLength) / 144;
          splitPlan = {
            tiers: bestCombo.tiers,
            totalLength: bestCombo.length,
            area: bestCombo.area,
            singleArea,
            areaSaved: singleArea - bestCombo.area,
            lengthDelta: bestCombo.length - packed.totalLength,
          };
        }
      }

      const spliceCount = g.pieces.filter((p) => Math.min(p.width, p.height) + crossBuffer > chosenWidth).length;

      return {
        ...g,
        pieces: feasibilityPieces,
        maxCross,
        recommended,
        oversized,
        availableWidths,
        chosenWidth,
        totalLengthIn: packed.totalLength,
        shelves: packed.shelves,
        rolls: splitIntoRolls(packed.shelves, kerf),
        pieceCount: g.pieces.length,
        spliceCount,
        splitPlan,
      };
    });
  }, [rollPlan, rollWidths, rollBuffer, crossBuffer, kerf, rollOverrides]);

  const computed = useMemo(() => {
    let grandSqft = 0, grandTotal = 0, windowAddOnsTotal = 0;
    const byFilm = {};
    const byFilmName = {};
    const byWindowAddOn = {};
    const byWindowAddOnFt = {};
    let grandEdge = 0;
    const floorSummaries = floors.map((fl) => {
      let floorSqft = 0, floorTotal = 0, floorEdge = 0;
      fl.rooms.filter((r) => !r.hidden).forEach((r) => {
        r.windows.filter((w) => !w.hidden).forEach((w) => {
          const sqft = sqftOf(w);
          const rate = filmPresets.find((f) => f.id === w.film)?.rate || 0;
          const total = sqft * rate;
          floorSqft += sqft;
          floorTotal += total;
          floorEdge += countedEdgeFt(w);
          if (!fl.hidden) {
            byFilm[w.film] = byFilm[w.film] || { sqft: 0, total: 0 };
            byFilm[w.film].sqft += sqft;
            byFilm[w.film].total += total;
            if (sqft > 0) {
              const g = filmGroupOf(w, filmPresets);
              byFilmName[g.key] = byFilmName[g.key] || { label: g.label, sqft: 0, total: 0 };
              byFilmName[g.key].sqft += sqft;
              byFilmName[g.key].total += total;
            }
            (w.addOns || []).forEach((a) => {
              const t = addOnLineTotal(a);
              windowAddOnsTotal += t;
              byWindowAddOn[a.name] = (byWindowAddOn[a.name] || 0) + t;
              if (a.unit === "linear_ft") byWindowAddOnFt[a.name] = (byWindowAddOnFt[a.name] || 0) + (parseFloat(a.qty) || 0);
            });
          }
        });
      });
      if (!fl.hidden) {
        grandSqft += floorSqft;
        grandTotal += floorTotal;
        grandEdge += floorEdge;
      }
      return { id: fl.id, name: fl.name, sqft: floorSqft, total: floorTotal, edge: floorEdge, hidden: fl.hidden };
    });
    return { floorSummaries, byFilm, byFilmName, grandSqft, grandEdge, grandTotal, windowAddOnsTotal, byWindowAddOn, byWindowAddOnFt };
  }, [floors, filmPresets]);

  const addOnsTotal = appliedAddOns.reduce((s, a) => s + addOnLineTotal(a), 0);
  const fuelCost = (parseFloat(kmTraveled) || 0) * (parseFloat(fuelRatePerKm) || 0);
  const travelTotal = (parseFloat(tripFee) || 0) + fuelCost;
  const subtotal = computed.grandTotal + addOnsTotal + computed.windowAddOnsTotal + travelTotal;
  // Percent discounts come off the subtotal; flat discounts (e.g. "$1/sq ft off
  // instead of the usual $4/sq ft") are just a dollar amount typed straight in —
  // for a per-item rate change, editing that line's own rate directly still works
  // fine and doesn't need this at all. Discount comes off before tax.
  const discountAmount = discountValue
    ? discountType === "percent"
      ? subtotal * ((parseFloat(discountValue) || 0) / 100)
      : discountType === "per_sqft"
      ? (parseFloat(discountValue) || 0) * computed.grandSqft
      : (parseFloat(discountValue) || 0)
    : 0;
  const discountedSubtotal = Math.max(0, subtotal - discountAmount);
  const effectiveTaxRate = noTax ? 0 : (parseFloat(taxRate) || 0);
  const tax = discountedSubtotal * (effectiveTaxRate / 100);
  const finalTotal = discountedSubtotal + tax;

  const saveQuote = async () => {
    const id = currentQuoteId || uid();
    const isUpdate = !!currentQuoteId;
    const quote = {
      id, savedAt: Date.now(), customer, filmPresets,
      floors,
      tripFee, taxRate, addOnPresets, appliedAddOns, kmTraveled, fuelRatePerKm,
      discountType, discountValue, paymentMethod, noTax, cutMarks, albumId,
      grandTotal: finalTotal,
    };
    try {
      await window.storage.set(`roomquote:${id}`, JSON.stringify(quote));
      setSaved((s) => {
        const rest = s.filter((q) => q.id !== id);
        return [quote, ...rest];
      });
      setCurrentQuoteId(id);
      setStatus(isUpdate ? "Quote updated." : "Quote saved.");
      setTimeout(() => setStatus(""), 3500);
    } catch (e) {
      setStatus("Save failed — storage may be full. Try deleting an older saved quote.");
      setTimeout(() => setStatus(""), 3500);
    }
  };
  const loadQuote = (q) => {
    setCurrentQuoteId(q.id);
    setCustomer({ name: "", address: "", city: "", projectName: "", phone: "", email: "", date: new Date().toISOString().slice(0, 10), ...q.customer });
    setFilmPresets(q.filmPresets || DEFAULT_FILM_PRESETS);
    setFloors(q.floors.map((fl) => ({ ...fl, hidden: !!fl.hidden, rooms: fl.rooms.map((r) => ({ ...r, hidden: !!r.hidden })) })));
    setTripFee(q.tripFee);
    setTaxRate(q.taxRate);
    setAddOnPresets(q.addOnPresets || DEFAULT_ADDON_PRESETS);
    setAppliedAddOns(q.appliedAddOns || []);
    setKmTraveled(q.kmTraveled || 0);
    setFuelRatePerKm(q.fuelRatePerKm != null ? q.fuelRatePerKm : 0.5);
    setDiscountType(q.discountType || "percent");
    setDiscountValue(q.discountValue || "");
    setPaymentMethod(q.paymentMethod || "");
    setNoTax(!!q.noTax);
    setCutMarks(q.cutMarks || {});
    setSelectedPieceId(null);
    setAlbumId(q.albumId || q.id);
    setShowSaved(false);
  };
  const deleteQuote = async (id) => {
    const doomed = saved.find((q) => q.id === id);
    const doomedAlbum = (doomed && doomed.albumId) || id;
    try {
      await window.storage.delete(`roomquote:${id}`);
      setSaved((s) => s.filter((q) => q.id !== id));
      if (id === currentQuoteId) setCurrentQuoteId(null);
    } catch (e) {}
    // The project's photo album goes with it.
    try { await deleteAlbum(doomedAlbum); } catch (e) {}
    if (doomedAlbum === albumId) setAlbumId(uid());
  };

  const newQuote = async () => {
    // Photos on a quote you never saved would be orphaned — check first.
    if (!currentQuoteId) {
      let n = 0;
      try { n = await countPhotos(albumId); } catch (e) {}
      if (n > 0) {
        if (!window.confirm(`This quote hasn't been saved and has ${n} photo${n > 1 ? "s" : ""}. Starting a new quote will delete them. Continue? (Tap Cancel, then Save first, to keep them.)`)) return;
        try { await deleteAlbum(albumId); } catch (e) {}
      }
    }
    setAlbumId(uid());
    setCurrentQuoteId(null);
    setCustomer({ name: "", address: "", city: "", projectName: "", phone: "", email: "", date: new Date().toISOString().slice(0, 10) });
    setFloors([{ id: uid(), name: "Main Floor", hidden: false, rooms: [{ id: uid(), name: "Living Room", hidden: false, windows: [] }] }]);
    setTripFee(0);
    setTaxRate(13);
    setAppliedAddOns([]);
    setKmTraveled(0);
    setFuelRatePerKm(0.5);
    setDiscountType("percent");
    setDiscountValue("");
    setPaymentMethod("");
    setNoTax(false);
    setCutMarks({});
    setSelectedPieceId(null);
    // Pull your actual saved default rates here (not the hardcoded originals) —
    // this matters if you just had an older quote open, since that quote's
    // rates were only a historical snapshot, not your current price list.
    try {
      const fp = await window.storage.get("pricelist:film");
      setFilmPresets(fp && fp.value ? mergePresets(JSON.parse(fp.value), DEFAULT_FILM_PRESETS) : DEFAULT_FILM_PRESETS);
    } catch (e) { setFilmPresets(DEFAULT_FILM_PRESETS); }
    try {
      const ap = await window.storage.get("pricelist:addons");
      setAddOnPresets(ap && ap.value ? mergePresets(JSON.parse(ap.value), DEFAULT_ADDON_PRESETS) : DEFAULT_ADDON_PRESETS);
    } catch (e) { setAddOnPresets(DEFAULT_ADDON_PRESETS); }
    window.storage.delete("draft:current").catch(() => {});
    setStatus("Started a new quote.");
    setTimeout(() => setStatus(""), 2500);
  };

  // Shared summary used by both the PDF export and the email body, so the two
  // always match and totals never drift.
  const buildQuoteSummary = () => {
    const materials = computed.grandTotal;
    const round2 = (n) => Math.round(n * 100) / 100;
    // 36 -> "36", 36.5 -> "36.5" (no stray trailing zeros on the quote)
    const fmtIn = (v) => {
      const n = parseFloat(v) || 0;
      return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
    };

    const floorGroups = floors
      .filter((fl) => !fl.hidden)
      .map((fl) => {
        const rooms = fl.rooms
          .filter((r) => !r.hidden)
          .map((r) => {
            let sqft = 0, total = 0;
            const films = {};
            const windows = [];
            r.windows.forEach((w, wi) => {
              if (w.hidden) return;
              const ws = sqftOf(w);
              const rate = filmPresets.find((f) => f.id === w.film)?.rate || 0;
              sqft += ws;
              total += ws * rate;
              if (ws > 0) {
                const g = filmGroupOf(w, filmPresets);
                films[g.key] = films[g.key] || { label: g.label, total: 0 };
                films[g.key].total += ws * rate;
                const addOns = (w.addOns || [])
                  .filter((a) => a && (a.name || "").trim())
                  .map((a) => {
                    const q = parseFloat(a.qty) || 0;
                    let qtyText = "";
                    if (a.unit === "linear_ft" && q > 0) qtyText = `${fmtIn(q)} ft`;
                    else if (a.unit === "sqft" && q > 0) qtyText = `${fmtIn(q)} sq ft`;
                    else if (a.unit === "flat" && q > 1) qtyText = `x${fmtIn(q)}`;
                    return { name: a.name, qtyText, total: addOnLineTotal(a) };
                  });
                windows.push({
                  name: w.name ? w.name : `Window ${wi + 1}`,
                  size: `${fmtIn(w.width)}" x ${fmtIn(w.length)}"`,
                  qty: parseInt(w.qty) || 0,
                  sqft: ws,
                  film: g.label,
                  notes: (w.notes || "").trim(),
                  addOns,
                });
              }
            });
            const filmLines = Object.values(films)
              .map((f) => ({ label: f.label, total: f.total }))
              .sort((x, y) => y.total - x.total);
            return { roomName: r.name, sqft, total, filmLines, windows };
          })
          .filter((r) => r.sqft > 0);
        const floorSqft = rooms.reduce((sum, r) => sum + r.sqft, 0);
        const floorTotal = rooms.reduce((sum, r) => sum + r.total, 0);
        return { floorName: fl.name, floorSqft, floorTotal, rooms };
      })
      .filter((fg) => fg.rooms.length > 0);

    // Whole-project price per film, rounded to cents with any leftover cent put
    // on the biggest line so the lines add up exactly to Materials & Labor.
    const priceFilmLines = Object.values(computed.byFilmName)
      .map((f) => ({ label: f.label, total: round2(f.total) }))
      .sort((x, y) => y.total - x.total);
    if (priceFilmLines.length > 0) {
      const diff = round2(round2(materials) - priceFilmLines.reduce((sum, f) => sum + f.total, 0));
      if (diff !== 0 && Math.abs(diff) < 0.5) priceFilmLines[0].total = round2(priceFilmLines[0].total + diff);
    }

    return {
      date: new Date().toLocaleDateString("en-CA"),
      customer,
      floorLines: computed.floorSummaries.filter((fs) => !fs.hidden),
      floorGroups,
      priceFilmLines,
      filmLines: Object.entries(computed.byFilm).map(([id, v]) => ({
        label: filmPresets.find((f) => f.id === id)?.label || id,
        sqft: v.sqft,
        total: v.total,
      })),
      addonLines: appliedAddOns.map((a) => ({ name: a.name, total: addOnLineTotal(a) })),
      windowAddonLines: Object.entries(computed.byWindowAddOn).map(([name, total]) => ({ name, total })),
      grandSqft: computed.grandSqft,
      materialsTotal: computed.grandTotal,
      addonsTotal: addOnsTotal,
      windowAddonsTotal: computed.windowAddOnsTotal,
      travelTotal,
      subtotal,
      discountLabel: discountAmount > 0 ? (discountType === "percent" ? `Discount (${parseFloat(discountValue) || 0}%)` : "Discount") : "",
      discountAmount,
      discountedSubtotal,
      taxRate: parseFloat(taxRate) || 0,
      tax,
      total: finalTotal,
    };
  };

  const exportPDF = () => {
    const s = buildQuoteSummary();
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    let y = 20;

    // Header band
    doc.setFillColor(11, 15, 15);
    doc.rect(0, 0, pageWidth, 36, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.setFont(undefined, "bold");
    doc.text("Obscured Vision Tints", 14, 15);
    doc.setFontSize(9);
    doc.setFont(undefined, "normal");
    doc.setTextColor(0, 201, 200);
    doc.text("FLAT GLASS QUOTE", 14, 22);
    const contactLine = [businessInfo.phone, businessInfo.email, businessInfo.website].filter(Boolean).join("   |   ");
    if (contactLine) {
      doc.setFontSize(8);
      doc.setTextColor(190, 190, 190);
      doc.text(contactLine, 14, 29);
    }
    doc.setTextColor(180, 180, 180);
    doc.setFontSize(9);
    doc.text(s.date, pageWidth - 14, 15, { align: "right" });

    y = 46;
    doc.setTextColor(20, 20, 20);
    doc.setFontSize(11);
    doc.setFont(undefined, "bold");
    doc.text("Customer", 14, y);
    doc.setFont(undefined, "normal");
    doc.setFontSize(10);
    y += 6;
    if (s.customer.name) { doc.text(s.customer.name, 14, y); y += 5; }
    if (s.customer.projectName) { doc.text(`Project: ${s.customer.projectName}`, 14, y); y += 5; }
    if (s.customer.address) { doc.text(s.customer.address, 14, y); y += 5; }
    if (s.customer.city) { doc.text(s.customer.city, 14, y); y += 5; }
    if (s.customer.phone) { doc.text(s.customer.phone, 14, y); y += 5; }
    if (s.customer.email) { doc.text(s.customer.email, 14, y); y += 5; }

    // Start a new page whenever the next block wouldn't fit.
    const pageHeight = doc.internal.pageSize.getHeight();
    const ensure = (h) => {
      if (y + h > pageHeight - 16) {
        doc.addPage();
        y = 20;
        doc.setTextColor(20, 20, 20);
        doc.setFont(undefined, "normal");
        doc.setFontSize(10);
      }
    };
    const sectionTitle = (text) => {
      ensure(22);
      y += 6;
      doc.setFont(undefined, "bold");
      doc.setFontSize(11);
      doc.setTextColor(20, 20, 20);
      doc.text(text, 14, y);
      doc.setFont(undefined, "normal");
      doc.setFontSize(10);
      y += 7;
    };
    const plainRow = (label, value) => {
      ensure(7);
      doc.setFont(undefined, "normal");
      doc.setFontSize(10);
      doc.setTextColor(20, 20, 20);
      doc.text(label, 14, y);
      doc.text(value, pageWidth - 14, y, { align: "right" });
      y += 6;
    };

    sectionTitle("Breakdown by Floor & Room");
    // Columns: name | size x qty | area | price
    const COL_SIZE = 100;
    const COL_AREA = 160;
    const fit = (text, maxW) => {
      let t = String(text);
      if (doc.getTextWidth(t) <= maxW) return t;
      while (t.length > 1 && doc.getTextWidth(`${t}...`) > maxW) t = t.slice(0, -1);
      return `${t}...`;
    };
    doc.setFont(undefined, "normal");
    doc.setFontSize(8);
    doc.setTextColor(140, 140, 140);
    doc.text("Floor / room / window", 14, y);
    doc.text("Size x Qty", COL_SIZE, y);
    doc.text("Area", COL_AREA, y, { align: "right" });
    doc.text("Total", pageWidth - 14, y, { align: "right" });
    y += 2;
    doc.setDrawColor(225, 225, 225);
    doc.line(14, y, pageWidth - 14, y);
    y += 5;
    s.floorGroups.forEach((fg) => {
      ensure(24);
      doc.setFont(undefined, "bold");
      doc.setTextColor(20, 20, 20);
      doc.setFontSize(10);
      doc.text(fg.floorName, 14, y);
      doc.text(`${fg.floorSqft.toFixed(1)} sq ft`, COL_AREA, y, { align: "right" });
      doc.text(money(fg.floorTotal), pageWidth - 14, y, { align: "right" });
      y += 6;
      fg.rooms.forEach((rl) => {
        ensure(24);
        doc.setFont(undefined, "bold");
        doc.setFontSize(10);
        doc.setTextColor(60, 60, 60);
        doc.text(rl.roomName, 20, y);
        doc.text(`${rl.sqft.toFixed(1)} sq ft`, COL_AREA, y, { align: "right" });
        doc.text(money(rl.total), pageWidth - 14, y, { align: "right" });
        y += 5;
        if (rl.filmLines.length === 1) {
          doc.setFont(undefined, "normal");
          doc.setFontSize(8.5);
          doc.setTextColor(130, 130, 130);
          doc.text(`Film: ${rl.filmLines[0].label}`, 26, y);
          y += 4.8;
        }
        rl.windows.forEach((win) => {
          ensure(7);
          doc.setFont(undefined, "normal");
          doc.setFontSize(8.5);
          doc.setTextColor(100, 100, 100);
          const label = rl.filmLines.length > 1 ? `${win.name} (${win.film})` : win.name;
          doc.text(fit(label, COL_SIZE - 26 - 3), 26, y);
          doc.text(`${win.size}  x${win.qty}`, COL_SIZE, y);
          doc.text(`${win.sqft.toFixed(1)} sq ft`, COL_AREA, y, { align: "right" });
          y += 4.8;
          // Add-ons attached to this window
          win.addOns.forEach((a) => {
            ensure(6);
            doc.setFontSize(8);
            doc.setTextColor(110, 110, 110);
            doc.text(fit(`+ ${a.name}${a.qtyText ? ` (${a.qtyText})` : ""}`, COL_AREA - 32), 32, y);
            doc.text(money(a.total), pageWidth - 14, y, { align: "right" });
            y += 4.2;
          });
          // Window notes, wrapped
          if (win.notes) {
            doc.setFontSize(8);
            doc.setFont(undefined, "italic");
            doc.setTextColor(110, 110, 110);
            doc.splitTextToSize(`Note: ${win.notes}`, pageWidth - 14 - 32).forEach((ln) => {
              ensure(6);
              doc.text(ln, 32, y);
              y += 4.2;
            });
            doc.setFont(undefined, "normal");
          }
          doc.setFontSize(8.5);
        });
        if (rl.filmLines.length > 1) {
          // Several films in one room: show what each one costs.
          y += 0.8;
          rl.filmLines.forEach((fl) => {
            ensure(6);
            doc.setFont(undefined, "normal");
            doc.setFontSize(8.5);
            doc.setTextColor(130, 130, 130);
            doc.text(`${fl.label} (room total)`, 26, y);
            doc.text(money(fl.total), pageWidth - 14, y, { align: "right" });
            y += 4.8;
          });
        }
        y += 2.5;
      });
      y += 2;
    });
    ensure(10);
    y += 2;
    doc.setTextColor(20, 20, 20);
    doc.setFont(undefined, "bold");
    doc.setFontSize(10);
    doc.text("Total area", 14, y);
    doc.text(`${s.grandSqft.toFixed(1)} sq ft`, pageWidth - 14, y, { align: "right" });
    doc.setFont(undefined, "normal");
    y += 6;

    const hasAddOns = s.addonLines.length > 0 || s.windowAddonLines.length > 0;
    if (s.priceFilmLines.length > 0 || hasAddOns) {
      sectionTitle(hasAddOns ? "Pricing by Film & Add-Ons" : "Pricing by Film");
      s.priceFilmLines.forEach((f) => plainRow(f.label, money(f.total)));
      const addOnGroup = (title, lines) => {
        if (lines.length === 0) return;
        ensure(16);
        y += 3;
        doc.setFont(undefined, "bold");
        doc.setFontSize(10);
        doc.setTextColor(90, 90, 90);
        doc.text(title, 14, y);
        doc.setFont(undefined, "normal");
        y += 6;
        lines.forEach((a) => plainRow(a.name, money(a.total)));
      };
      addOnGroup("Add-Ons (Whole Job)", s.addonLines);
      addOnGroup("Add-Ons (Per Window)", s.windowAddonLines);
    }

    ensure(70);
    y += 6;
    doc.setDrawColor(220, 220, 220);
    doc.line(14, y, pageWidth - 14, y);
    y += 8;

    const totalsRow = (label, value, bold) => {
      doc.setFont(undefined, bold ? "bold" : "normal");
      doc.text(label, 14, y);
      doc.text(value, pageWidth - 14, y, { align: "right" });
      y += 6;
    };
    totalsRow("Materials & Labor", money(s.materialsTotal));
    if (s.travelTotal > 0) totalsRow("Travel", money(s.travelTotal));
    if (s.addonsTotal > 0) totalsRow("Add-Ons (Whole Job)", money(s.addonsTotal));
    if (s.windowAddonsTotal > 0) totalsRow("Add-Ons (Per Window)", money(s.windowAddonsTotal));
    totalsRow("Subtotal", money(s.subtotal));
    if (s.discountAmount > 0) totalsRow(s.discountLabel, `-${money(s.discountAmount)}`);
    if (s.tax > 0) totalsRow(`Tax (${s.taxRate}%)`, money(s.tax));
    y += 2;
    doc.setDrawColor(11, 15, 15);
    doc.line(14, y, pageWidth - 14, y);
    y += 8;
    doc.setFontSize(13);
    totalsRow("TOTAL", money(s.total), true);

    const filenameBase = (s.customer.name || "quote").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    doc.save(`ovt-quote-${filenameBase}-${s.date}.pdf`);
  };

  const emailQuote = () => {
    const s = buildQuoteSummary();
    const lines = [];
    lines.push(`Obscured Vision Tints — Flat Glass Quote`);
    const contactLine = [businessInfo.phone, businessInfo.email, businessInfo.website].filter(Boolean).join("  |  ");
    if (contactLine) lines.push(contactLine);
    lines.push(`Date: ${s.date}`);
    if (s.customer.name) lines.push(`Customer: ${s.customer.name}`);
    if (s.customer.projectName) lines.push(`Project: ${s.customer.projectName}`);
    if (s.customer.address) lines.push(`Address: ${s.customer.address}`);
    if (s.customer.city) lines.push(`City: ${s.customer.city}`);
    if (s.customer.phone) lines.push(`Phone: ${s.customer.phone}`);
    if (s.customer.email) lines.push(`Email: ${s.customer.email}`);
    lines.push("");
    lines.push("Breakdown by Floor & Room:");
    s.floorGroups.forEach((fg) => {
      lines.push(`${fg.floorName} — ${fg.floorSqft.toFixed(1)} sq ft — ${money(fg.floorTotal)}`);
      fg.rooms.forEach((rl) => {
        lines.push(`  ${rl.roomName} — ${rl.sqft.toFixed(1)} sq ft — ${money(rl.total)}`);
        if (rl.filmLines.length === 1) lines.push(`    Film: ${rl.filmLines[0].label}`);
        rl.windows.forEach((win) => {
          const label = rl.filmLines.length > 1 ? `${win.name} (${win.film})` : win.name;
          lines.push(`    ${label} — ${win.size} x${win.qty} — ${win.sqft.toFixed(1)} sq ft`);
          win.addOns.forEach((a) => lines.push(`      + ${a.name}${a.qtyText ? ` (${a.qtyText})` : ""} — ${money(a.total)}`));
          if (win.notes) lines.push(`      Note: ${win.notes}`);
        });
        if (rl.filmLines.length > 1) rl.filmLines.forEach((f) => lines.push(`    ${f.label} (room total) — ${money(f.total)}`));
      });
    });
    lines.push(`Total area: ${s.grandSqft.toFixed(1)} sq ft`);
    const hasAddOns = s.addonLines.length > 0 || s.windowAddonLines.length > 0;
    if (s.priceFilmLines.length > 0 || hasAddOns) {
      lines.push("");
      lines.push(hasAddOns ? "Pricing by Film & Add-Ons:" : "Pricing by Film:");
      s.priceFilmLines.forEach((f) => lines.push(`  ${f.label} — ${money(f.total)}`));
      if (s.addonLines.length > 0) {
        lines.push("  Add-Ons (Whole Job):");
        s.addonLines.forEach((a) => lines.push(`    ${a.name} — ${money(a.total)}`));
      }
      if (s.windowAddonLines.length > 0) {
        lines.push("  Add-Ons (Per Window):");
        s.windowAddonLines.forEach((a) => lines.push(`    ${a.name} — ${money(a.total)}`));
      }
    }
    lines.push("");
    lines.push(`Materials & Labor: ${money(s.materialsTotal)}`);
    if (s.travelTotal > 0) lines.push(`Travel: ${money(s.travelTotal)}`);
    if (s.addonsTotal > 0) lines.push(`Add-Ons (Whole Job): ${money(s.addonsTotal)}`);
    if (s.windowAddonsTotal > 0) lines.push(`Add-Ons (Per Window): ${money(s.windowAddonsTotal)}`);
    lines.push(`Subtotal: ${money(s.subtotal)}`);
    if (s.discountAmount > 0) lines.push(`${s.discountLabel}: -${money(s.discountAmount)}`);
    if (s.tax > 0) lines.push(`Tax (${s.taxRate}%): ${money(s.tax)}`);
    lines.push(`TOTAL: ${money(s.total)}`);
    lines.push("");
    lines.push("(Tip: tap \"Download PDF\" first if you'd like to attach a formatted quote to this email.)");

    const subject = `Flat Glass Quote — ${s.customer.name || "Obscured Vision Tints"}${s.customer.projectName ? ` (${s.customer.projectName})` : ""}`;
    const body = lines.join("\n");
    window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  // QuickBooks Online has native CSV import for Invoices (Sales > Invoices > Import
  // invoices), but NOT for Estimates — that needs a paid third-party app. So this
  // exports in the Invoice column format instead, ready for once a quote is accepted.
  // Two things to double check in QBO before importing: the Customer name below has
  // to exactly match an existing customer record, and the Product/Service names
  // (e.g. "Window Film Installation") need to exist in your QBO Products & Services
  // list — QBO will reject rows for names it doesn't recognize.
  const exportQuickBooksCSV = () => {
    const s = buildQuoteSummary();
    const invoiceNo = `OVT-${Date.now().toString().slice(-6)}`;
    const customerName = s.customer.name || "New Customer";
    const rows = [
      ["Invoice No", "Customer", "Invoice Date", "Product/Service", "Product/Service Description", "Product/Service Quantity", "Product/Service Rate", "Product/Service Amount"],
    ];
    s.filmLines.forEach((f) => {
      const rate = f.sqft > 0 ? f.total / f.sqft : 0;
      rows.push([invoiceNo, customerName, s.date, "Window Film Installation", f.label, f.sqft.toFixed(2), rate.toFixed(2), f.total.toFixed(2)]);
    });
    s.addonLines.forEach((a) => {
      rows.push([invoiceNo, customerName, s.date, "Add-On Service", a.name, "1", a.total.toFixed(2), a.total.toFixed(2)]);
    });
    s.windowAddonLines.forEach((a) => {
      rows.push([invoiceNo, customerName, s.date, "Caulking / Sealant", a.name, "1", a.total.toFixed(2), a.total.toFixed(2)]);
    });
    if (s.travelTotal > 0) {
      rows.push([invoiceNo, customerName, s.date, "Travel", "Trip / mileage charge", "1", s.travelTotal.toFixed(2), s.travelTotal.toFixed(2)]);
    }
    if (s.discountAmount > 0) {
      rows.push([invoiceNo, customerName, s.date, "Discount", s.discountLabel, "1", (-s.discountAmount).toFixed(2), (-s.discountAmount).toFixed(2)]);
    }
    if (s.tax > 0) {
      rows.push([invoiceNo, customerName, s.date, "Sales Tax", `Tax @ ${s.taxRate}%`, "1", s.tax.toFixed(2), s.tax.toFixed(2)]);
    }

    const csv = rows.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const filenameBase = customerName.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    link.download = `ovt-quote-${filenameBase}-${s.date}-quickbooks.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Builds the same set of line items as the CSV export, but POSTs them
  // straight to your connected QuickBooks company via the API instead of
  // downloading a file — creates a real invoice you can open right away.
  const createQuickBooksInvoice = async () => {
    const s = buildQuoteSummary();
    const customerName = s.customer.name || "New Customer";
    const lineItems = [];
    s.filmLines.forEach((f) => {
      const rate = f.sqft > 0 ? f.total / f.sqft : 0;
      lineItems.push({ productName: "Window Film Installation", description: f.label, qty: Number(f.sqft.toFixed(2)), rate: Number(rate.toFixed(2)), amount: Number(f.total.toFixed(2)) });
    });
    s.addonLines.forEach((a) => {
      lineItems.push({ productName: "Add-On Service", description: a.name, qty: 1, rate: Number(a.total.toFixed(2)), amount: Number(a.total.toFixed(2)) });
    });
    s.windowAddonLines.forEach((a) => {
      lineItems.push({ productName: "Caulking / Sealant", description: a.name, qty: 1, rate: Number(a.total.toFixed(2)), amount: Number(a.total.toFixed(2)) });
    });
    if (s.travelTotal > 0) {
      lineItems.push({ productName: "Travel", description: "Trip / mileage charge", qty: 1, rate: Number(s.travelTotal.toFixed(2)), amount: Number(s.travelTotal.toFixed(2)) });
    }
    if (s.discountAmount > 0) {
      lineItems.push({ productName: "Discount", description: s.discountLabel, qty: 1, rate: Number((-s.discountAmount).toFixed(2)), amount: Number((-s.discountAmount).toFixed(2)) });
    }
    if (s.tax > 0) {
      lineItems.push({ productName: "Sales Tax", description: `Tax @ ${s.taxRate}%`, qty: 1, rate: Number(s.tax.toFixed(2)), amount: Number(s.tax.toFixed(2)) });
    }

    setQbBusy(true);
    try {
      const res = await fetch("/api/qb/create-invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerName, lineItems }),
      });
      const data = await res.json();
      if (data.success) {
        setStatus("Invoice created in QuickBooks.");
        window.open(data.viewUrl, "_blank");
      } else if (data.error === "not_connected") {
        setQbConnected(false);
        setStatus("QuickBooks isn't connected — tap Connect QuickBooks first.");
      } else {
        setStatus(data.message || "Couldn't create the invoice — try again.");
      }
    } catch (e) {
      setStatus("Couldn't reach QuickBooks — check your connection and try again.");
    } finally {
      setQbBusy(false);
      setTimeout(() => setStatus(""), 6000);
    }
  };

  return (
    <div style={{ background: PAPER, minHeight: "100vh", color: INK, fontFamily: "'Helvetica Neue', Arial, sans-serif" }}>
      <div style={{ background: INK, color: "#fff" }}>
        <div className="max-w-6xl mx-auto px-6 py-5 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <HexBadge />
            <div>
              <div style={{ fontStyle: "italic", fontWeight: 800, fontSize: 20 }}>Obscured Vision <span style={{ color: TEAL }}>Tints</span></div>
              <div style={{ fontSize: 11, color: "#9ca3af", letterSpacing: 1.5, textTransform: "uppercase" }}>Floor / Room Flat Glass Quote</div>
              {(businessInfo.phone || businessInfo.email || businessInfo.website) && (
                <div style={{ fontSize: 11, color: "#d1d5db", marginTop: 3 }}>
                  {[businessInfo.phone, businessInfo.email, businessInfo.website].filter(Boolean).join("  ·  ")}
                </div>
              )}
            </div>
          </div>
          <div className="flex gap-2 print:hidden overflow-x-auto pb-1" style={{ WebkitOverflowScrolling: "touch", scrollbarWidth: "thin" }}>
            <button onClick={() => setShowBusinessInfo(true)} className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded" style={{ background: "transparent", color: "#fff", border: "1px solid #3a3a3a" }} title="Your contact info"><Settings size={15} /></button>
            <button onClick={() => setShowSaved(true)} className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded" style={{ background: "#242424", color: "#fff" }}><FolderOpen size={15} /> Saved ({saved.length})</button>
            <button onClick={newQuote} className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded" style={{ background: "transparent", color: "#fff", border: "1px solid #3a3a3a" }}><Plus size={15} /> New</button>
            <button onClick={saveQuote} className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded" style={{ background: TEAL, color: INK }}><Save size={15} /> {currentQuoteId ? "Update" : "Save"}</button>
            <button onClick={exportPDF} className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded" style={{ background: "transparent", color: "#fff", border: "1px solid #3a3a3a" }}><Download size={15} /> PDF</button>
            <button onClick={emailQuote} className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded" style={{ background: "transparent", color: "#fff", border: "1px solid #3a3a3a" }}><Mail size={15} /> Email</button>
            {qbConnected ? (
              <button onClick={createQuickBooksInvoice} disabled={qbBusy} className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded" style={{ background: "transparent", color: "#fff", border: "1px solid #3a3a3a", opacity: qbBusy ? 0.6 : 1 }}>
                <FileSpreadsheet size={15} /> {qbBusy ? "Creating…" : "Create QB Invoice"}
              </button>
            ) : (
              <button onClick={() => { window.location.href = "/api/qb/connect"; }} className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded" style={{ background: "transparent", color: "#fff", border: "1px solid #3a3a3a" }}>
                <FileSpreadsheet size={15} /> Connect QuickBooks
              </button>
            )}
            <button onClick={exportQuickBooksCSV} className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded" style={{ background: "transparent", color: "#fff", border: "1px solid #3a3a3a" }} title="Download as CSV instead">CSV</button>
            <button onClick={() => window.print()} className="shrink-0 flex items-center gap-1.5 px-3 py-2 text-sm font-semibold rounded" style={{ background: "transparent", color: "#fff", border: "1px solid #3a3a3a" }}><Printer size={15} /> Print</button>
          </div>
        </div>
        <div style={{ height: 3, background: `linear-gradient(90deg, ${TEAL}, transparent)` }} />
      </div>

      {status && <div className="max-w-6xl mx-auto px-6 pt-3 text-sm font-semibold" style={{ color: TEAL_DEEP }}>{status}</div>}

      <div className="max-w-6xl mx-auto px-6 py-8 grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <section style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 8 }} className="p-5">
            <SectionTitle>Customer</SectionTitle>
            <div className="grid grid-cols-2 gap-3 mt-3">
              <div><MiniLabel>Name</MiniLabel><input value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} className="w-full text-sm px-2.5 py-2 rounded border" style={{ borderColor: "#ddd" }} /></div>
              <div><MiniLabel>Phone</MiniLabel><input value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} className="w-full text-sm px-2.5 py-2 rounded border" style={{ borderColor: "#ddd" }} /></div>
              <div><MiniLabel>Email</MiniLabel><input value={customer.email} onChange={(e) => setCustomer({ ...customer, email: e.target.value })} className="w-full text-sm px-2.5 py-2 rounded border" style={{ borderColor: "#ddd" }} /></div>
              <div><MiniLabel>Project Name</MiniLabel><input value={customer.projectName} onChange={(e) => setCustomer({ ...customer, projectName: e.target.value })} placeholder="e.g. Oshawa House" className="w-full text-sm px-2.5 py-2 rounded border" style={{ borderColor: "#ddd" }} /></div>
              <div className="col-span-2"><MiniLabel>Address</MiniLabel><input value={customer.address} onChange={(e) => setCustomer({ ...customer, address: e.target.value })} className="w-full text-sm px-2.5 py-2 rounded border" style={{ borderColor: "#ddd" }} /></div>
              <div className="col-span-2"><MiniLabel>City</MiniLabel><input value={customer.city} onChange={(e) => setCustomer({ ...customer, city: e.target.value })} className="w-full text-sm px-2.5 py-2 rounded border" style={{ borderColor: "#ddd" }} /></div>
            </div>
          </section>

          <PhotoAlbum albumId={albumId} open={!collapsed.photos} onToggle={() => toggleSection("photos")} />

          {floors.map((fl) => {
            const fs = computed.floorSummaries.find((s) => s.id === fl.id);

            if (fl.hidden) {
              return (
                <div key={fl.id} style={{ border: "1px dashed #ccc", borderRadius: 8, background: "#fafafa" }} className="p-4 flex items-center justify-between">
                  <span className="text-sm font-semibold" style={{ color: STEEL }}>
                    {fl.name} <span className="text-xs font-normal">(hidden — excluded from totals)</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <button onClick={() => toggleFloorHidden(fl.id)} className="flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded" style={{ background: "#fff", color: TEAL_DEEP, border: `1px solid ${TEAL}` }}>
                      <Eye size={14} /> Show
                    </button>
                    {floors.length > 1 && <button onClick={() => removeFloor(fl.id)} className="text-red-500 p-1"><Trash2 size={15} /></button>}
                  </div>
                </div>
              );
            }

            return (
              <section key={fl.id} style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 8 }} className="p-5">
                <div className="mb-3">
                  <input value={fl.name} onChange={(e) => renameFloor(fl.id, e.target.value)} style={{ fontWeight: 800, fontSize: 15, border: "none", background: "transparent", width: "100%" }} className="focus:outline-none" />
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mt-1">
                    <div className="text-xs" style={{ color: STEEL }}>
                      {fs.sqft.toFixed(2)} sq ft &middot; {fs.edge.toFixed(1)} lin ft &middot; <span style={{ fontWeight: 700, color: INK }}>{money(fs.total)}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <button onClick={() => duplicateFloor(fl.id)} className="flex items-center gap-1 text-xs font-semibold px-2 py-1.5" style={{ color: TEAL_DEEP }} title="Duplicate floor"><Copy size={14} /> Duplicate</button>
                      <button onClick={() => toggleFloorHidden(fl.id)} className="flex items-center gap-1 text-xs font-semibold px-2 py-1.5" style={{ color: STEEL }} title="Hide floor"><EyeOff size={14} /> Hide</button>
                      {floors.length > 1 && <button onClick={() => removeFloor(fl.id)} className="flex items-center gap-1 text-xs font-semibold px-2 py-1.5 text-red-500" title="Delete floor"><Trash2 size={14} /> Delete</button>}
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  {fl.rooms.map((r) => (
                    <RoomCard
                      key={r.id}
                      room={r}
                      filmPresets={filmPresets}
                      addOnPresets={addOnPresets}
                      onRename={(name) => renameRoom(fl.id, r.id, name)}
                      onRemoveRoom={() => removeRoom(fl.id, r.id)}
                      onAddWindow={(pin) => addWindow(fl.id, r.id, pin)}
                      onUpdateWindow={(winId, field, value) => updateWindow(fl.id, r.id, winId, field, value)}
                      onRemoveWindow={(winId) => removeWindow(fl.id, r.id, winId)}
                      onDuplicateWindow={(winId) => duplicateWindow(fl.id, r.id, winId)}
                      onToggleWindowHidden={(winId) => toggleWindowHidden(fl.id, r.id, winId)}
                      onAddWindowAddOn={(winId, presetId) => addWindowAddOn(fl.id, r.id, winId, presetId)}
                      onUpdateWindowAddOn={(winId, addOnId, field, value) => updateWindowAddOn(fl.id, r.id, winId, addOnId, field, value)}
                      onRemoveWindowAddOn={(winId, addOnId) => removeWindowAddOn(fl.id, r.id, winId, addOnId)}
                      onApplyFilmToAll={(filmId) => applyFilmToAllWindows(fl.id, r.id, filmId)}
                      onDuplicate={() => duplicateRoom(fl.id, r.id)}
                      onToggleHidden={() => toggleRoomHidden(fl.id, r.id)}
                    />
                  ))}
                </div>

                <button
                  onClick={() => addRoom(fl.id)}
                  className="w-full flex items-center justify-center gap-1.5 text-sm font-semibold py-2.5 mt-3 rounded"
                  style={{ background: PAPER, color: TEAL_DEEP, border: `1px dashed ${TEAL}` }}
                >
                  <Plus size={14} /> Add Room
                </button>
              </section>
            );
          })}

          <button onClick={addFloor} className="w-full flex items-center justify-center gap-2 text-sm font-semibold py-3 rounded" style={{ background: "#fff", color: TEAL_DEEP, border: `1px dashed ${TEAL}` }}>
            <Plus size={16} /> Add Floor
          </button>

          <section style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 8 }} className="p-5">
            <SectionHeader title="Add-Ons & Extra Charges" collapsed={!!collapsed.addons} onToggle={() => toggleSection("addons")} summary={appliedAddOns.length > 0 ? `${appliedAddOns.length} applied · ${money(addOnsTotal)}` : "none applied"} />
            {!collapsed.addons && (
            <>
            <div className="text-xs mt-1" style={{ color: STEEL }}>Manage your standard charges below, then add them to this specific quote in the section underneath.</div>

            <div className="mt-4">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold uppercase" style={{ color: TEAL_DEEP, letterSpacing: 1 }}>Your Add-On Presets</div>
                <button onClick={addAddOnPreset} className="flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded" style={{ background: PAPER, color: TEAL_DEEP, border: `1px solid ${TEAL}` }}>
                  <Plus size={12} /> Add
                </button>
              </div>
              <div className="space-y-2 mt-2">
                {addOnPresets.map((a) => (
                  <div key={a.id} style={{ border: "1px solid #eee", borderRadius: 6 }} className="p-2">
                    <div className="grid grid-cols-12 gap-2 items-end">
                      <div className="col-span-4">
                        <MiniLabel>Name</MiniLabel>
                        <input value={a.name} onChange={(e) => updateAddOnPreset(a.id, "name", e.target.value)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
                      </div>
                      <div className="col-span-3">
                        <MiniLabel>Unit</MiniLabel>
                        <select value={a.unit} onChange={(e) => updateAddOnPreset(a.id, "unit", e.target.value)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }}>
                          {Object.entries(UNIT_LABELS).map(([val, label]) => <option key={val} value={val}>{label}</option>)}
                        </select>
                      </div>
                      <div className="col-span-2">
                        <MiniLabel>Rate</MiniLabel>
                        <input type="number" step="0.25" value={a.rate} onChange={(e) => updateAddOnPreset(a.id, "rate", parseFloat(e.target.value) || 0)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
                      </div>
                      <div className="col-span-2">
                        <MiniLabel>Note</MiniLabel>
                        <input value={a.note} onChange={(e) => updateAddOnPreset(a.id, "note", e.target.value)} placeholder="e.g. price range" className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
                      </div>
                      <div className="col-span-1 flex justify-end">
                        <button onClick={() => removeAddOnPreset(a.id)} className="text-red-500 p-1.5"><Trash2 size={15} /></button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="text-xs font-bold uppercase" style={{ color: TEAL_DEEP, letterSpacing: 1 }}>Applied to Whole Job</div>
                <select
                  onChange={(e) => { if (e.target.value) { addAppliedAddOn(e.target.value); e.target.value = ""; } }}
                  defaultValue=""
                  className="text-sm px-2 py-1.5 rounded border"
                  style={{ borderColor: "#ddd" }}
                >
                  <option value="" disabled>+ Add a charge...</option>
                  {addOnPresets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </div>

              <div className="space-y-2 mt-2">
                {appliedAddOns.length === 0 && <div className="text-xs" style={{ color: STEEL }}>No add-ons applied to this quote yet.</div>}
                {appliedAddOns.map((line) => (
                  <div key={line.id} style={{ border: "1px solid #eee", borderRadius: 6 }} className="p-2">
                    <div className="grid grid-cols-12 gap-2 items-end">
                      <div className="col-span-4">
                        <MiniLabel>Charge</MiniLabel>
                        <input value={line.name} onChange={(e) => updateAppliedAddOn(line.id, "name", e.target.value)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
                      </div>
                      <div className="col-span-2">
                        <MiniLabel>Rate</MiniLabel>
                        <input type="number" step="0.25" value={line.rate} onChange={(e) => updateAppliedAddOn(line.id, "rate", parseFloat(e.target.value) || 0)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
                      </div>
                      <div className="col-span-3">
                        <MiniLabel>{UNIT_QTY_LABELS[line.unit]}</MiniLabel>
                        <input type="number" step="0.5" value={line.qty} onChange={(e) => updateAppliedAddOn(line.id, "qty", e.target.value)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
                      </div>
                      <div className="col-span-2 text-right">
                        <MiniLabel>Total</MiniLabel>
                        <div style={{ fontFamily: "ui-monospace, monospace", fontWeight: 700 }} className="text-sm">{money(addOnLineTotal(line))}</div>
                      </div>
                      <div className="col-span-1 flex justify-end">
                        <button onClick={() => removeAppliedAddOn(line.id)} className="text-red-500 p-1.5"><Trash2 size={15} /></button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            </>
            )}
          </section>

          <section style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 8 }} className="p-5">
            <SectionHeader title="Roll & Cut Planning" collapsed={!!collapsed.roll} onToggle={() => toggleSection("roll")} summary={`${rollResults.length} film${rollResults.length !== 1 ? "s" : ""}`} />
            {!collapsed.roll && (
            <>
            <div className="text-xs mt-1" style={{ color: STEEL }}>
              Groups every pane by the actual film product (or preset, if you haven't typed one in yet) and tells you the smallest roll width that covers it.
            </div>
            <div className="grid grid-cols-3 gap-3 mt-3">
              <div>
                <MiniLabel>Length buffer — extra to pull (in)</MiniLabel>
                <input type="number" step="0.25" value={rollBuffer} onChange={(e) => setRollBuffer(parseFloat(e.target.value) || 0)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
              </div>
              <div>
                <MiniLabel>Width margin — cross (in)</MiniLabel>
                <input type="number" step="0.125" value={crossBuffer} onChange={(e) => setCrossBuffer(parseFloat(e.target.value) || 0)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
              </div>
              <div>
                <MiniLabel>Blade width / kerf (in)</MiniLabel>
                <input type="number" step="0.03125" value={kerf} onChange={(e) => setKerf(parseFloat(e.target.value) || 0)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
              </div>
            </div>
            <div className="text-xs mt-1.5" style={{ color: STEEL }}>
              Length buffer only pads the length you pull off the roll. Width margin only pads the cross-cut — keep this at 0 if a piece is meant to use the full roll width.
            </div>
            <div className="mt-3">
              <MiniLabel>Roll widths you stock (in)</MiniLabel>
              <div className="flex gap-2">
                {rollWidths.map((w, i) => (
                  <input
                    key={i}
                    type="number"
                    value={w}
                    onChange={(e) => updateRollWidth(i, parseFloat(e.target.value) || 0)}
                    className="w-16 text-sm px-2 py-1.5 rounded border"
                    style={{ borderColor: "#ddd" }}
                  />
                ))}
              </div>
            </div>

            <div className="mt-4 space-y-3">
              {rollResults.length === 0 && (
                <div className="text-xs" style={{ color: STEEL }}>Add window measurements above to see roll recommendations.</div>
              )}
              {rollResults.length > 0 && (
                <button
                  onClick={() => {
                    const allOpen = rollResults.every((g) => expandedGroups[g.key]);
                    const next = {};
                    rollResults.forEach((g) => { next[g.key] = !allOpen; });
                    setExpandedGroups(next);
                  }}
                  className="text-xs font-semibold px-3 py-1.5 rounded"
                  style={{ background: PAPER, color: TEAL_DEEP, border: `1px solid ${TEAL}` }}
                >
                  {rollResults.every((g) => expandedGroups[g.key]) ? "Hide all cut layouts" : "Show all cut layouts"}
                </button>
              )}
              {rollResults.map((g) => {
                const useSplit = !!(splitMode[g.key] && g.splitPlan);
                return (
                  <div key={g.key} style={{ border: "1px solid #eee", borderRadius: 6 }} className="p-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div>
                        <div className="text-sm font-semibold">{g.displayName}</div>
                        <div className="text-xs" style={{ color: STEEL }}>
                          {g.pieceCount} piece{g.pieceCount !== 1 ? "s" : ""} &middot; needs at least {g.maxCross.toFixed(2)}" cross
                        </div>
                      </div>
                      {!useSplit && (
                        <div className="flex items-center gap-2">
                          <MiniLabel>Roll width</MiniLabel>
                          <select
                            value={g.chosenWidth}
                            onChange={(e) => setRollOverrides((o) => ({ ...o, [g.key]: parseFloat(e.target.value) }))}
                            className="text-sm px-2 py-1 rounded border"
                            style={{ borderColor: "#ddd" }}
                          >
                            {g.availableWidths.map((w) => (
                              <option key={w} value={w}>{w}"</option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                    {g.spliceCount > 0 && (
                      <div className="text-xs mt-1.5" style={{ color: "#b45309" }}>
                        {g.spliceCount} piece{g.spliceCount !== 1 ? "s are" : " is"} wider than a {useSplit ? "stocked" : `${g.chosenWidth}"`} roll — shown as spliced strips (direction locked, {SPLICE_OVERLAP_IN}" overlap).
                      </div>
                    )}

                    {g.splitPlan && (() => {
                      const sp = g.splitPlan;
                      const widthsText = sp.tiers.map((t) => `${t.width}"`).join(" + ");
                      const singleWaste = plansWaste([{ width: g.chosenWidth, rolls: g.rolls }]).wastePct;
                      const splitWaste = plansWaste(sp.tiers).wastePct;
                      const saves = sp.areaSaved > 0.05;
                      const verdict = saves
                        ? `uses ${sp.areaSaved.toFixed(1)} sq ft less film`
                        : sp.areaSaved < -0.05
                        ? `uses ${(-sp.areaSaved).toFixed(1)} sq ft more film`
                        : "uses about the same film";
                      return (
                        <div className="mt-2 p-2" style={{ background: useSplit || saves ? "#f0fffe" : PAPER, border: `1px solid ${useSplit || saves ? TEAL : "#eee"}`, borderRadius: 6 }}>
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <div className="text-xs" style={{ color: useSplit || saves ? TEAL_DEEP : STEEL }}>
                              {useSplit
                                ? `Using ${widthsText} rolls instead of one ${g.chosenWidth}" roll`
                                : `Combine ${widthsText} rolls — ${verdict}`}
                            </div>
                            <button
                              onClick={() => setSplitMode((sm) => ({ ...sm, [g.key]: !sm[g.key] }))}
                              className="text-xs font-semibold px-2 py-1 rounded"
                              style={{ background: useSplit ? INK : "#fff", color: useSplit ? "#fff" : TEAL_DEEP, border: `1px solid ${TEAL}` }}
                            >
                              {useSplit ? "Use single roll instead" : "Use combined rolls"}
                            </button>
                          </div>
                          <div className="text-xs mt-1" style={{ color: STEEL }}>
                            One {g.chosenWidth}" roll: {feetInches(g.totalLengthIn)} long &middot; {sp.singleArea.toFixed(1)} sq ft of film &middot; {singleWaste.toFixed(1)}% waste
                            <br />
                            {widthsText}: {sp.tiers.map((t) => `${feetInches(t.totalLength)} of ${t.width}"`).join(" + ")} &middot; {sp.area.toFixed(1)} sq ft of film &middot; {splitWaste.toFixed(1)}% waste
                          </div>
                        </div>
                      );
                    })()}

                    {(() => {
                      const plans = useSplit
                        ? g.splitPlan.tiers.map((t) => ({ width: t.width, totalLength: t.totalLength, pieceCount: t.pieceCount, rolls: t.rolls }))
                        : [{ width: g.chosenWidth, totalLength: g.totalLengthIn, pieceCount: g.pieceCount, rolls: g.rolls }];
                      const totalLen = plans.reduce((s, p) => s + p.totalLength, 0);
                      const totalRolls = plans.reduce((s, p) => s + p.rolls.length, 0);
                      const wasteAll = plansWaste(plans);
                      return (
                        <>
                          <div className="flex justify-between mt-2 text-sm">
                            <span style={{ color: STEEL }}>{useSplit ? "Total length needed" : "Length needed"}</span>
                            <span style={{ fontFamily: "ui-monospace, monospace", fontWeight: 700 }}>
                              {totalLen.toFixed(1)}" ({feetInches(totalLen)})
                            </span>
                          </div>
                          <div className="text-xs mt-0.5" style={{ color: STEEL }}>
                            {plans.map((p) => `${p.rolls.length} × ${p.width}" roll${p.rolls.length !== 1 ? "s" : ""}`).join(" + ")} (100' rolls)
                          </div>
                          <div className="text-xs mt-0.5 font-semibold" style={{ color: wasteAll.wastePct > 25 ? "#b45309" : TEAL_DEEP }}>
                            Waste: {wasteAll.wastePct.toFixed(1)}% &middot; {wasteAll.usedArea.toFixed(1)} sq ft of film for {wasteAll.pieceArea.toFixed(1)} sq ft of pieces
                          </div>
                          <button
                            onClick={() => setExpandedGroups((eg) => ({ ...eg, [g.key]: !eg[g.key] }))}
                            className="text-xs font-semibold mt-2"
                            style={{ color: TEAL_DEEP }}
                          >
                            {expandedGroups[g.key] ? "Hide cut layouts" : `Show cut layout${totalRolls > 1 ? "s" : ""}`}
                          </button>
                          {expandedGroups[g.key] && (
                            <div className="mt-2 space-y-3">
                              {plans.map((p) =>
                                p.rolls.map((roll, ri) => (
                                  <RollView
                                    key={`${p.width}-${ri}`}
                                    roll={roll}
                                    rollNumber={useSplit ? `${ri + 1} (${p.width}")` : ri + 1}
                                    rollWidth={p.width}
                                    cutMarks={cutMarks}
                                    onToggleCut={toggleCut}
                                    selectedId={selectedPieceId}
                                    onSelect={setSelectedPieceId}
                                  />
                                ))
                              )}
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                );
              })}
            </div>
            </>
            )}
          </section>
        </div>

        <div className="lg:col-span-1">
          <div style={{ position: "sticky", top: 20 }} className="space-y-4">
            <div style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 8 }} className="p-5">
              <SectionTitle>Per Floor</SectionTitle>
              <div className="mt-3 space-y-2 text-sm">
                {computed.floorSummaries.filter((fs) => !fs.hidden).map((fs) => (
                  <div key={fs.id} className="flex flex-wrap justify-between gap-x-2">
                    <span style={{ color: STEEL }}>{fs.name}</span>
                    <span style={{ fontFamily: "ui-monospace, monospace" }}>{fs.sqft.toFixed(1)} sf &middot; {fs.edge.toFixed(1)} lin ft &middot; {money(fs.total)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 8 }} className="p-5">
              <SectionTitle>Price by Film</SectionTitle>
              <div className="mt-3 space-y-2 text-sm">
                {Object.keys(computed.byFilmName).length === 0 && <div style={{ color: STEEL }} className="text-xs">No windows added yet.</div>}
                {Object.entries(computed.byFilmName).map(([key, v]) => (
                  <div key={key} className="flex justify-between gap-2">
                    <span style={{ color: STEEL }}>{v.label}</span>
                    <span style={{ fontFamily: "ui-monospace, monospace" }}>{v.sqft.toFixed(1)} sf &middot; {money(v.total)}</span>
                  </div>
                ))}
              </div>
            </div>

            {appliedAddOns.length > 0 && (
              <div style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 8 }} className="p-5">
                <SectionTitle>Add-Ons (Whole Job)</SectionTitle>
                <div className="mt-3 space-y-2 text-sm">
                  {appliedAddOns.map((a) => (
                    <div key={a.id} className="flex justify-between">
                      <span style={{ color: STEEL }}>{a.name}</span>
                      <span style={{ fontFamily: "ui-monospace, monospace" }}>{money(addOnLineTotal(a))}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {Object.keys(computed.byWindowAddOn).length > 0 && (
              <div style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 8 }} className="p-5">
                <SectionTitle>Add-Ons (Per Window)</SectionTitle>
                <div className="mt-3 space-y-2 text-sm">
                  {Object.entries(computed.byWindowAddOn).map(([name, total]) => (
                    <div key={name} className="flex justify-between gap-2">
                      <span style={{ color: STEEL }}>{name}{computed.byWindowAddOnFt[name] ? ` · ${computed.byWindowAddOnFt[name].toFixed(1)} lin ft` : ""}</span>
                      <span style={{ fontFamily: "ui-monospace, monospace" }}>{money(total)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 8 }} className="p-5">
              <SectionTitle>Travel</SectionTitle>
              <div className="grid grid-cols-3 gap-3 mt-3">
                <div>
                  <MiniLabel>Base fee ($)</MiniLabel>
                  <input type="number" value={tripFee} onChange={(e) => setTripFee(e.target.value)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
                </div>
                <div>
                  <MiniLabel>Distance (km)</MiniLabel>
                  <input type="number" value={kmTraveled} onChange={(e) => setKmTraveled(e.target.value)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
                </div>
                <div>
                  <MiniLabel>Rate ($/km)</MiniLabel>
                  <input type="number" step="0.05" value={fuelRatePerKm} onChange={(e) => setFuelRatePerKm(e.target.value)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
                </div>
              </div>
              <div className="flex justify-between mt-2 text-sm">
                <span style={{ color: STEEL }}>Travel total</span>
                <span style={{ fontFamily: "ui-monospace, monospace", fontWeight: 700 }}>{money(travelTotal)}</span>
              </div>
            </div>

            <div style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 8 }} className="p-5">
              <SectionHeader title="Discount" collapsed={!!collapsed.discount} onToggle={() => toggleSection("discount")} summary={discountAmount > 0 ? `-${money(discountAmount)}` : "none"} />
              {!collapsed.discount && (
              <>
              <div className="text-xs mt-1" style={{ color: STEEL }}>Leave blank for no discount — it won't appear on the quote at all unless there's a value here.</div>
              <div className="grid grid-cols-2 gap-3 mt-3">
                <div>
                  <MiniLabel>Type</MiniLabel>
                  <select value={discountType} onChange={(e) => setDiscountType(e.target.value)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }}>
                    <option value="percent">Percent (%)</option>
                    <option value="flat">Flat amount ($)</option>
                    <option value="per_sqft">Per sq ft ($/sq ft)</option>
                  </select>
                </div>
                <div>
                  <MiniLabel>{discountType === "percent" ? "Discount (%)" : discountType === "per_sqft" ? "Off per sq ft ($)" : "Discount ($)"}</MiniLabel>
                  <input type="number" step="0.5" value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} placeholder="0" className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
                </div>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between mt-2 text-sm">
                  <span style={{ color: STEEL }}>Discount amount</span>
                  <span style={{ fontFamily: "ui-monospace, monospace", fontWeight: 700, color: "#b91c1c" }}>-{money(discountAmount)}</span>
                </div>
              )}
            </>
            )}
            </div>

            <div style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 8 }} className="p-5 print:hidden">
              <SectionHeader title="Job Details (Your Reference Only)" collapsed={!!collapsed.job} onToggle={() => toggleSection("job")} summary={`${paymentMethod === "cash" ? "Cash" : paymentMethod === "etransfer" ? "E-Transfer" : "no method"}${noTax ? " · no tax" : ""}`} />
              {!collapsed.job && (
              <>
              <div className="text-xs mt-1" style={{ color: STEEL }}>Never shown on the quote — just for you to keep track of.</div>
              <div className="mt-3">
                <MiniLabel>Payment Method</MiniLabel>
                <div className="flex gap-2 mt-1">
                  {["cash", "etransfer"].map((m) => (
                    <button
                      key={m}
                      onClick={() => setPaymentMethod(paymentMethod === m ? "" : m)}
                      className="flex-1 text-sm font-semibold py-2 rounded"
                      style={paymentMethod === m ? { background: TEAL, color: INK } : { background: PAPER, color: STEEL, border: "1px solid #ddd" }}
                    >
                      {m === "cash" ? "Cash" : "E-Transfer"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between mt-3">
                <MiniLabel>No Tax on This Job</MiniLabel>
                <button
                  onClick={() => setNoTax((v) => !v)}
                  style={{ width: 42, height: 24, borderRadius: 12, background: noTax ? TEAL : "#ddd", position: "relative", transition: "background 0.15s" }}
                >
                  <span style={{ position: "absolute", top: 2, left: noTax ? 20 : 2, width: 20, height: 20, borderRadius: "50%", background: "#fff", transition: "left 0.15s" }} />
                </button>
              </div>
            </>
            )}
            </div>

            <div style={{ background: INK, color: "#fff", borderRadius: 8 }} className="p-5">
              <div style={{ fontSize: 11, letterSpacing: 1.5, textTransform: "uppercase", color: "#9ca3af" }}>Quote Total</div>
              <div className="mt-4 space-y-2 text-sm">
                <div className="flex justify-between"><span style={{ color: "#9ca3af" }}>Total sq ft</span><span style={{ fontFamily: "ui-monospace, monospace" }}>{computed.grandSqft.toFixed(2)}</span></div>
                <div className="flex justify-between"><span style={{ color: "#9ca3af" }}>Total caulking (lin ft)</span><span style={{ fontFamily: "ui-monospace, monospace" }}>{computed.grandEdge.toFixed(1)}</span></div>
                <div className="flex justify-between"><span style={{ color: "#9ca3af" }}>Materials + labor</span><span style={{ fontFamily: "ui-monospace, monospace" }}>{money(computed.grandTotal)}</span></div>
                <div className="flex justify-between"><span style={{ color: "#9ca3af" }}>Add-Ons (Whole Job)</span><span style={{ fontFamily: "ui-monospace, monospace" }}>{money(addOnsTotal)}</span></div>
                <div className="flex justify-between"><span style={{ color: "#9ca3af" }}>Add-Ons (Per Window)</span><span style={{ fontFamily: "ui-monospace, monospace" }}>{money(computed.windowAddOnsTotal)}</span></div>
                <div className="flex justify-between"><span style={{ color: "#9ca3af" }}>Travel</span><span style={{ fontFamily: "ui-monospace, monospace" }}>{money(travelTotal)}</span></div>
                <div className="flex justify-between"><span style={{ color: "#9ca3af" }}>Subtotal</span><span style={{ fontFamily: "ui-monospace, monospace" }}>{money(subtotal)}</span></div>
                {discountAmount > 0 && (
                  <div className="flex justify-between"><span style={{ color: "#9ca3af" }}>Discount</span><span style={{ fontFamily: "ui-monospace, monospace", color: "#f87171" }}>-{money(discountAmount)}</span></div>
                )}
                <div className="flex items-center justify-between">
                  <span style={{ color: "#9ca3af" }}>Tax rate (%){noTax ? " — off" : ""}</span>
                  <input type="number" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} disabled={noTax} className="w-16 text-sm px-2 py-1 rounded text-right" style={{ background: "#242424", color: noTax ? "#6b7280" : "#fff", border: "1px solid #3a3a3a" }} />
                </div>
                <div className="flex justify-between"><span style={{ color: "#9ca3af" }}>Tax</span><span style={{ fontFamily: "ui-monospace, monospace" }}>{money(tax)}</span></div>
              </div>
              <div style={{ height: 1, background: "#333" }} className="my-3" />
              <div className="flex items-baseline justify-between">
                <span style={{ fontSize: 13, color: "#9ca3af" }}>Total</span>
                <span style={{ fontSize: 26, fontWeight: 800, color: TEAL, fontFamily: "ui-monospace, monospace" }}>{money(finalTotal)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-6 pb-8 print:hidden">
        <section style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 8 }} className="p-5">
          <button onClick={() => setShowFilmPriceList((s) => !s)} className="w-full flex items-center justify-between">
            <SectionTitle>Film & Protection Price List</SectionTitle>
            <span className="text-xs font-semibold" style={{ color: TEAL_DEEP }}>{showFilmPriceList ? "Hide" : "Show"}</span>
          </button>
          {showFilmPriceList && (
            <>
              <div className="text-xs mt-1" style={{ color: STEEL }}>Edit rates, labels, or the product list any time — add or delete options as your lineup changes.</div>

              {["Film", "Protection"].map((groupName) => (
                <div key={groupName} className="mt-4">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold uppercase" style={{ color: TEAL_DEEP, letterSpacing: 1 }}>{groupName}</div>
                    <button onClick={() => addFilmPreset(groupName)} className="flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded" style={{ background: PAPER, color: TEAL_DEEP, border: `1px solid ${TEAL}` }}>
                      <Plus size={12} /> Add
                    </button>
                  </div>
                  <div className="space-y-2 mt-2">
                    {filmPresets.filter((f) => f.group === groupName).map((f) => (
                      <div key={f.id} className="grid grid-cols-12 gap-2 items-end p-2" style={{ border: "1px solid #eee", borderRadius: 6 }}>
                        <div className="col-span-3">
                          <MiniLabel>Rate ($/sq ft)</MiniLabel>
                          <input type="number" step="0.25" value={f.rate} onChange={(e) => updateFilmPreset(f.id, "rate", parseFloat(e.target.value) || 0)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
                        </div>
                        <div className="col-span-3">
                          <MiniLabel>Label</MiniLabel>
                          <input value={f.label} onChange={(e) => updateFilmPreset(f.id, "label", e.target.value)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
                        </div>
                        <div className="col-span-5">
                          <MiniLabel>Products</MiniLabel>
                          <input value={f.products} onChange={(e) => updateFilmPreset(f.id, "products", e.target.value)} className="w-full text-sm px-2 py-1.5 rounded border" style={{ borderColor: "#ddd" }} />
                        </div>
                        <div className="col-span-1 flex justify-end">
                          <button onClick={() => removeFilmPreset(f.id)} className="text-red-500 p-1.5"><Trash2 size={15} /></button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </>
          )}
        </section>
      </div>

      {showSaved && (
        <div
          className="fixed inset-0 z-50 flex justify-end print:hidden"
          style={{ background: "rgba(0,0,0,0.4)" }}
          onClick={() => setShowSaved(false)}
        >
          <div
            style={{ background: "#fff", width: 360, maxWidth: "90vw", boxSizing: "border-box" }}
            className="h-full p-5 overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <SectionTitle>Saved Quotes</SectionTitle>
              <button onClick={() => setShowSaved(false)}><X size={18} /></button>
            </div>
            {saved.length === 0 && <div className="text-sm" style={{ color: STEEL }}>No saved quotes yet.</div>}
            {saved.length > 0 && (
              <div className="text-xs mb-3" style={{ color: STEEL }}>
                Tap a quote to reopen it. Saved quotes stick around until you delete them.
              </div>
            )}
            <div className="space-y-2">
              {saved.map((q) => (
                <div
                  key={q.id}
                  onClick={() => loadQuote(q)}
                  style={{ border: "1px solid #eee", borderRadius: 6, cursor: "pointer" }}
                  className="p-3 hover:bg-gray-50"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate">
                          {q.customer?.name || "Unnamed customer"}
                          {q.customer?.projectName ? `, ${q.customer.projectName}` : ""}
                        </div>
                        <div className="text-xs" style={{ color: STEEL }}>
                          {q.customer?.city ? `${q.customer.city} · ` : ""}{new Date(q.savedAt).toLocaleDateString()} &middot; {money(q.grandTotal)}
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm(`Delete the saved quote for ${q.customer?.name || "this customer"}? Its photo album will be deleted too. This can't be undone.`)) {
                          deleteQuote(q.id);
                        }
                      }}
                      className="text-red-500 p-2 flex-shrink-0"
                      style={{ marginLeft: 8 }}
                      title="Delete quote"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {showBusinessInfo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center print:hidden"
          style={{ background: "rgba(0,0,0,0.4)" }}
          onClick={() => setShowBusinessInfo(false)}
        >
          <div
            style={{ background: "#fff", width: 340, maxWidth: "90vw", boxSizing: "border-box", borderRadius: 8 }}
            className="p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-1">
              <SectionTitle>Your Contact Info</SectionTitle>
              <button onClick={() => setShowBusinessInfo(false)}><X size={18} /></button>
            </div>
            <div className="text-xs mb-3" style={{ color: STEEL }}>Shown at the top of every quote, in print, PDF, and email.</div>
            <div className="space-y-3">
              <div>
                <MiniLabel>Phone</MiniLabel>
                <input value={businessInfo.phone} onChange={(e) => setBusinessInfo({ ...businessInfo, phone: e.target.value })} className="w-full text-sm px-2.5 py-2 rounded border" style={{ borderColor: "#ddd" }} />
              </div>
              <div>
                <MiniLabel>Email</MiniLabel>
                <input value={businessInfo.email} onChange={(e) => setBusinessInfo({ ...businessInfo, email: e.target.value })} className="w-full text-sm px-2.5 py-2 rounded border" style={{ borderColor: "#ddd" }} />
              </div>
              <div>
                <MiniLabel>Website</MiniLabel>
                <input value={businessInfo.website} onChange={(e) => setBusinessInfo({ ...businessInfo, website: e.target.value })} className="w-full text-sm px-2.5 py-2 rounded border" style={{ borderColor: "#ddd" }} />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
