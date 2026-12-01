CREATE OR REPLACE FUNCTION public.normalize_recipe_ingredient_tag(raw_elem text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  WITH cleaned AS (
    SELECT regexp_replace(
      btrim(
        regexp_replace(
          regexp_replace(
            regexp_replace(
              lower(COALESCE(raw_elem, '')),
              '\([^)]*\)', '', 'g'
            ),
            '(^|\s)(tai|ja|tai\s+vaihtoehto|vaihtoehto|maun\s+mukaan|ripaus|pieni\s+pala|muutama|pkt|prk|tkl|tl|rkl|dl|ml|l|g|kg|kpl)(\s|$)',
            ' ', 'g'
          ),
          '^[-0-9½¼¾⅓⅔.,/\s]+', '', 'g'
        )
      ),
      '\s+', ' ', 'g'
    ) AS s
  ),
  mapped AS (
    SELECT CASE
      WHEN s = '' OR length(s) <= 1 OR s ~ '^(yleinen|myllystä|hienonnettua|paloiteltuna)$' THEN NULL
      WHEN s ~ '^(tomaattipyre|tomaattipyree|tomaattipyreetä)$' THEN 'tomaattipyree'
      WHEN s ~ '^(tomaattimurska|tomaattimurskaa)$' THEN 'tomaattimurska'
      WHEN s ~ '^(kirsikkatomaatti|kirsikkatomaattia|miniluumutomaatti|miniluumutomaatteja|tomaatti|tomaattia|tomaatteja)$' THEN 'tomaatti'
      WHEN s ~ '^(juustoraaste|juustoraastetta|mozzarellajuustoraaste|juusto|juustoa)$' THEN 'juusto'
      WHEN s ~ '^(halla-juusto|halloumijuusto|halloumi)$' THEN 'halloumi'
      WHEN s ~ '^(broileri|broileria|broilerinfilee|broilerin filee|kana|kanaa)$' THEN 'kana'
      WHEN s ~ '^(kananmuna|kananmunaa|kananmunia)$' THEN 'kananmuna'
      WHEN s ~ '^(peruna|perunaa|perunoita|varhaisperuna|uuniperuna)$' THEN 'peruna'
      WHEN s ~ '^(sipuli|sipulia|sipuleita|punasipuli|salottisipuli)$' THEN 'sipuli'
      WHEN s ~ '^(valkosipuli|valkosipulia|valkosipulinkynsi|valkosipulinkynsiä|valkosipulinkynttä)$' THEN 'valkosipuli'
      WHEN s ~ '^(porkkana|porkkanaa|porkkanoita)$' THEN 'porkkana'
      WHEN s ~ '^(oliiviöljy|rypsiöljy|öljy|öljyä|rypsiöljyä|oliiviöljyä)$' THEN 'öljy'
      WHEN s ~ '^(voi|voita|sulatettua voita)$' THEN 'voi'
      WHEN s ~ '^(margariini|margariinia)$' THEN 'margariini'
      WHEN s ~ '^(suola|suolaa)$' THEN 'suola'
      WHEN s ~ '^(mustapippuri|mustapippuria|mustapippuria myllystä|pippuri)$' THEN 'mustapippuri'
      WHEN s ~ '^(vehnäjauho|vehnäjauhoja|jauho)$' THEN 'vehnäjauho'
      WHEN s ~ '^(kerma|kermaa|kuohukerma|kuohukermaa|kaurakerma|ruokakermaa)$' THEN 'kerma'
      WHEN s ~ '^(sokeri|sokeria)$' THEN 'sokeri'
      WHEN s ~ '^(vaniljasokeri|vaniljasokeria)$' THEN 'vaniljasokeri'
      WHEN s ~ '^(maito|maitoa)$' THEN 'maito'
      WHEN s ~ '^(vesi|vettä)$' THEN 'vesi'
      WHEN s ~ '^(leivinjauhe|leivinjauhetta)$' THEN 'leivinjauhe'
      WHEN s ~ '^(kaurahiutale|kaurahiutaleita)$' THEN 'kaurahiutale'
      WHEN s ~ '^(parmesaanijuusto|parmesaanijuustoa|parmesaani)$' THEN 'parmesaani'
      WHEN s ~ '^(smetana|smetanaa)$' THEN 'smetana'
      WHEN s ~ '^(chilihiutale|chilihiutaleita)$' THEN 'chilihiutale'
      WHEN s ~ '^(hunaja|hunajaa)$' THEN 'hunaja'
      WHEN s ~ '^(fetajuusto|fetajuustoa)$' THEN 'fetajuusto'
      WHEN s ~ '^(laakerinlehti|laakerinlehteä)$' THEN 'laakerinlehti'
      WHEN s ~ '^(mascarpone|mascarponejuustoa)$' THEN 'mascarpone'
      WHEN s ~ '^(inkivääri|inkivääriä|tuoretta inkivääriä)$' THEN 'inkivääri'
      WHEN s ~ '^(punainen paprika|paprika)$' THEN 'paprika'
      WHEN s ~ '^(maalahden limppu -leipäviipaletta)$' THEN 'leipä'
      WHEN s ~ '^(tuorejuusto|tuorejuustoa)$' THEN 'tuorejuusto'
      WHEN s ~ '^(ranskankerma|ranskankermaa)$' THEN 'ranskankerma'
      WHEN s ~ '^(kurkku|kurkkua|kurkkuja)$' THEN 'kurkku'
      WHEN s ~ '^(sitruuna|sitruunaa)$' THEN 'sitruuna'
      WHEN s ~ '^(appelsiini|appelsiinia)$' THEN 'appelsiini'
      WHEN s ~ '^(mansikka|mansikkaa|mansikoita)$' THEN 'mansikka'
      WHEN s ~ '^(mustikka|mustikoita)$' THEN 'mustikka'
      WHEN s ~ '^(vadelma|vadelmia)$' THEN 'vadelma'
      WHEN s ~ '^(kaakaojauhe|kaakaojauhetta)$' THEN 'kaakaojauhe'
      WHEN s ~ '^(tilli|tilliä)$' THEN 'tilli'
      WHEN s ~ '^(persilja|persiljaa)$' THEN 'persilja'
      WHEN s ~ '^(korianteri|korianteria)$' THEN 'korianteri'
      WHEN s ~ '^(basilika|basilikaa)$' THEN 'basilika'
      WHEN s ~ '^(oregano|oreganoa)$' THEN 'oregano'
      WHEN s ~ '^(timjami|timjamia)$' THEN 'timjami'
      WHEN s ~ '^(kaneli|kanelia)$' THEN 'kaneli'
      WHEN s ~ '^(chili|chiliä)$' THEN 'chili'
      WHEN s ~ '^(valkosipulijauhe|valkosipulijauhetta)$' THEN 'valkosipulijauhe'
      WHEN s ~ '^(sipulijauhe|sipulijauhetta)$' THEN 'sipulijauhe'
      WHEN s ~ '^(paprikajauhe|paprikajauhetta)$' THEN 'paprikajauhe'
      ELSE s
    END AS norm_val
    FROM cleaned
  )
  SELECT NULLIF(norm_val, '') FROM mapped;
$$;

CREATE OR REPLACE FUNCTION public.trg_normalize_recipe_ingredients()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.all_ingredients := COALESCE(
    (
      SELECT array_agg(val ORDER BY val)
      FROM (
        SELECT DISTINCT public.normalize_recipe_ingredient_tag(elem) AS val
        FROM unnest(COALESCE(NEW.all_ingredients, '{}'::text[])) AS elem
      ) sub
      WHERE val IS NOT NULL
    ),
    '{}'::text[]
  );

  NEW.hero_ingredients := COALESCE(
    (
      SELECT array_agg(val ORDER BY val)
      FROM (
        SELECT DISTINCT public.normalize_recipe_ingredient_tag(elem) AS val
        FROM unnest(COALESCE(NEW.hero_ingredients, '{}'::text[])) AS elem
      ) sub
      WHERE val IS NOT NULL
    ),
    '{}'::text[]
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS normalize_recipe_ingredients_trigger ON public.recipes;

CREATE TRIGGER normalize_recipe_ingredients_trigger
BEFORE INSERT OR UPDATE OF all_ingredients, hero_ingredients
ON public.recipes
FOR EACH ROW
EXECUTE FUNCTION public.trg_normalize_recipe_ingredients();
