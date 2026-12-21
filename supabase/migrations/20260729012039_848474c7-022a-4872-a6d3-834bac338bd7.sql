
ALTER TABLE public.watchlist REPLICA IDENTITY FULL;
ALTER TABLE public.bet_result REPLICA IDENTITY FULL;
ALTER PUBLICATION supabase_realtime ADD TABLE public.watchlist;
ALTER PUBLICATION supabase_realtime ADD TABLE public.bet_result;
