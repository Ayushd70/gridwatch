const JOLPICA = "https://api.jolpi.ca/ergast/f1";

export type JolpicaDriver = {
  driverId: string;
  permanentNumber?: string;
  code?: string;
  givenName: string;
  familyName: string;
  nationality?: string;
};

export type JolpicaConstructor = {
  constructorId: string;
  name: string;
  nationality?: string;
};

export type DriverStanding = {
  position: string;
  points: string;
  wins: string;
  Driver: JolpicaDriver;
  Constructors: JolpicaConstructor[];
};

export type ConstructorStanding = {
  position: string;
  points: string;
  wins: string;
  Constructor: JolpicaConstructor;
};

export type CircuitInfo = {
  circuitId: string;
  circuitName: string;
  Location: { locality: string; country: string };
};

export type SessionTime = {
  date: string;
  time?: string;
};

export type Race = {
  season: string;
  round: string;
  raceName: string;
  date: string;
  time?: string;
  Circuit: CircuitInfo;
  FirstPractice?: SessionTime;
  SecondPractice?: SessionTime;
  ThirdPractice?: SessionTime;
  SprintQualifying?: SessionTime;
  Sprint?: SessionTime;
  Qualifying?: SessionTime;
};

export type RaceResult = {
  position: string;
  positionText?: string;
  points: string;
  Driver: JolpicaDriver;
  Constructor: JolpicaConstructor;
  grid?: string;
  laps?: string;
  status: string;
  Time?: { time: string; millis?: string };
  FastestLap?: { rank?: string; lap?: string; Time?: { time: string } };
};

export type QualifyingResult = {
  position: string;
  Driver: JolpicaDriver;
  Constructor: JolpicaConstructor;
  Q1?: string;
  Q2?: string;
  Q3?: string;
};

export type LastYearAtCircuit = {
  season: string;
  round: string;
  raceName: string;
  date: string;
  circuit: CircuitInfo;
  podium: RaceResult[];
  pole: QualifyingResult | null;
};

/** Throttling and upstream blips, as opposed to "this race doesn't exist". */
const TRANSIENT = new Set([403, 408, 425, 429, 500, 502, 503, 504]);

/**
 * Jolpica throttles bursts, and a single page can fan out half a dozen calls at
 * once, so a request that fails is usually just unlucky rather than wrong. Retry
 * those with a widening, jittered gap to pull the retries out of the burst that
 * caused the throttle in the first place.
 */
async function jolpicaFetch(path: string, revalidate: number) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${JOLPICA}${path}`, {
      next: { revalidate },
      headers: { accept: "application/json" },
    });
    if (response.ok || response.status === 404) return response;
    if (attempt >= 2 || !TRANSIENT.has(response.status)) return response;
    await new Promise((resolve) =>
      setTimeout(resolve, 300 * 2 ** attempt + Math.random() * 200),
    );
  }
}

async function jolpicaOptional<T>(path: string): Promise<T | null> {
  try {
    const response = await jolpicaFetch(path, 120);
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

async function jolpicaSoft<T>(path: string): Promise<T | null> {
  try {
    const response = await jolpicaFetch(path, 300);
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

async function jolpica<T>(path: string): Promise<T> {
  const response = await jolpicaFetch(path, 120);
  if (!response.ok) {
    throw new Error(`Jolpica ${path} failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export async function fetchDriverStandings() {
  const data = await jolpica<{
    MRData: {
      StandingsTable: {
        season: string;
        round: string;
        StandingsLists: { DriverStandings: DriverStanding[] }[];
      };
    };
  }>("/current/driverstandings/?limit=100");
  const table = data.MRData.StandingsTable;
  return {
    season: table.season,
    round: table.round,
    standings: table.StandingsLists[0]?.DriverStandings ?? [],
  };
}

export async function fetchConstructorStandings() {
  const data = await jolpica<{
    MRData: {
      StandingsTable: {
        season: string;
        round: string;
        StandingsLists: { ConstructorStandings: ConstructorStanding[] }[];
      };
    };
  }>("/current/constructorstandings/?limit=100");
  const table = data.MRData.StandingsTable;
  return {
    season: table.season,
    round: table.round,
    standings: table.StandingsLists[0]?.ConstructorStandings ?? [],
  };
}

export async function fetchCalendar() {
  const data = await jolpica<{
    MRData: { RaceTable: { season: string; Races: Race[] } };
  }>("/current/races/?limit=100");
  return {
    season: data.MRData.RaceTable.season,
    races: data.MRData.RaceTable.Races,
  };
}

