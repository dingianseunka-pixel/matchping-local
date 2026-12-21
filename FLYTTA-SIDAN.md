# Flytta MatchPing till en annan leverantör

Den här mappen innehåller hela sidans källkod, alla sidor, bilder,
inställningar och databasens hela uppbyggnad (tabeller, regler och
funktioner i `supabase/migrations/`, i den ordning de ska köras).

## Det som INTE ligger i zip-filen

1. **Databasens innehåll** (konton, bevakningar, sparade matcher).
   Hämtas i Lovable: More → Database → Manage → Settings → Export data.
2. **Hemliga nycklar.** Värdena visas aldrig utanför projektets
   inställningar. Namnen finns i `.env.example`.

## Viktigt om nycklarna

- `ENCRYPTION_KEY` – bevakningar, tidszoner och notisenheter är
  krypterade med den. Utan exakt samma värde går den exporterade
  datan inte att läsa hos en ny leverantör.
- `WEB_PUSH_KEY_SEED` – nytt värde betyder att alla enheter måste
  aktivera notiser på nytt.
- `SESSION_SECRET` – nytt värde loggar bara ut sidans lösenordsspärr.
- `CRON_SECRET` – valfritt nytt värde; samma värde ska anges i det
  schemalagda anropet till `/api/public/cron/notify` (var femte minut).
- `API_SPORTS_KEY` – din egen nyckel från API-Sports.
- `FIRECRAWL_API_KEY` – skaffa en egen nyckel hos Firecrawl.
- `LOVABLE_API_KEY` och `LOVABLE_SEND_URL` – fungerar bara hos
  Lovable. E-postutskick och AI-anrop måste kopplas till en annan
  tjänst hos den nya leverantören.
- `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL`,
  `SUPABASE_PUBLISHABLE_KEY` – tas från ditt nya databasprojekt.

## Starta sidan

1. Skapa ett nytt Supabase-projekt och kör filerna i
   `supabase/migrations/` i namnordning.
2. Läs in den exporterade datan. Användarkonton behöver läggas upp
   på nytt eller flyttas separat; lösenord följer inte med i en
   vanlig dataexport.
3. Kopiera `.env.example` till `.env` och fyll i värdena.
4. `bun install` och `bun run dev` (bygge: `bun run build`).
5. Lägg upp ett schemalagt anrop var femte minut till
   `/api/public/cron/notify` med `CRON_SECRET`.

Sidans lösenordsspärr är just nu avstängd i koden
(`SITE_GATE_DISABLED` i `src/routes/__root.tsx`).
