# Lila Instagram-ring på knappen

## Kort om vad som är tekniskt möjligt

Att du är inloggad på Instagram i din telefon hjälper tyvärr inte appen: webbläsaren tillåter inte att den här sidan läser av din Instagram-session (det är olika domäner). Instagram har heller inget öppet API som talar om ifall ett konto har en oläst story.

Det som däremot går att göra bra: appen försöker själv hämta publik story-info för kontot, och när det inte går faller den tillbaka på en manuell/automatisk markering. Resultatet blir samma upplevelse i praktiken — knappen lyser lila när det finns något nytt, och slocknar när du varit inne.

## Så här ska det fungera

1. **Lila ring** runt Instagram-knappen när kontot bedöms ha något nytt sedan du sist öppnade det.
2. **Släcks automatiskt** när du klickar på knappen och öppnar kontot (tidsstämpel "senast öppnad" sparas per konto, precis som blockeringen idag).
3. **Tänds igen** när något nytt upptäcks:
   - I första hand via en serverkontroll som försöker läsa publik story-/inläggsinfo för handtaget (cachas några minuter per konto, körs bara för konton som syns på skärmen).
   - Om Instagram blockerar den kontrollen: knappen tänds igen automatiskt när det gått mer än 24 timmar sedan du sist öppnade kontot.
4. **Manuell styrning**: dubbeltryck på knappen släcker/tänder ringen direkt, om du vill nolla den utan att öppna kontot.
5. Blockerade knappar (långtryck-funktionen) lyser aldrig lila.

## Teknisk del

- `src/components/long-press-instagram.tsx`: ny lila ring (animerad gradient-kant), state `hasNew`, `localStorage`-nycklar `mp:ig-seen:{handleKey}` (tidsstämpel) och `mp:ig-new:{handleKey}`. Dubbeltryck-hantering läggs bredvid befintlig långtrycks-logik utan att störa den.
- Ny serverfunktion `src/lib/instagram-activity.functions.ts` + `instagram-activity.server.ts`: tar handtag/namn, återanvänder befintlig handtagsupplösning, hämtar publik profil via samma spegel-/proxy-strategi som `instagram.server.ts` och returnerar `{ lastActivityAt | null, hasStory | null }`. Okänt resultat = `null`, då används 24h-regeln.
- Cache i befintlig tabell-stil: hashad nyckel (samma salt-metod som `hashCacheKey`) i en liten cache-tabell med kort TTL (~10 min), så inga kontonamn hamnar i klartext i databasen.
- Anropen batchas/förskjuts så att många kort på en sida inte gör hundratals förfrågningar.