export async function fetchLastResults() {
  const data = await jolpica<{
    MRData: {
      RaceTable: {
        season: string;
        round: string;
        Races: {
          raceName: string;
          round: string;
          date: string;
          Circuit?: CircuitInfo;
          Results: RaceResult[];
        }[];
      };
    };
  }>("/current/last/results/?limit=100");
  const race = data.MRData.RaceTable.Races[0];
  return {
    season: data.MRData.RaceTable.season,
    round: race?.round ?? data.MRData.RaceTable.round,
    raceName: race?.raceName ?? "Last race",
    date: race?.date ?? null,
    circuit: race?.Circuit ?? null,
    results: race?.Results ?? [],
  };
}

export async function fetchRaceResults(round: string) {
  const data = await jolpicaOptional<{
    MRData: {
      RaceTable: {
        season: string;
        round: string;
        Races: {
          raceName: string;
          round: string;
          date: string;
          Circuit: CircuitInfo;
          Results: RaceResult[];
        }[];
      };
    };
  }>(`/current/${round}/results/?limit=100`);
  const race = data?.MRData.RaceTable.Races[0];
  if (!race) return null;
  return {
    season: data.MRData.RaceTable.season,
    round: race.round,
    raceName: race.raceName,
    date: race.date,
    circuit: race.Circuit,
    results: race.Results ?? [],
  };
}

export async function fetchQualifying(round: string) {
  const data = await jolpicaOptional<{
    MRData: {
      RaceTable: {
        Races: { QualifyingResults?: QualifyingResult[] }[];
      };
    };
  }>(`/current/${round}/qualifying/?limit=100`);
  return data?.MRData.RaceTable.Races[0]?.QualifyingResults ?? [];
}

export async function fetchSprint(round: string) {
  const data = await jolpicaOptional<{
    MRData: {
      RaceTable: {
        Races: { SprintResults?: RaceResult[] }[];
      };
    };
  }>(`/current/${round}/sprint/?limit=100`);
  return data?.MRData.RaceTable.Races[0]?.SprintResults ?? [];
}

export async function fetchLastYearAtCircuit(
  circuitId: string | undefined | null,
  currentSeason: string | number,
): Promise<LastYearAtCircuit | null> {
  if (!circuitId) return null;
  const previous = Number(currentSeason) - 1;
  if (!Number.isFinite(previous) || previous < 1950) return null;
  const year = String(previous);

  const resultsData = await jolpicaSoft<{
    MRData: {
      RaceTable: {
        Races: {
          season?: string;
          round: string;
          raceName: string;
          date: string;
          Circuit: CircuitInfo;
          Results?: RaceResult[];
        }[];
      };
    };
  }>(`/${year}/circuits/${circuitId}/results/?limit=100`);

  const race = resultsData?.MRData.RaceTable.Races[0];
  const results = race?.Results ?? [];
  if (!race || results.length === 0) return null;

  const podium = results
    .filter((row) => {
      const position = Number(row.position);
      return Number.isFinite(position) && position >= 1 && position <= 3;
    })
    .slice(0, 3);

  const qualiData = await jolpicaSoft<{
    MRData: {
      RaceTable: {
        Races: { QualifyingResults?: QualifyingResult[] }[];
      };
    };
  }>(`/${year}/circuits/${circuitId}/qualifying/?limit=100`);

  return {
    season: race.season ?? year,
    round: race.round,
    raceName: race.raceName,
    date: race.date,
    circuit: race.Circuit,
    podium,
    pole: qualiData?.MRData.RaceTable.Races[0]?.QualifyingResults?.[0] ?? null,
  };
}

export function championshipGaps(points: string[]) {
  const nums = points.map((value) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  });
  const leader = nums[0] ?? 0;
  return nums.map((pts, index) => ({
    toLeader: leader - pts,
    interval: index === 0 ? 0 : (nums[index - 1] ?? 0) - pts,
  }));
}

export function nextUpcomingRace(races: Race[], now = new Date(currentTime())) {
  const sorted = [...races].sort(
    (a, b) => raceDate(a).getTime() - raceDate(b).getTime(),
  );
  return sorted.find((race) => raceDate(race).getTime() > now.getTime()) ?? null;
}

export function raceDate(race: Pick<Race, "date" | "time">) {
  return new Date(`${race.date}T${race.time ?? "00:00:00Z"}`);
}

export function sessionDate(slot: SessionTime) {
  return new Date(`${slot.date}T${slot.time ?? "00:00:00Z"}`);
}

export type WeekendSession = {
  label: string;
  at: Date;
};

export function weekendSessions(race: Race): WeekendSession[] {
  const items: WeekendSession[] = [];
  const add = (label: string, slot?: SessionTime) => {
    if (!slot?.date) return;
    items.push({ label, at: sessionDate(slot) });
  };
  add("FP1", race.FirstPractice);
  add("Sprint Qualifying", race.SprintQualifying);
  add("FP2", race.SecondPractice);
  add("Sprint", race.Sprint);
  add("FP3", race.ThirdPractice);
  add("Qualifying", race.Qualifying);
  add("Race", { date: race.date, time: race.time });
  return items.sort((a, b) => a.at.getTime() - b.at.getTime());
}

