interface QuietInput {
  quietEnabled: boolean;
  quietStartMin: number;
  quietEndMin: number;
  timeZone: string;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function partsInZone(date: Date, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  const values = new Map<string, string>();
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") values.set(part.type, part.value);
  }

  const hourText = values.get("hour") ?? "00";
  return {
    year: Number(values.get("year")),
    month: Number(values.get("month")),
    day: Number(values.get("day")),
    hour: hourText === "24" ? 0 : Number(hourText),
    minute: Number(values.get("minute")),
    second: Number(values.get("second")),
  };
}

function wallClockMs(parts: ZonedParts): number {
  return Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
}

function instantForWallClock(parts: ZonedParts, timeZone: string): number {
  const desired = wallClockMs(parts);
  let guess = desired;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const actual = wallClockMs(partsInZone(new Date(guess), timeZone));
    const difference = desired - actual;
    if (difference === 0) break;
    guess += difference;
  }

  return guess;
}

function addDays(parts: ZonedParts, days: number): ZonedParts {
  const shifted = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day + days),
  );
  return {
    ...parts,
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function isWithinQuietWindow(localMinute: number, start: number, end: number): boolean {
  if (start === end) return false;
  if (start < end) return localMinute >= start && localMinute < end;
  return localMinute >= start || localMinute < end;
}

export function isQuietNow(settings: QuietInput, now: Date): boolean {
  if (!settings.quietEnabled) return false;
  const local = partsInZone(now, settings.timeZone);
  return isWithinQuietWindow(
    local.hour * 60 + local.minute,
    settings.quietStartMin,
    settings.quietEndMin,
  );
}

export function quietEndsAt(settings: QuietInput, now: Date): Date | undefined {
  if (!isQuietNow(settings, now)) return undefined;

  const local = partsInZone(now, settings.timeZone);
  const crossesMidnight = settings.quietStartMin > settings.quietEndMin;
  const localMinute = local.hour * 60 + local.minute;
  let target = local;
  if (crossesMidnight && localMinute >= settings.quietStartMin) {
    target = addDays(local, 1);
  }

  const endWallClock: ZonedParts = {
    ...target,
    hour: Math.floor(settings.quietEndMin / 60),
    minute: settings.quietEndMin % 60,
    second: 0,
  };

  let endMs = instantForWallClock(endWallClock, settings.timeZone);
  let extraDays = 0;
  while (endMs <= now.getTime() && extraDays < 3) {
    extraDays += 1;
    endMs = instantForWallClock(addDays(endWallClock, extraDays), settings.timeZone);
  }

  return new Date(endMs);
}

export function quietDelayMs(settings: QuietInput, now: Date): number {
  const end = quietEndsAt(settings, now);
  return end === undefined ? 0 : end.getTime() - now.getTime();
}
