import React, { useRef, useState } from 'react';
import { Check, Crop, RotateCcw } from 'lucide-react';
import { Button } from './ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { StatusBadge } from './ui/StatusBadge';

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
  const [saving, setSaving] = useState(false);
  const [cropError, setCropError] = useState('');

  const pointerPosition = (event) => {
    if (!imageRef.current) return { x: 0, y: 0 };
    const bounds = imageRef.current.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width)), y: Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height)) };
  };

  const begin = (event) => {
    if (saving) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const point = pointerPosition(event);
    setStart(point);
    setDraft({ left: point.x, top: point.y, width: 0, height: 0 });
    setCropError('');
  };

  const move = (event) => {
    if (!start || saving) return;
    const point = pointerPosition(event);
    setDraft({ left: Math.min(start.x, point.x), top: Math.min(start.y, point.y), width: Math.abs(point.x - start.x), height: Math.abs(point.y - start.y) });
  };

  const finish = () => {
    if (draft?.width > 0.08 && draft?.height > 0.08) {
      setRegions(previous => [...previous, draft]);
    } else if (draft) {
      setCropError('Make the crop box larger to mark a receipt.');
    }
    setStart(null);
    setDraft(null);
  };

  const save = async () => {
    if (!regions.length || saving) return;
    setSaving(true);
    setCropError('');
    try {
      const parts = await Promise.all(regions.map((region, index) => cropImage(receipt.file_data, region, `${receipt.file_name.replace(/\.[^.]+$/, '')} — receipt ${index + 1}.jpg`)));
      onSave(parts);
    } catch (error) {
      setCropError('The selected receipt areas could not be prepared. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const useFullPhoto = () => {
    if (saving) return;
    setRegions([{ left: 0, top: 0, width: 1, height: 1 }]);
    setStart(null);
    setDraft(null);
    setCropError('');
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="max-w-5xl overflow-hidden p-0 [&>button[aria-label='Close dialog']]:hidden" onEscapeKeyDown={(event) => { if (saving) event.preventDefault(); }} onPointerDownOutside={(event) => { if (saving) event.preventDefault(); }}>
        <div className="flex max-h-[calc(100dvh-2rem)] min-h-0 flex-col">
          <DialogHeader className="relative border-b border-border px-6 pb-4 pt-6 pr-24"><div className="flex items-start gap-3"><div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-control bg-success/10 text-success"><Crop className="h-6 w-6" /></div><div><DialogTitle>Mark each receipt in this photo</DialogTitle><DialogDescription>Drag a box around one receipt, repeat for each receipt, or choose Use full photo. JoeRoom will read each marked area separately.</DialogDescription></div></div><DialogClose asChild><Button type="button" variant="ghost" data-escape-close disabled={saving} aria-label="Close receipt cropper" className="absolute right-4 top-4">Close</Button></DialogClose></DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"><div className="rounded-panel border border-ink/20 bg-ink p-3 sm:p-4"><div className="relative mx-auto w-fit touch-none" role="application" aria-label="Receipt crop area" onPointerDown={begin} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish}><img ref={imageRef} src={receipt.file_data} alt="Receipt to crop" draggable="false" className="block max-h-[56dvh] max-w-full select-none object-contain" />{regions.map((region, index) => <div key={index} className="pointer-events-none absolute border-4 border-success bg-success/10" style={{ left: `${region.left * 100}%`, top: `${region.top * 100}%`, width: `${region.width * 100}%`, height: `${region.height * 100}%` }}><span className="absolute -top-8 left-0 rounded-control bg-success px-2 py-1 text-xs font-semibold text-white">Receipt {index + 1}</span></div>)}{draft && <div className="pointer-events-none absolute border-4 border-primary bg-primary/10" style={{ left: `${draft.left * 100}%`, top: `${draft.top * 100}%`, width: `${draft.width * 100}%`, height: `${draft.height * 100}%` }} />}</div></div><div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><StatusBadge variant={regions.length ? 'success' : 'neutral'}>{regions.length} receipt area{regions.length === 1 ? '' : 's'} marked</StatusBadge>{cropError && <p role="alert" className="mt-2 text-sm text-overdue">{cropError}</p>}</div><DialogFooter><Button type="button" variant="outline" onClick={() => setRegions([])} disabled={saving}><RotateCcw className="h-4 w-4" /> Start again</Button><Button type="button" variant="outline" onClick={useFullPhoto} disabled={saving}><Crop className="h-4 w-4" /> Use full photo</Button><Button type="button" onClick={save} disabled={!regions.length} loading={saving} loadingLabel="Preparing" className="bg-success text-white hover:bg-success/90"><Check className="h-4 w-4" /> Use {regions.length || ''} crop{regions.length === 1 ? '' : 's'}</Button></DialogFooter></div></div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