export function remainingTitlePoints(races: Race[], afterRound: string) {
  const remaining = races.filter(
    (race) => Number(race.round) > Number(afterRound),
  );
  const grandsPrix = remaining.length;
  const sprints = remaining.filter((race) => race.Sprint).length;
  return {
    grandsPrix,
    sprints,
    driver: grandsPrix * 25 + sprints * 8,
    constructor: grandsPrix * 43 + sprints * 15,
  };
}

export function placesGained(row: RaceResult) {
  const grid = Number(row.grid);
  const position = Number(row.position);
  const classified = /^\d+$/.test(row.positionText ?? row.position);
  if (!classified || !Number.isFinite(grid) || grid <= 0) return null;
  if (!Number.isFinite(position) || position <= 0) return null;
  return grid - position;
}

export function currentTime() {
  return Date.now();
}

export function nextOrCurrentRace(races: Race[], now = new Date(currentTime())) {
  const sorted = [...races].sort(
    (a, b) => raceDate(a).getTime() - raceDate(b).getTime(),
  );
  return (
    sorted.find((race) => raceDate(race).getTime() + 4 * 60 * 60 * 1000 > now.getTime()) ??
    sorted.at(-1) ??
    null
  );
}

export function raceFinished(race: Pick<Race, "date" | "time">, now = currentTime()) {
  return raceDate(race).getTime() + 4 * 60 * 60 * 1000 < now;
}

export function weekendStarted(race: Race, now = currentTime()) {
  const first = weekendSessions(race)[0];
  return (first?.at.getTime() ?? raceDate(race).getTime()) <= now;
}

export function lastCompletedRace(races: Race[], now = currentTime()) {
  return (
    [...races]
      .filter((race) => raceFinished(race, now))
      .sort((a, b) => raceDate(b).getTime() - raceDate(a).getTime())[0] ?? null
  );
}

export async function resolveLastRace(races: Race[]) {
  const official = await fetchLastResults();
  const completed = lastCompletedRace(races);
  if (!completed) return official;
  if (Number(official.round) >= Number(completed.round)) return official;
  const published = await fetchRaceResults(completed.round);
  return {
    season: completed.season,
    round: completed.round,
    raceName: published?.raceName ?? completed.raceName,
    date: published?.date ?? completed.date,
    circuit: published?.circuit ?? completed.Circuit,
    results: published?.results ?? [],
  };
}

/** First session's UTC date through four hours after lights out. */
export function isCurrentWeekend(race: Race, now = currentTime()) {
  if (raceFinished(race, now)) return false;
  const sessions = weekendSessions(race);
  const first = sessions[0]?.at;
  const start = first
    ? Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), first.getUTCDate())
    : new Date(`${race.date}T00:00:00Z`).getTime();
  return now >= start;
}

export function constructorColor(id: string) {
  const map: Record<string, string> = {
    mercedes: "27F4D2",
    ferrari: "E8002D",
    mclaren: "FF8000",
    red_bull: "3671C6",
    alpine: "0093CC",
    williams: "64C4FF",
    rb: "6692FF",
    racing_bulls: "6692FF",
    aston_martin: "229971",
    haas: "B6BABD",
    sauber: "00E701",
    kick_sauber: "00E701",
    audi: "F50537",
    cadillac: "FFFFFF",
  };
  return map[id] ?? "888888";
}

export type FormGuidePick = {
  driverId: string;
  code: string;
  name: string;
  score: number;
};

export function formGuide(
  standings: DriverStanding[],
  results: RaceResult[],
): FormGuidePick[] {
  const scores = new Map<string, { score: number; standing: DriverStanding }>();
  for (const row of standings) {
    const pos = Number(row.position);
    scores.set(row.Driver.driverId, {
      score: Math.max(0, 21 - pos) * 2,
      standing: row,
    });
  }
  for (const row of results) {
    const pos = Number(row.position);
    const current = scores.get(row.Driver.driverId);
    const bump = Number.isFinite(pos) ? Math.max(0, 21 - pos) * 3 : 0;
    if (current) current.score += bump;
    else {
      const standing = standings.find((item) => item.Driver.driverId === row.Driver.driverId);
      if (standing) {
        scores.set(row.Driver.driverId, { score: bump, standing });
      }
    }
  }
  return [...scores.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ score, standing }) => ({
      driverId: standing.Driver.driverId,
      code: standing.Driver.code ?? standing.Driver.familyName.slice(0, 3).toUpperCase(),
      name: `${standing.Driver.givenName} ${standing.Driver.familyName}`,
      score,
    }));
}
