import { useEffect, useState } from "react";
import { Download, RefreshCcw } from "lucide-react";
import { Button } from "./ui/button";
import StatusBadge from "./ui/StatusBadge";

const UPDATE_ERROR_MESSAGE = "JoeRoom could not check for updates. You can keep using the app and try again later.";

const unavailableStatus = {
  state: "unavailable",
  message: "Remote updates are available in the installed JoeRoom app.",
};

const statusPresentation = {
  unavailable: { label: "Installed app only", variant: "neutral" },
  checking: { label: "Checking", variant: "primary" },
  available: { label: "Update available", variant: "primary" },
  downloading: { label: "Downloading", variant: "primary" },
  downloaded: { label: "Ready to install", variant: "success" },
  error: { label: "Check failed", variant: "overdue" },
};

const RemoteUpdateCard = () => {
  const [status, setStatus] = useState(unavailableStatus);
  const [installing, setInstalling] = useState(false);
  const updates = typeof window !== "undefined" ? window.joeRoomUpdates : undefined;
  const currentStatus = status || unavailableStatus;
  const presentation = statusPresentation[currentStatus.state] || { label: "Update status", variant: "neutral" };

  useEffect(() => {
    if (!updates) return undefined;

    let active = true;
    const unsubscribe = updates.onStatus((nextStatus) => {
      if (active) setStatus(nextStatus || unavailableStatus);
    });
    updates.getStatus()
      .then((nextStatus) => {
        if (active) setStatus(nextStatus || unavailableStatus);
      })
      .catch(() => {
        if (active) setStatus({ state: "error", message: UPDATE_ERROR_MESSAGE });
      });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [updates]);

  const isBusy = currentStatus.state === "checking" || currentStatus.state === "available" || currentStatus.state === "downloading";

  const checkForUpdates = async () => {
    if (!updates || isBusy || installing) return;
    setStatus({ state: "checking", message: "Checking for a JoeRoom update…" });
    try {
      await updates.check();
    } catch (error) {
      setStatus({ state: "error", message: UPDATE_ERROR_MESSAGE });
    }
  };

  const restartToInstall = async () => {
    if (!updates || currentStatus.state !== "downloaded" || installing) return;
    setInstalling(true);
    try {
      const result = await updates.restartToInstall();
      if (result === false || typeof result === "undefined") setInstalling(false);
    } catch (error) {
      setInstalling(false);
      setStatus({ state: "error", message: "JoeRoom could not restart to install the update. Try again later." });
    }
  };

  return (
    <section className="mt-5 rounded-panel border border-primary/20 bg-primary/5 p-4" aria-busy={isBusy || installing || undefined}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-primary/10 text-primary">
            {currentStatus.state === "downloading" ? <Download className="h-5 w-5" aria-hidden="true" /> : <RefreshCcw className="h-5 w-5" aria-hidden="true" />}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-app-h3 font-semibold text-ink">Software updates</h3>
              <StatusBadge variant={presentation.variant}>{presentation.label}</StatusBadge>
            </div>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">{currentStatus.message}</p>
          </div>
        </div>
        {typeof currentStatus.percent === "number" ? (
          <span className="shrink-0 text-sm font-semibold tabular-nums text-primary">{currentStatus.percent}% downloaded</span>
        ) : null}
      </div>

      {typeof currentStatus.percent === "number" ? (
        <div className="mt-4 h-2 overflow-hidden rounded-status bg-primary/15" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={currentStatus.percent} aria-label="Update download progress">
          <div className="h-full rounded-status bg-primary motion-standard" style={{ width: `${Math.min(100, Math.max(0, currentStatus.percent))}%` }} />
        </div>
      ) : null}

      {updates ? (
        <div className="mt-4 flex flex-wrap gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={checkForUpdates}
            disabled={isBusy || installing}
            loading={currentStatus.state === "checking"}
            loadingLabel="Checking for updates…"
          >
            {isBusy ? "Checking for updates…" : "Check for updates"}
          </Button>
          {currentStatus.state === "downloaded" ? (
            <Button type="button" onClick={restartToInstall} disabled={installing} loading={installing} loadingLabel="Restarting to install…">
              Restart to install
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
};

export default RemoteUpdateCard;
