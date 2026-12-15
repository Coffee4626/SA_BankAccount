import cluster, { Worker } from "node:cluster";

/**
 * Chạy API trên N tiến trình (Node cluster). Tiến trình chính chỉ fork và giám sát,
 * không nhận request; các tiến trình con dùng chung cổng, kernel chia kết nối.
 *
 * - Con chết bất thường → fork lại. Con chết ngay trong 10 s đầu (lỗi cấu hình, DB/Redis
 *   không tới được) → dừng cả cụm, tránh fork lặp vô hạn.
 * - SIGTERM/SIGINT → chuyển cho các con (mỗi con tự đóng kết nối DB, Redis), đợi con thoát.
 */
export function runCluster(workers: number): void {
  const startedAt = new Map<number, number>();
  let shuttingDown = false;
  let exitCode = 0;

  const fork = (): Worker => {
    const worker = cluster.fork();
    startedAt.set(worker.id, Date.now());
    return worker;
  };

  cluster.on("exit", (worker, code, signal) => {
    const lived = Date.now() - (startedAt.get(worker.id) ?? 0);
    startedAt.delete(worker.id);
    if (shuttingDown) {
      if (Object.keys(cluster.workers ?? {}).length === 0) process.exit(exitCode);
      return;
    }
    log("error", `worker ${worker.process.pid} exited (code ${code}, signal ${signal}) after ${lived} ms`);
    if (lived < 10_000) {
      log("error", "worker died during startup, stopping the cluster");
      stopAll(1);
      return;
    }
    fork();
  });

  const stopAll = (code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    exitCode = code;
    const alive = Object.values(cluster.workers ?? {}).filter((w): w is Worker => !!w);
    if (alive.length === 0) process.exit(exitCode);
    for (const worker of alive) worker.process.kill("SIGTERM");
    setTimeout(() => process.exit(exitCode), 15_000).unref();
  };
  process.on("SIGTERM", () => stopAll());
  process.on("SIGINT", () => stopAll());

  log("log", `starting ${workers} API workers`);
  for (let i = 0; i < workers; i++) fork();
}

function log(level: "log" | "error", message: string): void {
  const line = `[Cluster] ${process.pid} - ${new Date().toISOString()} ${level.toUpperCase()} ${message}\n`;
  (level === "error" ? process.stderr : process.stdout).write(line);
}
