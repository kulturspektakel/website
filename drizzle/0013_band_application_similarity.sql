CREATE TABLE "BandApplicationSimilarity" (
	"applicationId" uuid NOT NULL,
	"otherId" uuid NOT NULL,
	"artist" real NOT NULL,
	"style" real NOT NULL,
	"computedAt" timestamp with time zone DEFAULT CURRENT_TIMESTAMP(3) NOT NULL,
	CONSTRAINT "BandApplicationSimilarity_pkey" PRIMARY KEY("applicationId","otherId"),
	CONSTRAINT "BandApplicationSimilarity_check" CHECK ("BandApplicationSimilarity"."applicationId" <> "BandApplicationSimilarity"."otherId")
);
--> statement-breakpoint
ALTER TABLE "BandApplicationSimilarity" ADD CONSTRAINT "BandApplicationSimilarity_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "public"."BandApplication"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "BandApplicationSimilarity" ADD CONSTRAINT "BandApplicationSimilarity_otherId_fkey" FOREIGN KEY ("otherId") REFERENCES "public"."BandApplication"("id") ON DELETE cascade ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "BandApplicationSimilarity_otherId_idx" ON "BandApplicationSimilarity" USING btree ("otherId");--> statement-breakpoint
CREATE INDEX "BandApplicationSimilarity_applicationId_artist_idx" ON "BandApplicationSimilarity" USING btree ("applicationId","artist" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "BandApplicationSimilarity_applicationId_style_idx" ON "BandApplicationSimilarity" USING btree ("applicationId","style" DESC NULLS FIRST);