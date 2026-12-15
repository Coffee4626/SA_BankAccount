// Tầng A + C: đo TỪNG service riêng lẻ, mỗi lượt chỉ một loại request.
//
// - login / list / debit: giữ NGUYÊN logic của script Phase 1 (kaggle-load.js) để
//   số liệu so thẳng được với Phase 1.
// - transfer / transfer_hot: thêm mới (mục tiêu scale của PR #4), cùng setting.
//     transfer      : mỗi VU chuyển 1 VND trong 1 cặp tài khoản cố định, 10 cặp
//                     không trùng nhau (account[2p] -> account[2p+1]). Ít tranh chấp khoá.
//     transfer_hot  : mọi VU cùng chuyển 1 VND VÀO account[0] từ 19 tài khoản còn lại.
//                     Tranh chấp khoá trên một dòng (giống "ví tổng").
import http from 'k6/http';
import { sleep } from 'k6';
import exec from 'k6/execution';
import { Counter, Rate, Trend } from 'k6/metrics';

// Fixture được tạo bên ngoài k6: request chuẩn bị dữ liệu không tính vào số đo.
const fixture = JSON.parse(open(__ENV.FIXTURE));
const protocol = JSON.parse(open(__ENV.PROTOCOL_FILE));
const workload = __ENV.WORKLOAD || 'list';
if (!protocol.workloads.includes(workload)) throw new Error('Invalid WORKLOAD');
const vus = Number(__ENV.VUS || 1);
const latency = new Trend('operation_duration', true);
const successLatency = new Trend('success_duration', true);
const errors = new Rate('operation_errors');
const shed = new Rate('operation_shed');
const requests = new Counter('operation_requests');
const successes = new Counter('operation_successes');
const base = 'http://127.0.0.1:3000/api/v1';

export const options = {
  scenarios: {
    measured: {
      executor: 'constant-vus', vus,
      duration: __ENV.DURATION || protocol.duration, gracefulStop: protocol.graceful_stop,
    },
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
  thresholds: { operation_errors: [protocol.error_threshold] },
};

function transferPair() {
  const vu = exec.vu.idInTest - 1;
  const ids = fixture.accountIds;
  if (workload === 'transfer') {
    const pair = vu % Math.floor(ids.length / 2);
    return [ids[2 * pair], fixture.accountNumbers[2 * pair + 1]];
  }
  // transfer_hot: nguồn xoay vòng trên 19 tài khoản, đích luôn là account[0].
  return [ids[1 + (vu % (ids.length - 1))], fixture.accountNumbers[0]];
}

export default function () {
  const isTransfer = workload === 'transfer' || workload === 'transfer_hot';
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${fixture.token}` };
  let response;
  let expectedStatus = 200;
  const accountId = fixture.accountIds[0];
  if (workload === 'login') {
    response = http.post(`${base}/auth/login`, JSON.stringify({
      email: fixture.email, password: fixture.password,
    }), { timeout: protocol.request_timeout, headers, tags: { name: workload } });
  } else if (workload === 'list') {
    response = http.get(`${base}/accounts?page=${protocol.fixture.list_page}&limit=${protocol.fixture.list_limit}`,
      { timeout: protocol.request_timeout, headers, tags: { name: workload } });
  } else if (workload === 'debit') {
    expectedStatus = 201;
    response = http.post(`${base}/accounts/${accountId}/transactions`,
      JSON.stringify({ type: 'DEBIT', amount: protocol.fixture.debit_amount }),
      { timeout: protocol.request_timeout, headers, tags: { name: workload } });
  } else {
    expectedStatus = 201;
    const [sourceAccountId, destinationAccountNumber] = transferPair();
    const key = `${fixture.runId}-${workload}-${exec.vu.idInTest}-${exec.vu.iterationInScenario}`;
    response = http.post(`${base}/transfers`, JSON.stringify({
      sourceAccountId, destinationAccountNumber, amount: protocol.fixture.debit_amount,
    }), {
      timeout: protocol.request_timeout,
      headers: { ...headers, 'Idempotency-Key': key },
      tags: { name: workload },
    });
  }
  let body;
  try { body = response.json(); } catch (_) { body = null; }
  let ok = response.status === expectedStatus && body?.success === true;
  if (workload === 'login') ok = ok && typeof body?.data?.accessToken === 'string';
  if (workload === 'list') {
    const ids = Array.isArray(body?.data) ? body.data.map((account) => account?.id) : null;
    ok = ok && Array.isArray(ids) && ids.length === fixture.accountIds.length &&
      new Set(ids).size === fixture.accountIds.length && ids.every((id) => fixture.accountIds.includes(id));
  }
  if (workload === 'debit') {
    ok = ok && body?.data?.amount === protocol.fixture.debit_amount && body?.data?.transactionType === 'DEBIT' && body?.data?.accountId === accountId;
  }
  if (isTransfer) ok = ok && body?.data?.amount === protocol.fixture.debit_amount;
  latency.add(response.timings.duration);
  if (ok) successLatency.add(response.timings.duration);
  errors.add(!ok);
  // 503 AUTH_CAPACITY_EXCEEDED = bulkhead chủ động từ chối (PR #5), tách riêng khỏi lỗi khác.
  shed.add(response.status === 503 && body?.error?.code === 'AUTH_CAPACITY_EXCEEDED');
  requests.add(1);
  successes.add(ok ? 1 : 0);
  sleep(protocol.think_time_seconds); // Think time cố định; VU không phải request/giây.
}

export function handleSummary(data) {
  return { [__ENV.SUMMARY]: JSON.stringify(data, null, 2) };
}
