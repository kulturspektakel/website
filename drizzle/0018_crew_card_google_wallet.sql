ALTER TYPE "public"."CrewCardType" ADD VALUE 'GOOGLE_WALLET';--> statement-breakpoint
ALTER TABLE "CrewCard" DROP CONSTRAINT "CrewCard_walletAuthToken_check";--> statement-breakpoint
ALTER TABLE "CrewCard" ADD CONSTRAINT "CrewCard_walletAuthToken_check" CHECK ("CrewCard"."cardType" <> 'APPLE_WALLET' OR "CrewCard"."walletAuthToken" IS NOT NULL);