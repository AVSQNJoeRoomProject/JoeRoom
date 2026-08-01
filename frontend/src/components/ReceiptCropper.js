import React, { useRef, useState } from 'react';
import { Check, Crop, Plus, RotateCcw, X } from 'lucide-react';

const cropImage = (sourceData, crop, name) => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * crop.width));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * crop.height));
    const context = canvas.getContext('2d');
    context.drawImage(image, image.naturalWidth * crop.left, image.naturalHeight * crop.top, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
    resolve({ file_name: name, file_data: canvas.toDataURL('image/jpeg', 0.92) });
  };
  image.onerror = reject;
  image.src = sourceData;
});

export default function ReceiptCropper({ receipt, onSave, onClose }) {
  const imageRef = useRef(null);
  const [start, setStart] = useState(null);
  const [draft, setDraft] = useState(null);
  const [regions, setRegions] = useState([]);

  const pointerPosition = (event) => {
    const bounds = imageRef.current.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)), y: Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height)) };
  };
  const begin = (event) => { event.currentTarget.setPointerCapture?.(event.pointerId); const point = pointerPosition(event); setStart(point); setDraft({ left: point.x, top: point.y, width: 0, height: 0 }); };
  const move = (event) => { if (!start) return; const point = pointerPosition(event); setDraft({ left: Math.min(start.x, point.x), top: Math.min(start.y, point.y), width: Math.abs(point.x - start.x), height: Math.abs(point.y - start.y) }); };
  const finish = () => { if (draft?.width > 0.08 && draft?.height > 0.08) setRegions(previous => [...previous, draft]); setStart(null); setDraft(null); };
  const save = async () => {
    const parts = await Promise.all(regions.map((region, index) => cropImage(receipt.file_data, region, `${receipt.file_name.replace(/\.[^.]+$/, '')} — receipt ${index + 1}.jpg`)));
    onSave(parts);
  };
  return <div className="fixed inset-0 z-[70] flex items-end bg-black/60 sm:items-center sm:justify-center sm:p-5">
    <div className="max-h-dvh w-full overflow-y-auto rounded-t-3xl bg-white p-5 sm:max-w-4xl sm:rounded-3xl sm:p-6" style={{ WebkitOverflowScrolling: 'touch' }}>
      <div className="flex items-start justify-between gap-4"><div><p className="text-sm font-bold uppercase tracking-wide text-emerald-700">Prepare receipt photo</p><h2 className="text-2xl font-bold text-slate-900" style={{ fontFamily: 'Outfit' }}>Mark each receipt in this photo</h2><p className="mt-1 text-sm text-slate-600">Drag a box around one receipt, then repeat for every receipt visible. JoeRoom will read each box separately.</p></div><button data-escape-close onClick={onClose} className="rounded-xl p-3 text-slate-500"><X /></button></div>
      <div className="mt-5 overflow-auto rounded-2xl bg-slate-950 p-3"><div className="relative mx-auto w-fit touch-none" onPointerDown={begin} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish}><img ref={imageRef} src={receipt.file_data} alt="Receipt to crop" draggable="false" className="block max-h-[58dvh] max-w-full select-none" />{regions.map((region, index) => <div key={index} className="pointer-events-none absolute border-4 border-emerald-400 bg-emerald-400/10" style={{ left: `${region.left * 100}%`, top: `${region.top * 100}%`, width: `${region.width * 100}%`, height: `${region.height * 100}%` }}><span className="absolute -top-7 left-0 rounded bg-emerald-500 px-2 py-1 text-xs font-bold text-white">Receipt {index + 1}</span></div>)}{draft && <div className="pointer-events-none absolute border-4 border-blue-400 bg-blue-400/10" style={{ left: `${draft.left * 100}%`, top: `${draft.top * 100}%`, width: `${draft.width * 100}%`, height: `${draft.height * 100}%` }} />}</div></div>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-slate-600"><strong>{regions.length}</strong> receipt area{regions.length === 1 ? '' : 's'} marked.</p><div className="grid grid-cols-2 gap-2 sm:flex"><button onClick={() => setRegions([])} className="min-h-12 rounded-xl border border-slate-300 px-4 font-bold text-slate-700"><RotateCcw className="mr-1 inline h-4 w-4" />Start again</button><button disabled={!regions.length} onClick={save} className="min-h-12 rounded-xl bg-emerald-600 px-5 font-bold text-white disabled:opacity-50"><Check className="mr-1 inline h-4 w-4" />Use {regions.length || ''} crop{regions.length === 1 ? '' : 's'}</button></div></div>
    </div>
  </div>;
}
