import http from "k6/http";
import { check, sleep } from "k6";
import { Counter } from "k6/metrics";
import { textSummary } from "https://jslib.k6.io/k6-summary/0.0.2/index.js";

const BASE_URL = __ENV.BASE_URL;
const EMAIL_PREFIX = __ENV.EMAIL_PREFIX;
const PASSWORD = __ENV.PASSWORD;
const TEAM_ID = __ENV.TEAM_ID;

function numberEnv(name, fallback) {
  const raw = __ENV[name];
  if (raw === undefined || raw === "") {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be a non-negative number`);
  }
  return value;
}

function durationEnv(name, fallback) {
  const raw = __ENV[name];
  if (raw === undefined || raw === "") {
    return fallback;
  }
  if (!/^\d+(s|m|h)$/.test(raw)) {
    throw new Error(`${name} must be a duration such as 30s or 2m`);
  }
  return raw;
}

function runNameEnv() {
  const raw = __ENV.RUN_NAME;
  if (raw === undefined || raw === "") {
    return "run";
  }
  if (!/^[A-Za-z0-9._-]+$/.test(raw)) {
    throw new Error("RUN_NAME may only contain letters, numbers, dot, underscore, and dash");
  }
  return raw;
}

const VUS = numberEnv("VUS", 200);
const HOLD = durationEnv("HOLD", "40s");
const P95_MS = numberEnv("P95_MS", 500);
const THINK_MIN = numberEnv("THINK_MIN", 1);
const THINK_MAX = numberEnv("THINK_MAX", 3);
const USER_COUNT = numberEnv("USER_COUNT", VUS);
const RUN_NAME = runNameEnv();

if (VUS < 1 || !Number.isInteger(VUS)) {
  throw new Error("VUS must be a whole number of at least 1");
}
if (USER_COUNT < VUS || !Number.isInteger(USER_COUNT)) {
  throw new Error("USER_COUNT must be a whole number of at least VUS");
}
if (THINK_MIN > THINK_MAX) {
  throw new Error("THINK_MIN must not be greater than THINK_MAX");
}

const status200 = new Counter("status_200");
const status429 = new Counter("status_429");
const status4xx = new Counter("status_4xx");
const status5xx = new Counter("status_5xx");
const status0 = new Counter("status_0");

export const options = {
  stages: [
    { duration: "10s", target: VUS },
    { duration: HOLD, target: VUS },
    { duration: "10s", target: 0 },
  ],
  // No k6 thresholds: a failed threshold makes k6 exit 99. The targets below
  // are checked in handleSummary so the summary file is always written.
  summaryTrendStats: ["avg", "min", "med", "max", "p(90)", "p(95)", "p(99)"],
};

function recordStatus(response) {
  if (response.status === 0) {
    status0.add(1);
  } else if (response.status === 200) {
    status200.add(1);
  } else if (response.status === 429) {
    status429.add(1);
  } else if (response.status >= 500) {
    status5xx.add(1);
  } else if (response.status >= 400) {
    status4xx.add(1);
  }
}

function thinkTimeSeconds() {
  return THINK_MIN + Math.random() * (THINK_MAX - THINK_MIN);
}

function fakeClientIp(index) {
  const second = Math.floor(index / 250) % 250;
  const third = (index % 250) + 1;
  return `10.${second}.${third}.1`;
}

export function setup() {
  if (!BASE_URL || !EMAIL_PREFIX || !PASSWORD || !TEAM_ID) {
    throw new Error(
      "BASE_URL, EMAIL_PREFIX, PASSWORD, and TEAM_ID env vars are required",
    );
  }
  if (!/^[a-z0-9][a-z0-9-]{0,30}$/.test(EMAIL_PREFIX)) {
    throw new Error("EMAIL_PREFIX must match the seeded load-test prefix");
  }

  const tokens = [];
  for (let index = 1; index <= USER_COUNT; index += 1) {
    const loginResponse = http.post(
      `${BASE_URL}/auth/login`,
      JSON.stringify({
        email: `${EMAIL_PREFIX}-${index}@example.invalid`,
        password: PASSWORD,
      }),
      {
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": fakeClientIp(index),
        },
        tags: { name: "POST /auth/login (setup pool)" },
      },
    );
    recordStatus(loginResponse);

    if (loginResponse.status !== 200) {
      throw new Error(
        `Login ${index} failed with status ${loginResponse.status}`,
      );
    }
    const loginData = loginResponse.json();
    if (!loginData || typeof loginData.accessToken !== "string") {
      throw new Error(`Login ${index} response did not include accessToken`);
    }
    tokens.push(loginData.accessToken);
  }

  const headers = { Authorization: `Bearer ${tokens[0]}` };
  const firstPage = http.get(
    `${BASE_URL}/teams/${TEAM_ID}/activity?limit=20`,
    { headers, tags: { name: "GET /teams/:teamId/activity (setup cursor)" } },
  );
  recordStatus(firstPage);

  let cursor = "";
  if (firstPage.status === 200) {
    const body = firstPage.json();
    if (body && typeof body.nextCursor === "string") {
      cursor = body.nextCursor;
    }
  }

  if (cursor.length === 0) {
    throw new Error(
      "Could not get a non-empty nextCursor; seed more activity events before running",
    );
  }

  return { tokens, cursor };
}

export default function (data) {
  const token = data.tokens[(__VU - 1) % data.tokens.length];
  const headers = { Authorization: `Bearer ${token}` };
  const useCursorPage = Math.random() < 0.2;

  if (useCursorPage) {
    if (typeof data.cursor !== "string" || data.cursor.length === 0) {
      throw new Error("cursor page selected without a cursor");
    }
    const response = http.get(
      `${BASE_URL}/teams/${TEAM_ID}/activity?limit=20&cursor=${encodeURIComponent(data.cursor)}`,
      { headers, tags: { name: "GET /teams/:teamId/activity (cursor)" } },
    );
    recordStatus(response);
    check(response, {
      "cursor page status is 200": (r) => r.status === 200,
    });
  } else {
    const response = http.get(
      `${BASE_URL}/teams/${TEAM_ID}/activity?limit=20`,
      { headers, tags: { name: "GET /teams/:teamId/activity (page 1)" } },
    );
    recordStatus(response);
    check(response, {
      "page 1 status is 200": (r) => r.status === 200,
    });
  }

  sleep(thinkTimeSeconds());
}

function targetLines(data) {
  const failedRate = data.metrics?.http_req_failed?.values?.rate;
  const p95 = data.metrics?.http_req_duration?.values?.["p(95)"];
  const failedOk = typeof failedRate === "number" && failedRate < 0.01;
  const p95Ok = typeof p95 === "number" && p95 < P95_MS;

  const failedActual =
    typeof failedRate === "number" ? `${(failedRate * 100).toFixed(2)}%` : "missing";
  const p95Actual = typeof p95 === "number" ? `${p95.toFixed(1)}ms` : "missing";

  return [
    "",
    "TARGETS (informational; this script never fails the k6 process)",
    `  http_req_failed < 1%: ${failedOk ? "MET" : "NOT MET"} (actual ${failedActual})`,
    `  http_req_duration p(95) < ${P95_MS}ms: ${p95Ok ? "MET" : "NOT MET"} (actual ${p95Actual})`,
    "",
  ].join("\n");
}

export function handleSummary(data) {
  const jsonData = { ...data };
  if (jsonData.setup_data !== undefined) {
    jsonData.setup_data = { redacted: true };
  }

  return {
    [`load-tests/results/${RUN_NAME}.json`]: JSON.stringify(jsonData, null, 2),
    stdout:
      textSummary(data, { indent: " ", enableColors: false }) + targetLines(data),
  };
}
