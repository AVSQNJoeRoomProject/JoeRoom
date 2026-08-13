import { Clock3 } from "lucide-react";
import { useEffect, useState } from "react";

const joinClasses = (...classes) => classes.filter(Boolean).join(" ");

export default function AppHeader({
  title,
  actions = null,
  showClock = true,
  brandLabel = "JOEROOM",
  showBrand = true,
  locale = "en-NZ",
  className = "",
}) {
  const [time, setTime] = useState("");
  const [date, setDate] = useState("");

  useEffect(() => {
    if (!showClock) {
      setTime("");
      setDate("");
      return undefined;
    }

    const updateClock = () => {
      const now = new Date();

      setTime(
        now.toLocaleTimeString(locale, {
          hour: "2-digit",
          minute: "2-digit",
        }),
      );

      setDate(
        now.toLocaleDateString(locale, {
          day: "numeric",
          month: "short",
          year: "numeric",
        }),
      );
    };

    updateClock();

    const interval = setInterval(updateClock, 1000);

    return () => clearInterval(interval);
  }, [locale, showClock]);

  return (
    <header className={joinClasses("app-header", className)}>
      <div className="app-header__row">
        <div className="app-header__identity">
          {showBrand && brandLabel ? (
            <span className="app-header__brand">{brandLabel}</span>
          ) : null}

          {showBrand && brandLabel && title ? (
            <div className="app-header__divider" aria-hidden="true" />
          ) : null}

          {title ? <h1 className="app-header__title">{title}</h1> : null}
        </div>

        <div className="app-header__tools">
          {actions ? <div className="app-header__actions">{actions}</div> : null}

          {showClock ? (
            <div className="app-header__clock">
              <Clock3 size={18} aria-hidden="true" />
              <span>{date}</span>
              <div className="app-header__clock-divider" aria-hidden="true" />
              <span className="app-header__time">{time}</span>
            </div>
          ) : null}

          {showClock ? (
            <div className="app-header__clock-compact">
              <Clock3 size={17} aria-hidden="true" />
              <span>{time}</span>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
