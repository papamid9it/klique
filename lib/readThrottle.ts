/**
 * Marking a busy room read (Dec 2026): straight away the first time, then at most every 10 seconds while you stay, and
 * once more when you leave if something came in since. Each mark reads up to the room's newest message, so a later one
 * covers all before it; a room read and left ends at zero. (Every message marking it, for everyone in the room, was
 * the second biggest cost of a big chat.)
 */
export const READ_EVERY_MS = 10_000;

export function readThrottle(send: () => void) {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let owed = false;
  const fire = () => {
    timer = null;
    owed = false;
    last = Date.now();
    send();
  };
  return {
    /** something new is on screen: mark it now, or at the end of these 10 seconds */
    mark() {
      const wait = last + READ_EVERY_MS - Date.now();
      if (wait <= 0 && !timer) return fire();
      owed = true;
      if (!timer) timer = setTimeout(fire, Math.max(0, wait));
    },
    /** leaving: what's still owed goes now */
    flush() {
      if (timer) clearTimeout(timer);
      timer = null;
      if (owed) fire();
    },
  };
}
