-- Nhật ký kiểm toán cho nạp, rút, chuyển tiền.

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('CASH_DEPOSIT', 'CASH_WITHDRAWAL', 'TRANSFER');

-- CreateEnum
CREATE TYPE "AuditOutcome" AS ENUM ('SUCCEEDED', 'REPLAYED', 'REJECTED');

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" BIGSERIAL NOT NULL,
    "action" "AuditAction" NOT NULL,
    "outcome" "AuditOutcome" NOT NULL,
    "user_id" TEXT NOT NULL,
    "account_id" TEXT,
    "counterparty" TEXT,
    "amount" DECIMAL(18,0),
    "reference_id" TEXT,
    "error_code" VARCHAR(64),
    "idempotency_key" VARCHAR(128),
    "ip" VARCHAR(64),
    "user_agent" VARCHAR(256),
    "request_id" VARCHAR(64),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_audit_user_created" ON "audit_logs"("user_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "idx_audit_account_created" ON "audit_logs"("account_id", "created_at" DESC);


-- Chỉ cho thêm dòng. Sửa hoặc xoá một dòng nhật ký báo lỗi ngay trong DB,
-- kể cả khi lệnh đến từ code ứng dụng.
CREATE FUNCTION audit_logs_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only();
