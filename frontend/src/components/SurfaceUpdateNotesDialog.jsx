import { Button } from "./ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import StatusBadge from "./ui/StatusBadge";
import { JOE_ROOM_UPDATES } from "../data/joeRoomUpdates";

const formatReleaseDate = (releasedOn) => new Intl.DateTimeFormat("en-NZ", {
  day: "numeric",
  month: "long",
  year: "numeric",
}).format(new Date(`${releasedOn}T12:00:00`));

const SurfaceUpdateNotesDialog = ({ open, onClose }) => (
  <Dialog open={open} onOpenChange={(nextOpen) => {
    if (!nextOpen) onClose?.();
  }}>
    <DialogContent className="max-w-2xl p-5 sm:p-7">
      <DialogHeader className="pr-10">
        <StatusBadge variant="primary" className="w-fit">JoeRoom updates</StatusBadge>
        <DialogTitle className="mt-2">What&apos;s changed</DialogTitle>
        <DialogDescription>
          Review the current archived release notes for this JoeRoom installation.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        {JOE_ROOM_UPDATES.map((release) => {
          const majorNotes = release.major || [];
          const minorNotes = release.minor || [];

          return (
            <article key={`${release.version}-${release.releasedOn}`} className="rounded-panel border border-border bg-canvas p-4 sm:p-5">
              <StatusBadge variant="primary">
                {formatReleaseDate(release.releasedOn)} <span className="text-primary/70">· {release.version}</span>
              </StatusBadge>
              {majorNotes.map((note, index) => (
                <div key={note.title} className={index === 0 ? "mt-4" : "mt-5 border-t border-border pt-5"}>
                  <h3 className="text-app-h3 font-semibold text-ink">{note.title}</h3>
                  <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-muted-foreground">
                    {note.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}
                  </ul>
                </div>
              ))}
              {minorNotes.length > 0 ? (
                <section className={majorNotes.length > 0 ? "mt-5 border-t border-border pt-5" : "mt-4"}>
                  <h3 className="text-sm font-semibold uppercase tracking-[0.12em] text-muted-foreground">Other changes</h3>
                  <ul data-testid="joe-room-update-minor-notes" className="mt-3 space-y-2 text-sm leading-6 text-muted-foreground">
                    {minorNotes.map((note) => <li key={note}>{note}</li>)}
                  </ul>
                </section>
              ) : null}
            </article>
          );
        })}
      </div>

      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" className="w-full sm:w-auto">Close</Button>
        </DialogClose>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);

export default SurfaceUpdateNotesDialog;
