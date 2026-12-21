-- Rensa katalograder där matchnamnet och starttiden kommer från olika matcher
UPDATE public.sport_roster r
SET next_event_at = NULL, next_event_name = NULL
WHERE r.next_event_name IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.sport_roster o
    WHERE o.next_event_name = r.next_event_name
      AND o.next_event_at IS NOT NULL
      AND r.next_event_at IS NOT NULL
      AND abs(extract(epoch from (o.next_event_at - r.next_event_at))) > 3600
  );