-- Idempotency-Key cho nạp/rút tiền. Cột cho phép NULL: giao dịch cũ và giao dịch
-- không gửi key không bị ràng buộc (PostgreSQL coi các NULL là khác nhau trong UNIQUE).
ALTER TABLE "financial_transactions" ADD COLUMN "idempotency_key" VARCHAR(128);

CREATE UNIQUE INDEX "financial_transactions_account_id_idempotency_key_key"
    ON "financial_transactions"("account_id", "idempotency_key");
