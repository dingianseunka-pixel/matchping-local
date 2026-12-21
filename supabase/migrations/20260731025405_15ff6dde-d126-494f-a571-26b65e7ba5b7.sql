UPDATE public.sport_roster
SET league = subtitle, subtitle = NULL
WHERE league IN ('Hajper', 'Stake')
  AND subtitle IS NOT NULL
  AND btrim(subtitle) <> '';