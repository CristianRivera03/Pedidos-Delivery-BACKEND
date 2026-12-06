-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "delivery_user_id" UUID,
ADD COLUMN     "delivery_references" VARCHAR(255),
ADD COLUMN     "delivered_at" TIMESTAMPTZ(3),
ADD COLUMN     "delivery_accepted_at" TIMESTAMPTZ(3);

-- CreateIndex
CREATE INDEX "orders_delivery_user_id_idx" ON "orders"("delivery_user_id");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_delivery_user_id_fkey" FOREIGN KEY ("delivery_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
