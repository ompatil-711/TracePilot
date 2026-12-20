import http from "k6/http";
import { check } from "k6";

const config = JSON.parse(open("/data/setup.json"));
const BASE = __ENV.BASE || "http://host.docker.internal:4100";
const RATE = Number(__ENV.RATE || 30);
const project = config.bigProjectId;

export const options = {
  scenarios: {
    read: {
      executor: "constant-arrival-rate",
      rate: RATE,
      timeUnit: "1s",
      duration: __ENV.DURATION || "45s",
      preAllocatedVUs: 30,
      maxVUs: 200,
    },
  },
  summaryTrendStats: ["avg", "med", "p(90)", "p(95)", "p(99)", "max"],
  thresholds: {
    http_req_failed: ["rate<0.01"],
    "http_req_duration{name:issue list}": ["p(95)<1000"],
    "http_req_duration{name:issue detail}": ["p(95)<1000"],
    "http_req_duration{name:stats}": ["p(95)<1000"],
  },
};

export function setup() {
  const res = http.post(`${BASE}/v1/auth/login`, JSON.stringify(config.owner), {
    headers: { "content-type": "application/json" },
  });
  const token = res.json("accessToken");
  const list = http.get(`${BASE}/v1/projects/${project}/issues?status=open&limit=25`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const issueIds = list.json("issues").map((issue) => issue.id);
  return { token, issueIds };
}

export default function (data) {
  const headers = { authorization: `Bearer ${data.token}` };
  const pick = __ITER % 3;
  let res;
  if (pick === 0) {
    res = http.get(`${BASE}/v1/projects/${project}/issues?status=open&limit=25`, {
      headers,
      tags: { name: "issue list" },
    });
  } else if (pick === 1) {
    const id = data.issueIds[__ITER % data.issueIds.length];
    res = http.get(`${BASE}/v1/projects/${project}/issues/${id}`, {
      headers,
      tags: { name: "issue detail" },
    });
  } else {
    res = http.get(`${BASE}/v1/projects/${project}/stats`, { headers, tags: { name: "stats" } });
  }
  check(res, { ok: (r) => r.status === 200 });
}
