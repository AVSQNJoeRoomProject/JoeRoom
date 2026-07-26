import { useEffect, useState } from "react";

const unavailableStatus = {
  state: "unavailable",
  message: "Remote updates are available in the installed JoeRoom app.",
};

const RemoteUpdateCard = () => {
  const [status, setStatus] = useState(unavailableStatus);
  const updates = window.joeRoomUpdates;

  useEffect(() => {
    if (!updates) return undefined;

    let active = true;
    const unsubscribe = updates.onStatus((nextStatus) => {
      if (active) setStatus(nextStatus);
    });
    updates.getStatus()
      .then((nextStatus) => {
        if (active) setStatus(nextStatus);
      })
      .catch(() => {
        if (active) setStatus({ state: "error", message: "JoeRoom could not check for updates. You can keep using the app and try again later." });
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [updates]);

  const isBusy = status.state === "checking" || status.state === "available" || status.state === "downloading";
  const checkForUpdates = () => {
    setStatus({ state: "checking", message: "Checking for a JoeRoom update…" });
    updates.check();
  };

  return (
    <section className="mt-6 rounded-xl border border-blue-200 bg-blue-50 p-4 text-blue-900">
      <h2 className="text-lg font-bold">Software updates</h2>
      <p className="mt-1 text-sm leading-6">{status.message}</p>
      {typeof status.percent === "number" && <p className="mt-1 text-sm font-semibold">{status.percent}% downloaded</p>}
      {updates && (
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={checkForUpdates}
            disabled={isBusy}
            className="h-11 rounded-xl border border-blue-700 bg-white px-4 font-bold text-blue-800 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isBusy ? "Checking for updates…" : "Check for updates"}
          </button>
          {status.state === "downloaded" && (
            <button
              type="button"
              onClick={() => updates.restartToInstall()}
              className="h-11 rounded-xl bg-blue-700 px-4 font-bold text-white hover:bg-blue-800"
            >
              Restart to install
            </button>
          )}
        </div>
      )}
    </section>
  );
};

export default RemoteUpdateCard;
