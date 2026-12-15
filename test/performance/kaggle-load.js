import http from 'k6/http';
import { sleep } from 'k6';
import { scenario } from 'k6/execution';
import { Counter, Rate, Trend } from 'k6/metrics';

// Fixtures are prepared outside k6: setup traffic is excluded from these metrics.
const fixture = JSON.parse(open(__ENV.FIXTURE));
const protocol = JSON.parse(open(__ENV.PROTOCOL_FILE));
const workload = __ENV.WORKLOAD || 'list';
const mixed = workload === 'login-list';
if (!mixed && !protocol.workloads.includes(workload)) throw new Error('Invalid WORKLOAD');
const vus = Number(__ENV.VUS || 1);
const latency = new Trend('operation_duration', true);
const errors = new Rate('operation_errors');
const requests = new Counter('operation_requests');
const successes = new Counter('operation_successes');
const base = 'http://127.0.0.1:3000/api/v1';
const scenarioOptions = {
  executor: 'constant-vus',
  duration: __ENV.DURATION || protocol.duration,
  gracefulStop: protocol.graceful_stop,
};
const operations = mixed ? ['login', 'list'] : [workload];
const thresholds = { 'http_reqs{status:429}': ['count==0'] };
for (const operation of operations) {
  const suffix = mixed ? `{operation:${operation}}` : '';
  thresholds[`operation_errors${suffix}`] = [protocol.error_threshold];
  if (mixed) {
    // k6 emits tagged submetrics in the summary when they have thresholds.
    thresholds[`operation_duration${suffix}`] = ['p(95)>=0'];
    thresholds[`operation_requests${suffix}`] = ['count>0'];
  }
}

export const options = {
  scenarios: mixed
    ? { login: { ...scenarioOptions, vus: 20 }, list: { ...scenarioOptions, vus: 20 } }
    : { measured: { ...scenarioOptions, vus } },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  thresholds,
};

export default function () {
  const operation = mixed ? scenario.name : workload;
  const isDebit = operation === 'debit';
  const params = {
    timeout: protocol.request_timeout,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fixture.token}` },
    tags: { name: operation },
  };
  let response;
  // All clients debit the first account to exercise concurrent updates to one balance.
  const accountId = fixture.accountIds[0];
  if (operation === 'login') {
    response = http.post(`${base}/auth/login`, JSON.stringify({
      email: fixture.email, password: fixture.password,
    }), params);
  } else if (operation === 'list') {
    response = http.get(`${base}/accounts?page=${protocol.fixture.list_page}&limit=${protocol.fixture.list_limit}`, params);
  } else {
    response = http.post(`${base}/accounts/${accountId}/transactions`,
      JSON.stringify({ type: 'DEBIT', amount: protocol.fixture.debit_amount }), params);
  }
  let body;
  try { body = response.json(); } catch (_) { body = null; }
  let ok = response.status === (isDebit ? 201 : 200) && body?.success === true;
  if (operation === 'login') ok = ok && typeof body?.data?.accessToken === 'string';
  if (operation === 'list') {
    const ids = Array.isArray(body?.data) ? body.data.map((account) => account?.id) : null;
    ok = ok && Array.isArray(ids) && ids.length === fixture.accountIds.length &&
      new Set(ids).size === fixture.accountIds.length && ids.every((id) => fixture.accountIds.includes(id));
  }
  if (isDebit) {
    ok = ok && body?.data?.amount === protocol.fixture.debit_amount && body?.data?.transactionType === 'DEBIT' && body?.data?.accountId === accountId;
  }
  const tags = { operation };
  latency.add(response.timings.duration, tags);
  errors.add(!ok, tags);
  requests.add(1, tags);
  successes.add(ok ? 1 : 0, tags);
  sleep(protocol.think_time_seconds); // Fixed think time; VUs are not requests/second.
}

export function handleSummary(data) {
  const metrics = Object.fromEntries(operations.map((operation) => {
    const suffix = mixed ? `{operation:${operation}}` : '';
    return [operation, {
      latency: data.metrics[`operation_duration${suffix}`]?.values,
      errors: data.metrics[`operation_errors${suffix}`]?.values,
      requests: data.metrics[`operation_requests${suffix}`]?.values,
    }];
  }));
  return {
    [__ENV.SUMMARY]: JSON.stringify(data, null, 2),
    stdout: JSON.stringify({ workload, metrics: mixed ? metrics : metrics[workload] }, null, 2) + '\n',
  };
}
