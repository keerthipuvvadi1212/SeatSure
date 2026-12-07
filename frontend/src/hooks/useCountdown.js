import { useEffect, useRef, useState } from "react";
import { formatCountdown, getSecondsRemaining } from "../utils/formatters";

export function useCountdown(expiresAtIso, onExpire) {
  const [secondsLeft, setSecondsLeft] = useState(() => getSecondsRemaining(expiresAtIso));
  const expiredNotifiedRef = useRef(false);

  useEffect(() => {
    expiredNotifiedRef.current = false;
    setSecondsLeft(getSecondsRemaining(expiresAtIso));
  }, [expiresAtIso]);

  useEffect(() => {
    if (!expiresAtIso) return undefined;

    const tick = () => {
      const remaining = getSecondsRemaining(expiresAtIso);
      setSecondsLeft(remaining);
      if (remaining === 0 && !expiredNotifiedRef.current) {
        expiredNotifiedRef.current = true;
        if (onExpire) onExpire();
      }
    };

    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [expiresAtIso, onExpire]);

  return {
    secondsLeft,
    formatted: formatCountdown(secondsLeft),
    isExpired: secondsLeft <= 0,
  };
}
