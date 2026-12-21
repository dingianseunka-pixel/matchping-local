UPDATE public.bet_result
SET stake = NULL,
    payout = NULL,
    note = NULL,
    pick_side = NULL,
    favorite_side = NULL,
    outcome = 'pending'
WHERE enc IS NOT NULL
  AND (stake IS NOT NULL OR payout IS NOT NULL OR note IS NOT NULL
       OR pick_side IS NOT NULL OR favorite_side IS NOT NULL);