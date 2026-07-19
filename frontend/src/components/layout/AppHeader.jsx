import { Clock3 } from "lucide-react";
import { useEffect, useState } from "react";

export default function AppHeader({ title, actions = null }) {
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
    <header className="mb-8">
      <div className="flex items-center justify-between border-b border-slate-200 pb-5">
        <div className="flex items-center gap-5">
          <h1
            className="text-xl font-bold uppercase tracking-[0.35em] text-blue-600"
            style={{ fontFamily: "Outfit" }}
          >
            JOEROOM
          </h1>

          <div className="h-6 w-px bg-slate-300" />

          <span
            className="text-lg font-semibold uppercase tracking-wide text-slate-600"
            style={{ fontFamily: "Outfit" }}
          >
            {title}
          </span>
        </div>

        <div className="flex items-center gap-4">
          {actions}

          <div className="flex items-center gap-2 text-slate-500">
            <Clock3 size={18} />

            <span>{date}</span>

            <div className="h-5 w-px bg-slate-300" />

            <span className="font-semibold text-blue-600">{time}</span>
          </div>
        </div>
      </div>
    </header>
  );
}
