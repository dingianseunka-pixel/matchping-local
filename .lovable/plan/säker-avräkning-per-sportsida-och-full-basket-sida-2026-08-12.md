# Säker avräkning per sportsida och full Basket-sida

## Mål
- Alla avslutade bett från MMA, Tennis och Basket ska hamna i rätt sidas Vinster/Förluster, utan att blandas med andra sportsidor.
- Äldre oavräknade matcher ska inte blockeras av nyare pending-bett.
- NBA-sidan ska visas som **Basket** och omfatta Hajpers samtliga basketligor och basketmatcher.

## Konstaterat nuläge
- Databasen innehåller 69 sportsidebett vars starttid har passerat; 55 är äldre än tre timmar och 9 äldre än ett dygn.
- Bakgrundsavräkningen hämtar bara de 20 nyaste pending-raderna. När många nya bett finns får äldre avslutade matcher aldrig en ny kontroll.
- Resultatmatchningen har flera källor, men basketfallbacken styr okända basketligor mot NBA och täcker därför inte säkert exempelvis WNBA, college och internationella ligor.
- Den synliga sidan och navigationen heter fortfarande NBA trots att intern sportklassificering redan kan känna igen bredare basketdata.

## Ändringar

### 1. Gör avräkningskön rättvis och uthållig
- Ändra cron-avräkningen så att varje körning tar både nyligen passerade matcher och de äldsta kvarvarande pending-matcherna.
- Kör resultatkontroller i små grupper med isolerade fel, så att en långsam leverantör eller en svår match inte stoppar resten.
- Behåll sportsidans `bet_only`-avgränsning och sportetikett, så varje resultat fortsätter visas enbart på MMA, Tennis, Fotboll eller Basket.
- Låt klientens extra avräkning använda samma robusta resultattolkning som bakgrunden.

### 2. Bredda resultatkällorna
- Matcha avslutade matcher parallellt mot TheSportsDB och ESPN samt befintliga sportspecifika källor för MMA och tennis.
- För basket: fråga flera relevanta basketflöden (NBA, WNBA, herr- och damcollege) i stället för att skicka all basket till NBA; behåll TheSportsDB som bred internationell källa.
- Förbättra namn-, datum- och omvänd hemma/borta-matchning utan att acceptera tvetydiga resultat.
- Säkerställ att färdiga matcher med vinnarmarkering men utan traditionell målform (MMA/tennis) avräknas korrekt.

### 3. Reparera eftersläpningen
- Efter kodändringen körs den befintliga avräkningen mot redan passerade pending-rader i flera omgångar.
- Kontrollera därefter antal kvarvarande matcher per ålder och sport. Matcher utan publicerat slutresultat lämnas pending och kontrolleras igen; de ska inte gissas eller felklassas.

### 4. Byt NBA till Basket
- Byt synligt sidnamn, navigation, rubrik, metadata och hjälptexter från NBA till **Basket**.
- Behåll den interna route-adressen `/nba` och sportnyckeln `nba` för bakåtkompatibilitet med sparade länkar, cache och befintliga datarader.
- Ändra rubriken från “Alla NBA-lag” till “Alla basketlag”.

### 5. Hämta hela Hajpers basketutbud
- Använd Hajpers sportspecifika basketflöde som huvudkälla och bygg ligalistan från samtliga basketevent som flödet returnerar, inte bara från en fast lista med sökord.
- Behåll sökfrågorna som kompletterande upptäckt av ligor och utöka dem för internationell herr-, dam- och ungdomsbasket.
- Filtrera bort virtuell/e-basket men inte legitima basketligor.
- Synka om basketkatalogen och kontrollera antal aktiva matcher och unika ligor efter ändringen.

## Verifiering
- Kontrollera att gamla avslutade pending-bett minskar och att uppdaterade rader får `win`, `loss` eller `void`.
- Kontrollera att samma bett syns i dialogen på exakt rätt sportsida och inte i Mina bevakningar eller annan sport.
- Testa MMA-, tennis- och basketresultat med omvänd hemma/borta-ordning och namnvarianter.
- Kontrollera Basket-sidan på mobil: titel, navigation, ligafilter, aktiva matcher och resultatrutor.
