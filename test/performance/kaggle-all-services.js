import http from 'k6/http';
import { sleep } from 'k6';
import { scenario } from 'k6/execution';
import { Counter, Rate, Trend } from 'k6/metrics';

const fixture = JSON.parse(open(__ENV.FIXTURE));
const base = 'http://127.0.0.1:3000/api/v1';
const requests = new Counter('operation_requests');
const success = new Rate('operation_success');
const shed = new Rate('operation_shed');
const latency = new Trend('successful_duration', true);
const workload = {
  login: 20,
  register: Number(__ENV.REGISTER_VUS || 1),
  list_accounts: 20,
  account_detail: 5,
  open_account: 1,
  close_account: 1,
  list_transactions: 5,
  deposit: 5,
  withdraw: 5,
  transfer: 5,
};

export const options = {
  scenarios: Object.fromEntries(Object.entries(workload).map(([name, vus]) => [name, {
    executor: 'constant-vus',
    vus,
    duration: __ENV.DURATION || '60s',
    gracefulStop: '35s',
  }])),
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
  thresholds: Object.fromEntries(Object.keys(workload).flatMap((operation) => {
    const tag = `{operation:${operation}}`;
    return [
      [`operation_requests${tag}`, ['count>0']],
      [`operation_success${tag}`, ['rate>=0']],
      [`operation_shed${tag}`, ['rate>=0']],
      [`successful_duration${tag}`, ['p(95)>=0']],
    ];
  })),
};

export default function () {
  const operation = scenario.name;
  const iteration = scenario.iterationInTest;
  const account = `/accounts/${fixture.source.id}`;
  const transactions = `${account}/transactions`;
  const unique = `${fixture.runId}-${iteration}`;
  const credentials = { email: fixture.email, password: fixture.password };
  const closeId = fixture.closeIds[iteration];
  const endpoints = {
    login: ['POST', '/auth/login', 200, credentials],
    register: ['POST', '/auth/register', 201, {
      ...credentials, email: `${unique}@example.test`, fullName: 'Load Test',
      confirmPassword: fixture.password,
    }],
    list_accounts: ['GET', '/accounts?page=1&limit=20', 200],
    account_detail: ['GET', account, 200],
    open_account: ['POST', '/accounts', 201, {
      accountName: 'Load Test', accountType: 'PAYMENT', initialDeposit: '0',
    }],
    close_account: ['DELETE', `/accounts/${closeId}`, 204],
    list_transactions: ['GET', `${transactions}?page=1&limit=20`, 200],
    deposit: ['POST', transactions, 201, { type: 'CREDIT', amount: '1' }],
    withdraw: ['POST', transactions, 201, { type: 'DEBIT', amount: '1' }],
    transfer: ['POST', '/transfers', 201, {
      sourceAccountId: fixture.source.id, destinationAccountNumber: fixture.destination.accountNumber,
      amount: '1',
    }],
  };
  if (operation === 'close_account' && !closeId) throw new Error('Close fixture exhausted');
  const [method, path, status, body] = endpoints[operation];
  const token = ['close_account', 'open_account'].includes(operation) ? fixture.lifecycleToken : fixture.token;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  if (operation === 'transfer') headers['Idempotency-Key'] = unique;
  const tags = { operation, name: operation };
  const response = http.request(method, base + path, body ? JSON.stringify(body) : null, {
    headers, tags, timeout: '30s',
  });
  let envelope;
  try { envelope = response.json(); } catch (_) { envelope = null; }
  const ok = response.status === status && (status === 204 || envelope?.success === true);
  requests.add(1, tags);
  success.add(ok, tags);
  shed.add(response.status === 503 && envelope?.error?.code === 'AUTH_CAPACITY_EXCEEDED', tags);
  if (ok) latency.add(response.timings.duration, tags);
  sleep(0.1);
}

export function handleSummary(data) {
  return { [__ENV.SUMMARY]: JSON.stringify(data, null, 2) };
}
