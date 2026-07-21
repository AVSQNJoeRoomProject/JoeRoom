import { Clock3 } from "lucide-react";
import { useEffect, useState } from "react";

export default function AppHeader({ title, actions = null, showClock = true }) {
  const [time, setTime] = useState("");
  const [date, setDate] = useState("");

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();

      setTime(
        now.toLocaleTimeString("en-NZ", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      );

      setDate(
        now.toLocaleDateString("en-NZ", {
          day: "numeric",
          month: "short",
          year: "numeric",
        }),
      );
    };

    updateClock();

    const interval = setInterval(updateClock, 1000);

    return () => clearInterval(interval);
  }, []);

  return (
    <header className="mb-5 sm:mb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4 sm:pb-5">
        <div className="flex min-w-0 items-center gap-3 sm:gap-5">
          <h1
            className="shrink-0 text-base font-bold uppercase tracking-[0.26em] text-blue-600 sm:text-xl sm:tracking-[0.35em]"
            style={{ fontFamily: "Outfit" }}
          >
            JOEROOM
          </h1>

          <div className="hidden h-6 w-px bg-slate-300 sm:block" />

          <span
            className="truncate text-base font-semibold uppercase tracking-wide text-slate-600 sm:text-lg"
            style={{ fontFamily: "Outfit" }}
          >
            {title}
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-4">
          {actions}

          {showClock && <div className="hidden items-center gap-2 text-slate-500 xl:flex">
            <Clock3 size={18} />

            <span>{date}</span>

            <div className="h-5 w-px bg-slate-300" />

            <span className="font-semibold text-blue-600">{time}</span>
          </div>}

          {showClock && <div className="flex items-center gap-2 text-sm font-semibold text-blue-600 xl:hidden">
            <Clock3 size={17} className="text-slate-500" />
            <span>{time}</span>
          </div>}
        </div>
      </div>
    </header>
  );
}
