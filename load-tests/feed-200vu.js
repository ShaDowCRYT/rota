import http from "k6/http";
import { check, sleep } from "k6";

const BASE_URL = __ENV.BASE_URL;
const EMAIL = __ENV.EMAIL;
const PASSWORD = __ENV.PASSWORD;
const TEAM_ID = __ENV.TEAM_ID;

export const options = {
  stages: [
    { duration: "10s", target: 200 },
    { duration: "40s", target: 200 },
    { duration: "10s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.01"],
    // 500ms p95 budget accounts for local PC -> mobile hotspot -> Neon Frankfurt RTT on cache misses
    http_req_duration: ["p(95)<500"],
  },
};

export function setup() {
  if (!BASE_URL || !EMAIL || !PASSWORD || !TEAM_ID) {
    throw new Error("BASE_URL, EMAIL, PASSWORD, and TEAM_ID env vars are required");
  }

  const res = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ email: EMAIL, password: PASSWORD }),
    { headers: { "Content-Type": "application/json" } },
  );

  if (res.status !== 200) {
    throw new Error(`Login failed with status ${res.status}`);
  }

  const data = res.json();
  if (!data || typeof data.accessToken !== "string") {
    throw new Error("Login response did not include accessToken");
  }

  return { token: data.accessToken };
}

export default function (data) {
  const headers = { Authorization: `Bearer ${data.token}` };
  const firstRes = http.get(
    `${BASE_URL}/teams/${TEAM_ID}/activity?limit=20`,
    { headers, tags: { name: "GET /teams/:teamId/activity (page 1)" } },
  );

  if (firstRes.status === 429) {
    sleep(0.5);
    return;
  }

  check(firstRes, {
    "page 1 status is 200": (r) => r.status === 200,
  });

  if (firstRes.status === 200 && Math.random() < 0.2) {
    const body = firstRes.json();
    if (body && typeof body.nextCursor === "string" && body.nextCursor.length > 0) {
      const nextRes = http.get(
        `${BASE_URL}/teams/${TEAM_ID}/activity?limit=20&cursor=${encodeURIComponent(body.nextCursor)}`,
        { headers, tags: { name: "GET /teams/:teamId/activity (cursor)" } },
      );

      if (nextRes.status === 429) {
        sleep(0.5);
        return;
      }

      check(nextRes, {
        "cursor page status is 200": (r) => r.status === 200,
      });
    }
  }

  sleep(0.1);
}
