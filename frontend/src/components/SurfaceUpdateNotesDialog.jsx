import { X } from "lucide-react";
import { SURFACE_UPDATE_NOTES } from "../data/surfaceUpdateNotes";

const formatReleaseDate = (releasedOn) => new Intl.DateTimeFormat("en-NZ", {
  day: "numeric",
  month: "long",
  year: "numeric",
}).format(new Date(`${releasedOn}T12:00:00`));

const SurfaceUpdateNotesDialog = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 sm:p-6">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="surface-update-notes-title"
        className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-bold uppercase tracking-wide text-blue-700">JoeRoom</p>
            <h2 id="surface-update-notes-title" className="mt-1 text-3xl font-bold text-slate-900" style={{ fontFamily: "Outfit" }}>
              What&apos;s new
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close update notes"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 active:scale-95"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="space-y-5">
          {SURFACE_UPDATE_NOTES.map((note) => (
            <article key={`${note.releasedOn}-${note.title}`} className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
              <p className="text-sm font-bold text-blue-700">{formatReleaseDate(note.releasedOn)}</p>
              <h3 className="mt-2 text-xl font-bold text-slate-900">{note.title}</h3>
              <ul className="mt-3 list-disc space-y-2 pl-5 text-base leading-6 text-slate-700">
                {note.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}
              </ul>
            </article>
          ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-8 h-14 w-full rounded-2xl bg-slate-800 text-lg font-bold text-white transition hover:bg-slate-900 active:scale-95"
        >
          Close
        </button>
      </section>
    </div>
  );
};

export default SurfaceUpdateNotesDialog;
