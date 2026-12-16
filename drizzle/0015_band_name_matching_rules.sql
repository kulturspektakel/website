-- Looser band matching, from a review of the real names: apostrophes are
-- deleted rather than split on ("Ghost's" = "Ghosts", "Mo´fazz" = "Mofazz"),
-- the connecting words and/und/n are dropped ("Days n´ Decades" = "Days and
-- Decades", "Moltke&Mörike" = "Moltke und Mörike") and spaces are removed
-- ("RustyRoadRunners" = "Rusty Road Runners"). A name made only of connecting
-- words keeps them rather than becoming ''.
CREATE OR REPLACE FUNCTION public.normalize_band_name(name text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE STRICT
AS $function$
  SELECT coalesce(
    nullif(replace(regexp_replace(' ' || words || ' ', ' (and|und|n)(?= )', '', 'g'), ' ', ''), ''),
    replace(words, ' ', '')
  )
  FROM (
    SELECT btrim(regexp_replace(
      lower(public.f_unaccent(regexp_replace(name, '[''’‘´`ʼ]', '', 'g'))),
      '[^[:alnum:]]+', ' ', 'g'
    )) AS words
  ) AS normalized
$function$;--> statement-breakpoint
-- Replacing the function doesn't touch stored values: setting the (unchanged)
-- expression recomputes every row and rebuilds the indexes.
ALTER TABLE "BandApplication" ALTER COLUMN "normalizedName" SET EXPRESSION AS (normalize_band_name("bandname"));--> statement-breakpoint
ALTER TABLE "BandPlaying" ALTER COLUMN "normalizedName" SET EXPRESSION AS (normalize_band_name("name"));
