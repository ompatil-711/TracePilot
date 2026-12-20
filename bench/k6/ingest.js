import http from "k6/http";
import { check } from "k6";
import { Counter } from "k6/metrics";

const config = JSON.parse(open("/data/setup.json"));
const BASE = __ENV.BASE || "http://host.docker.internal:4100";
const MODE = __ENV.MODE || "load";
const ISSUES = __ENV.ISSUES || "spread";
const BATCH = Number(__ENV.BATCH || 10);
const RATE = Number(__ENV.RATE || 50);
const DURATION = __ENV.DURATION || "60s";

const accepted = new Counter("events_accepted");
const limited = new Counter("requests_rate_limited");

const scenarios = {
  load: {
    executor: "constant-arrival-rate",
    rate: RATE,
    timeUnit: "1s",
    duration: DURATION,
    preAllocatedVUs: 50,
    maxVUs: 400,
  },
  spike: {
    executor: "ramping-arrival-rate",
    startRate: 5,
    timeUnit: "1s",
    preAllocatedVUs: 100,
    maxVUs: 800,
    stages: [
      { target: 5, duration: "10s" },
      { target: RATE, duration: "5s" },
      { target: RATE, duration: "30s" },
      { target: 5, duration: "5s" },
      { target: 5, duration: "20s" },
    ],
  },
};

export const options = {
  scenarios: { ingest: scenarios[MODE] },
  summaryTrendStats: ["avg", "med", "p(90)", "p(95)", "p(99)", "max"],
  thresholds: {
    "http_req_failed{expected_response:true}": ["rate<0.01"],
    "checks{check:no_server_error}": ["rate>0.999"],
  },
};

function uuid() {
  const hex = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < 32; i += 1) {
    let digit = Math.floor(Math.random() * 16);
    if (i === 12) digit = 4;
    if (i === 16) digit = (digit & 3) | 8;
    out += hex[digit];
    if (i === 7 || i === 11 || i === 15 || i === 19) out += "-";
  }
  return out;
}

function event(n) {
  const kind = ISSUES === "hot" ? 0 : n % 50;
  return {
    eventId: uuid(),
    timestamp: new Date().toISOString(),
    level: "error",
    type: `TypeError${kind}`,
    message: `Cannot read properties of undefined (reading 'field${kind}') for cart cart_${n}`,
    stack: [
      {
        file: `/srv/shop/src/route${kind}.ts`,
        function: `handle${kind}`,
        line: 40 + kind,
        inApp: true,
      },
      { file: "/srv/shop/src/server.ts", function: "dispatch", line: 12, inApp: true },
      { file: "node:internal/process/task_queues", function: "process", line: 95, inApp: false },
    ],
    environment: "production",
    release: "1.4.2",
    context: { route: "POST /checkout", userEmail: "visitor@example.com" },
    tags: { region: "ap-south-1" },
  };
}

export default function () {
  const key = config.keys[(__VU * 7 + __ITER) % config.keys.length];
  const events = [];
  for (let i = 0; i < BATCH; i += 1) events.push(event(__ITER * BATCH + i));
  const res = http.post(`${BASE}/v1/ingest`, JSON.stringify({ events }), {
    headers: { "content-type": "application/json", "x-api-key": key },
    responseCallback: http.expectedStatuses(202, 429),
  });
  check(res, { no_server_error: (r) => r.status > 0 && r.status < 500 });
  if (res.status === 202) accepted.add(BATCH);
  if (res.status === 429) limited.add(1);
}
