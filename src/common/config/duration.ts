const UNIT_SECONDS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };

/** Định dạng cho JWT_ACCESS_TTL: số giây ("900") hoặc số + đơn vị s/m/h/d ("15m", "2h"). */
export const DURATION_PATTERN = /^\d+[smhd]?$/;

/** "15m" → 900. Sai định dạng → ném lỗi (env.schema.ts đã chặn từ lúc khởi động). */
export function parseDurationSeconds(value: string): number {
  const match = /^(\d+)([smhd]?)$/.exec(value);
  if (!match) throw new Error(`Invalid duration: ${value}`);
  return parseInt(match[1], 10) * UNIT_SECONDS[match[2] || "s"];
}
