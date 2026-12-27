import { useEffect, useState } from "react";
import { messageDate } from "./message-time.ts";
import { timeLineDetail, timeLineOpens, timeLineText } from "./time-lines.ts";
import "./time-line.css";

/** Today. Checking the clock every minute also covers sleep and a changed system date, which a timer until midnight would miss. */
export function useToday(): Date {
  const [today, setToday] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      setToday((current) => (current.toDateString() === now.toDateString() ? current : now));
    }, 60_000);
    return () => clearInterval(timer);
  }, []);
  // A message right after midnight can be drawn before the next check.
  const now = new Date();
  return now.toDateString() === today.toDateString() ? today : now;
}

/** The centred time above the messages sent around it. Pressing it shows the date and weekday, and pressing again the short time. */
export function TimeLine({ value, today }: { value: string; today: Date }) {
  const [open, setOpen] = useState(false);
  const opens = timeLineOpens(value, today);
  const time = <time dateTime={messageDate(value).toISOString()}>{open && opens ? timeLineDetail(value) : timeLineText(value, today)}</time>;
  return (
    <div className="time-line">
      {opens ? (
        <button type="button" onClick={() => setOpen(!open)}>
          {time}
        </button>
      ) : (
        time
      )}
    </div>
  );
}
