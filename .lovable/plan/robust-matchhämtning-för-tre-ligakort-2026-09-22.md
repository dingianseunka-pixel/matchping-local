# Robust matchhämtning för tre ligakort

## Mål
Saudi Pro League, MLB och German Bundesliga ska hitta kommande matcher stabilt efter omladdning, även när en enskild källa är blockerad eller tom.

## Ändringar
- Flytta in de svenska spelsidorna i den parallella huvudhämtningen i stället för att endast använda dem som en sen reserv.
- Välj relevanta sportsidor per ligakort och komplettera de svenska spelbolagens adresser med baseball där den finns, så MLB faktiskt genomsöks.
- Förstärk ligamatchningen för svenska/engelska namnvarianter för Saudi Pro League, MLB och Bundesliga utan att blanda ihop andra länder eller sporter.
- Låt ett lyckat svar från vilken källa som helst sparas som senast verifierade schema; tomma eller blockerade svar får inte radera befintliga matcher.
- Lägg till tester för de tre ligorna och kontrollera att filtrering, sammanslagning och återanvändning av matcher fungerar.

## Kontroll
- Kör berörda automatiska tester och typkontroll.
- Verifiera att de tre ligorna returnerar framtida matcher när minst en svensk eller befintlig källa har data.
