import React, { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Trash2, X, ChevronLeft, ChevronRight } from "lucide-react";
import { addPhoto, countPhotos, deletePhoto, listPhotos, prepareImage } from "./photos.js";

const TEAL = "#00C9C8";
const TEAL_DEEP = "#00918f";
const INK = "#0B0F0F";
const GRAPHITE = "#1a1a1a";
const STEEL = "#6b7280";

// One album per project. Photos stay on this device (in the browser's own
// storage), tied to the quote they were added to.
export default function PhotoAlbum({ albumId, open, onToggle }) {
  const [count, setCount] = useState(0);
  const [photos, setPhotos] = useState([]);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [viewIdx, setViewIdx] = useState(null);
  const [viewUrl, setViewUrl] = useState("");
  const urlsRef = useRef([]);

  const revokeAll = () => {
    urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    urlsRef.current = [];
  };

  const refresh = useCallback(async () => {
    try {
      if (open) {
        const rows = await listPhotos(albumId);
        revokeAll();
        const items = rows.map((r) => {
          const u = URL.createObjectURL(r.thumb);
          urlsRef.current.push(u);
          return { id: r.id, thumbUrl: u, full: r.full };
        });
        setPhotos(items);
        setCount(items.length);
      } else {
        revokeAll();
        setPhotos([]);
        setCount(await countPhotos(albumId));
      }
    } catch (e) {
      setMsg("Photos aren't available in this browser.");
    }
  }, [albumId, open]);

  useEffect(() => {
    refresh();
    return () => revokeAll();
  }, [refresh]);

  // Full-size image is only built for the one photo being viewed.
  useEffect(() => {
    if (viewIdx === null || !photos[viewIdx]) {
      setViewUrl("");
      return undefined;
    }
    const u = URL.createObjectURL(photos[viewIdx].full);
    setViewUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [viewIdx, photos]);

  const handleFiles = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;
    setMsg("");
    try {
      // Asks the browser to keep this data rather than clear it when space is low.
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
    } catch (err) {}
    let failed = 0;
    for (let i = 0; i < files.length; i++) {
      setBusy(`Adding ${i + 1} of ${files.length}…`);
      try {
        const { full, thumb } = await prepareImage(files[i]);
        await addPhoto(albumId, full, thumb);
      } catch (err) {
        failed++;
      }
    }
    setBusy("");
    await refresh();
    if (failed > 0) {
      setMsg(`${failed} photo${failed > 1 ? "s" : ""} couldn't be added (unsupported format, or the device is out of space).`);
    }
  };

  const removeCurrent = async () => {
    const p = photos[viewIdx];
    if (!p) return;
    if (!window.confirm("Delete this photo? This can't be undone.")) return;
    const remaining = photos.length - 1;
    setViewIdx(remaining <= 0 ? null : Math.min(viewIdx, remaining - 1));
    try {
      await deletePhoto(p.id);
    } catch (err) {}
    await refresh();
  };

  return (
    <section style={{ background: "#fff", border: "1px solid #e5e7eb", borderRadius: 8 }} className="p-5 print:hidden">
      <button onClick={onToggle} className="w-full flex items-center justify-between gap-2 text-left">
        <div style={{ fontSize: 12, letterSpacing: 1.2, textTransform: "uppercase", fontWeight: 800, color: GRAPHITE }}>Project Photos</div>
        <span className="flex items-center gap-2 shrink-0">
          <span className="text-xs" style={{ color: STEEL }}>{count} photo{count !== 1 ? "s" : ""}</span>
          <span className="text-xs font-semibold" style={{ color: TEAL_DEEP }}>{open ? "Hide" : "Show"}</span>
        </span>
      </button>

      {open && (
        <>
          <div className="text-xs mt-1" style={{ color: STEEL }}>
            Finished-job photos for this project. Saved on this device with the quote — they never go on the PDF or email.
          </div>
          <label
            className="flex items-center justify-center gap-2 cursor-pointer text-sm font-semibold mt-3 py-2.5 rounded"
            style={{ background: busy ? "#f3f4f6" : TEAL, color: INK, opacity: busy ? 0.7 : 1 }}
          >
            <Camera size={16} /> {busy || "Add photos"}
            <input type="file" accept="image/*" multiple className="hidden" disabled={!!busy} onChange={handleFiles} />
          </label>
          {msg && <div className="text-xs mt-2" style={{ color: "#b91c1c" }}>{msg}</div>}

          {photos.length > 0 && (
            <div className="grid grid-cols-3 gap-1.5 mt-3">
              {photos.map((p, i) => (
                <button key={p.id} onClick={() => setViewIdx(i)} style={{ aspectRatio: "1 / 1", padding: 0, borderRadius: 6, overflow: "hidden", background: "#f3f4f6" }}>
                  <img src={p.thumbUrl} alt={`Project photo ${i + 1}`} loading="lazy" decoding="async" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                </button>
              ))}
            </div>
          )}
          {photos.length === 0 && !busy && (
            <div className="text-xs mt-3" style={{ color: STEEL }}>No photos yet — tap Add photos to take or choose some.</div>
          )}
        </>
      )}

      {viewIdx !== null && photos[viewIdx] && (
        <div className="fixed inset-0 z-50 flex flex-col print:hidden" style={{ background: "rgba(0,0,0,0.94)" }}>
          <div className="flex items-center justify-between px-4 py-3" style={{ color: "#fff" }}>
            <span className="text-sm">{viewIdx + 1} / {photos.length}</span>
            <button onClick={() => setViewIdx(null)} className="p-2" title="Close"><X size={22} /></button>
          </div>
          <div className="flex-1 flex items-center justify-center min-h-0 px-2">
            {viewUrl && <img src={viewUrl} alt="" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />}
          </div>
          <div className="flex items-center justify-between px-4 py-4" style={{ color: "#fff" }}>
            <button onClick={removeCurrent} className="flex items-center gap-1.5 text-sm font-semibold px-3 py-2 rounded" style={{ background: "#7f1d1d" }}>
              <Trash2 size={15} /> Delete
            </button>
            <div className="flex items-center gap-2">
              <button onClick={() => setViewIdx((i) => Math.max(0, i - 1))} disabled={viewIdx === 0} className="p-2 rounded" style={{ background: "#242424", opacity: viewIdx === 0 ? 0.35 : 1 }}><ChevronLeft size={20} /></button>
              <button onClick={() => setViewIdx((i) => Math.min(photos.length - 1, i + 1))} disabled={viewIdx === photos.length - 1} className="p-2 rounded" style={{ background: "#242424", opacity: viewIdx === photos.length - 1 ? 0.35 : 1 }}><ChevronRight size={20} /></button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
