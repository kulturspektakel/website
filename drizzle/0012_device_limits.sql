ALTER TABLE "CrewCard" ADD CONSTRAINT "CrewCard_serial_check" CHECK (octet_length("CrewCard"."serial") = 7);--> statement-breakpoint
ALTER TABLE "Product" ADD CONSTRAINT "Product_name_check" CHECK (octet_length("Product"."name") <= 30);--> statement-breakpoint
ALTER TABLE "Product" ADD CONSTRAINT "Product_price_check" CHECK ("Product"."price" >= 0 AND "Product"."price" <= 12000);--> statement-breakpoint
ALTER TABLE "ProductList" ADD CONSTRAINT "ProductList_name_check" CHECK (octet_length("ProductList"."name") <= 20);