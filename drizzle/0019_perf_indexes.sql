CREATE INDEX "BandApplication_eventId_idx" ON "BandApplication" USING btree ("eventId");--> statement-breakpoint
CREATE INDEX "BandApplicationComment_bandApplicationId_idx" ON "BandApplicationComment" USING btree ("bandApplicationId");--> statement-breakpoint
CREATE INDEX "CardTransaction_cardId_counter_idx" ON "CardTransaction" USING btree ("cardId","counter");--> statement-breakpoint
CREATE INDEX "DeviceLog_deviceTime_idx" ON "DeviceLog" USING btree ("deviceTime");--> statement-breakpoint
CREATE INDEX "Order_createdAt_idx" ON "Order" USING btree ("createdAt");--> statement-breakpoint
CREATE INDEX "OrderItem_orderId_idx" ON "OrderItem" USING btree ("orderId");