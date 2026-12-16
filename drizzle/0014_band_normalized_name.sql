-- A band has no stable id: it's matched across events by its normalized name.
-- Mirrors `normalizeBandName` (src/utils/normalizeBandName.ts): accents
-- stripped, lowercased, every run of non-letters/digits turned into one space,
-- trimmed. `unaccent` maps a few letters NFD can't decompose (ß -> ss, ø -> o),
-- so it matches slightly more than the JS version. IMMUTABLE (via f_unaccent)
-- so it can back the generated columns below.
CREATE OR REPLACE FUNCTION public.normalize_band_name(name text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
  SELECT btrim(regexp_replace(lower(public.f_unaccent(name)), '[^[:alnum:]]+', ' ', 'g'))
$function$;--> statement-breakpoint
ALTER TABLE "BandApplication" ADD COLUMN "normalizedName" text GENERATED ALWAYS AS (normalize_band_name("BandApplication"."bandname")) STORED;--> statement-breakpoint
ALTER TABLE "BandPlaying" ADD COLUMN "normalizedName" text GENERATED ALWAYS AS (normalize_band_name("BandPlaying"."name")) STORED;--> statement-breakpoint
CREATE INDEX "BandApplication_normalizedName_idx" ON "BandApplication" USING btree ("normalizedName");--> statement-breakpoint
CREATE INDEX "BandPlaying_normalizedName_idx" ON "BandPlaying" USING btree ("normalizedName");