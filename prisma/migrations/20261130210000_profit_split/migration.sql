-- The "profit split" view: [{ id, name, kind, pct }]. A view only; posts nothing.
ALTER TABLE "FinancialSettings" ADD COLUMN "profitSplit" JSONB NOT NULL DEFAULT '[]';
