# Variant Fixer — bouwspecificatie voor Claude Code

Een lokale webapp die de dagelijkse foutlog van de Cloudsuite-variantintegratie koppelt aan de PIM-export (STEP), per fout uitlegt wat er mis is en een Excelbestand maakt met gecorrigeerde PIM-data, klaar om terug te importeren.

## 1. Doel en scope

**Wel:**
- Twee bestanden uploaden: de PIM-export (`CS_Varianten-*.csv`) en de foutlog.
- Dashboard met alle foutmeldingen, filterbaar en doorzoekbaar.
- Per foutmelding: analyse (wat is er mis, welke items, waarom) en een voorstel voor correctie dat de gebruiker kan aanpassen.
- Per foutmelding een Excel-download met gecorrigeerde PIM-rijen. Die bevat alle items met dezelfde Model-waarde, ook als dat verschillende producten zijn.
- Een bulk-download van alle geaccepteerde correcties in één bestand.

**Niet:**
- Geen koppeling met STEP (alleen bestanden in en uit). Uitzondering (later toegevoegd): één gecorrigeerde variant kan op verzoek naar de Cloudsuite Product Variant API worden gestuurd, zie README "Naar Cloudsuite sturen".
- Geen correcties voor fouten die niet in PIM-data zitten (integratie, productfeed). Die worden wel uitgelegd en gemarkeerd.

## 2. Techniek

- **Eén statische webapp, volledig in de browser.** Geen server, de data verlaat de pc niet.
- Vite + React + TypeScript, met:
  - `papaparse` voor de CSV (±150.000 rijen, ±15 MB; parse in een Web Worker zodat de UI niet bevriest),
  - `xlsx` (SheetJS) voor het maken van Excelbestanden,
  - een simpele tabelcomponent (bijv. TanStack Table) met virtualisatie voor grote lijsten.
- Build naar één map (`dist/`) die lokaal te openen of op een interne server te hosten is.
- De businesslogica (parsen, analyseren, corrigeren) staat in pure TypeScript-modules **zonder UI-afhankelijkheden**, met unit tests (Vitest). De UI roept alleen die modules aan.

Mappenstructuur (voorstel):
```
src/
  parse/      sourceCsv.ts, errorLog.ts
  analyze/    groupModels.ts, detectors.ts, sharedModel.ts
  fix/        rules.ts, attributeMap.ts, buildExport.ts
  ui/         Upload.tsx, Dashboard.tsx, ErrorDetail.tsx, ...
  test/       fixtures/, *.test.ts
```

## 3. Invoer

### 3.1 Bronbestand (PIM-export)
- CSV, scheidingsteken `;`, UTF-8, alle velden tussen `"`.
- Kolommen (exacte headers, **niet hernoemen**, want de export moet dezelfde headers terugschrijven):

| Header | Betekenis | Waarden |
|---|---|---|
| `<ID>` | STEP-node-ID = productkey in Cloudsuite | `item-…`, `custom-item-…` (klantspecifiek), `sam-item-…` |
| `Geblokkeerd` | | `TRUE`/`FALSE` |
| `Inactief` | | `TRUE`/`FALSE` |
| `Model` | variant-key; items met dezelfde waarde worden gebundeld | tekst, kan leeg zijn |
| `Cloudsuite Variant Active` | | `Ja`/`Nee`/leeg |
| `Cloudsuite Variant Attributen` | attribute-keys, gescheiden door `;` | bijv. `att_cdstandeenhd`, `ETIM_EF000007;att_cdstandeenhd` |
| `Cloudsuite Variant Filters` | | `Ja`/`Nee`/leeg |
| `Cloudsuite Variant Group by` | | `group_by_variant`/`group_by_attributes`/leeg |
| `Cloudsuite Variant Naam` | | tekst/leeg |
| `Cloudsuite Variant Unique Search` | | `Ja`/`Nee`/leeg |
| `Huidige Artikelprijs Verkoop` | | bijv. `34.22000 €`. Wordt genegeerd: niet getoond en niet geëxporteerd. |

- **Alles als tekst inlezen** (geen type-inferentie). Model-waarden als `06231` moeten hun voorloopnul houden.
- Waarden kunnen witruimte of regeleinden bevatten (bijv. `att_TapeBreedte\n`). Bewaar de ruwe waarde en werk daarnaast met een getrimde versie. Signaleer dit als datafout.
- De app moet extra kolommen tolereren en bewaren. Gewenste toekomstige kolommen: bovenliggend product-ID (`prd-…`), Artikelnummer ERP (`att_cdprodext`), klantnummer. Zie §6.1.

### 3.2 Foutlog
- Plakken in een tekstveld of uploaden als `.txt`/`.csv`/`.xlsx`.
- Formaat: per regel `Variant<TAB>Oorzaak`, met een optionele headerregel `Variant	Oorzaak`. De oorzaak is JSON.
- Voorbeelden:
```
25082-771	{"attributes":[{"key":["Attribute with key=att_cdatandeenhd not found (for origin wiltec)."]}]}
10082	{"group_by":["\"['group_by_attributes', 'group_by_variant']\" is not a valid choice."]}
10131	{"name":["Not a valid string."],"overrule_product_name":["Must be a valid boolean."],"group_by":["..."]}
22550	{"products":[["Product with key=item-2872924 not found (for origin wiltec)."],["..."],{},["..."]]}
```
- Parsen per veld in de JSON:
  - `group_by`: haal de lijst met waarden uit de string (`['a', 'b']`).
  - `name`, `overrule_product_name`: alleen aanwezigheid.
  - `attributes`: array met per positie `{}` (ok) of `{"key":[msg]}`. Haal de key uit `Attribute with key=(.+) not found`.
  - `products`: array met per positie `{}` (ok) of `[msg]`. Haal de key uit `Product with key=(.+) not found`. Bewaar ook het aantal posities (= aantal meegestuurde producten).
  - Onbekende velden: tonen als "Onbekende fout" met de ruwe JSON.
- **Encoding herstellen:** de log bevat mojibake (`Ã˜125` = `Ø125`, `BOAÂ®` = `BOA®`, `125Âµm` = `125µm`). Probeer `latin1 → utf8` opnieuw te decoderen als de string `Ã` of `Â` bevat.

### 3.3 Koppelen log ↔ bron
Zoek de Model-rijen in deze volgorde:
1. exacte match op `Model`;
2. match na voorloopnullen strippen van de bron (`06231` ↔ `6231`). Markeer dit als **integratiefout: Model wordt als getal behandeld**;
3. hoofdletterongevoelige match (alleen ter info: in Cloudsuite zijn `Quickmask dispenser` en `Quickmask Dispenser` verschillende keys);
4. geen match: "Model niet in export (export is ouder dan de log?)".

## 4. Analyse per foutmelding (detectors)

Elke detector geeft terug: `type`, `ernst`, `uitleg` (Nederlandse tekst voor de gebruiker), `actieBij` (`PIM-data` | `Integratie` | `Cloudsuite` | `Productfeed` | `Controleren`), betrokken item-ID's en optioneel een `fixProposal`.

Bekend gedrag van de integratie (afgeleid uit de data; bij elke check zo vermelden):
- De integratie bundelt **alle** rijen met dezelfde Model-waarde, ook items zonder variantvelden, met Active = Nee, geblokkeerd of inactief.
- Verschillen veldwaarden binnen een Model, dan stuurt de integratie een lijst of null in plaats van één waarde, en keurt Cloudsuite de hele call af.
- Een lege `Group by` lijkt als `group_by_attributes` te worden meegestuurd.
- Een lege `Naam` wordt vervangen door de Model-waarde.
- `overrule_product_name` = TRUE bij group_by_variant met naam, FALSE bij group_by_attributes of lege naam. Verschilt dat binnen het Model, of is de naam ongeldig, dan is de overrule ongeldig.

### D1 Gedeeld Model (hoogste prioriteit, altijd eerst checken)
Eén Model-waarde gebruikt door meerdere producten. Dit veroorzaakt veel Group_by- en naamfouten.
- **Zeker:** de rijen hebben meerdere ID-prefixen (`item-` + `custom-item-`, `item-` + `sam-item-`). Voorbeeld: `18569 dant` = 29× `item-` (group_by_variant) + 29× `custom-item-` (group_by_attributes).
- **Zeker** (zodra de kolom bestaat): meerdere bovenliggende product-ID's.
- **Waarschijnlijk:** de rijen vallen uiteen in clusters met een verschillende combinatie (`Group by`, `Attributen`). Voorbeeld: `10082` = 9× (group_by_variant, att_cdstandeenhd) + 8× (group_by_attributes, ETIM_EF000007).
- Toon de clusters naast elkaar in de detailweergave.
- Actie bij: PIM-data.

### D2 Group_by-conflict (`group_by` in de log)
- Toon de verdeling van `Cloudsuite Variant Group by` binnen het Model (inclusief leeg).
- Sub-oorzaak a: gedeeld Model (D1). Dan geldt de oplossing van D1.
- Sub-oorzaak b: items met lege variantvelden (Active/Attributen/Group by allemaal leeg) in het Model. Dat zijn waarschijnlijk items die geen variant horen te zijn.
- Sub-oorzaak c: echt inconsistente invoer.

### D3 Naamconflict (`name` in de log)
- Bereken per rij de effectieve naam: `Naam` of, als die leeg is, `Model`. Meer dan één unieke effectieve naam = conflict.
- Let op verschillen in alleen hoofdletters of spaties (`Deltec Quickmask Indoor` / `indoor`). Benoem die apart.
- Is de naam overal gelijk, dan is het conflict niet verklaarbaar met deze export: actie bij "Controleren".

### D4 Overrule-conflict (`overrule_product_name` in de log)
- Komt het samen met D3, dan volgt het daaruit en is er geen aparte actie.
- Anders: bereken de overrule per rij met de regels hierboven en toon de mix (meestal een deel van de items zonder naam).

### D5 Attribuut niet gevonden (`attributes` in de log)
- Vergelijk de key met een **configureerbare mapping** (`attributeMap.json`, in de UI te bewerken en op te slaan in localStorage). Startinhoud:
```json
{
  "att_cdatandeenhd": {"fix": "att_cdstandeenhd", "reden": "Typfout"},
  "cd_attstandeenhd": {"fix": "att_cdstandeenhd", "reden": "Typfout"},
  "cd_standeenhd":    {"fix": "att_cdstandeenhd", "reden": "Typfout"},
  "att_standeenhd":   {"fix": "att_cdstandeenhd", "reden": "Typfout"},
  "Att_Inhoud":       {"fix": "att_Inhoud", "reden": "Hoofdletter; att_Inhoud werkt bij andere modellen"},
  "Att_ETIM_EF000880":{"fix": "ETIM_EF000880", "reden": "Onjuist prefix"},
  "Att_ETIM_EF000008":{"fix": "ETIM_EF000008", "reden": "Onjuist prefix (eerst verifiëren in Cloudsuite)"},
  "att_Breedte":      {"fix": null, "reden": "Bestaat niet in Cloudsuite: aanmaken of att_TapeBreedte gebruiken", "actieBij": "Cloudsuite"},
  "att_Diameter":     {"fix": null, "reden": "Bestaat niet in Cloudsuite", "actieBij": "Cloudsuite"},
  "att_diameter":     {"fix": null, "reden": "Bestaat niet in Cloudsuite", "actieBij": "Cloudsuite"},
  "att_Rollbreedte":  {"fix": null, "reden": "Bestaat niet in Cloudsuite", "actieBij": "Cloudsuite"}
}
```
- Onbekende key zonder mapping: zoek de meest gelijkende key (Levenshtein ≤ 2 of alleen een verschil in hoofdletters) uit de keys die in de bron in Models **zonder** fout in de log voorkomen. Toon die als suggestie.
- "Werkende keys" = keys die voorkomen in Models die niet in de foutlog staan. Toon dat als lijst in een instellingenscherm.

### D6 Product niet gevonden (`products` in de log)
- Per ontbrekende key: staat hij in de bron? Wat zijn Geblokkeerd, Inactief en Active?
- Classificeer per Model:
  - ontbrekende items geblokkeerd/inactief/Active ≠ Ja → **Integratie**: hoort niet meegestuurd te worden;
  - ontbrekende items hebben allemaal een hoger ID-nummer dan de gevonden items → **Productfeed**: nieuwe items nog niet aangemaakt;
  - geen enkel item van het Model bestaat in Cloudsuite (vaak `custom-item`) → **Productfeed**: dit assortiment gaat niet naar Cloudsuite;
  - key staat niet in de bron → export is ouder dan de log.
- Geen automatische PIM-correctie. Wel een download "Te controleren productkeys" (lijst met keys en status).

### D7 Overige signalen (altijd tonen in de detailweergave)
- Geen enkel item heeft `Cloudsuite Variant Active = Ja`, maar de variant werd toch verstuurd → Integratie.
- Voorloopnul verdwenen (§3.3) → Integratie.
- Speciale tekens in de Model-waarde (`|`, `Ø`, `®`, `µ`, spaties aan begin of eind) → waarschuwing: de Model-waarde komt als key in de URL terecht.
- Witruimte of regeleinden in veldwaarden.

## 5. Correctievoorstellen (fix-regels)

Elke regel levert een lijst `{id, kolom, oud, nieuw, reden}`. De gebruiker ziet de voorstellen in de detailweergave en kan per voorstel **accepteren, aanpassen of afwijzen**. Alleen geaccepteerde wijzigingen gaan in de export.

| Fout | Voorstel |
|---|---|
| D1 gedeeld Model | Het grootste cluster (of de `item-`-rijen) houdt het Model. Elk ander cluster krijgt een **nieuwe Model-waarde**, voorlopig `<Model> (<cluster-label>)`, door de gebruiker aan te passen. Met de kolommen uit §6.1: `<klantnummer>_<Artikelnummer ERP>` (zoals bestaande klantvarianten, bijv. `007453_8.2PSB28024_003`). Controleer dat de nieuwe waarde nog niet bestaat in de bron. |
| D2 b items zonder variantvelden | Keuze in de UI: (1) Model leegmaken voor die items, of (2) variantvelden overnemen van de meerderheid. Standaard: (1). |
| D2 c inconsistent | `Group by` voor alle rijen = meest voorkomende niet-lege waarde. |
| D3 naam | Voor alle rijen dezelfde naam: het gemeenschappelijke woordprefix van de namen (minimaal 2 woorden), anders de meest voorkomende naam. Bijv. `Univet veiligheidsbril op sterkte 571 +1,5 helder` en `… +2,0 helder` → `Univet veiligheidsbril op sterkte 571`. |
| D4 overrule | Geen eigen veld in PIM. Wordt opgelost door D3, of door de naam op alle rijen te vullen (zelfde waarde). |
| D5 attribuut | Vervang de key in `Cloudsuite Variant Attributen` volgens de mapping; de overige keys in de cel blijven staan. Ook witruimte en regeleinden trimmen. |
| D6, D7 | Geen PIM-correctie; alleen uitleg en lijst. |

Regels:
- Na het toepassen van de voorstellen draait de app de detectors **opnieuw op de gecorrigeerde data** en toont per Model "na correctie: geen conflict meer" of de resterende fouten.
- Geen wijzigingen buiten de rijen van het betreffende Model, met één uitzondering: bij een nieuwe Model-waarde (D1) wordt gecontroleerd dat die nergens anders bestaat.

## 6. Export naar Excel (PIM-import)

### 6.1 Per foutmelding en bulk
- Bestand: `PIM-import_<Model>_<yyyy-mm-dd>.xlsx` (per fout) of `PIM-import_bulk_<yyyy-mm-dd>.xlsx`. Vervang tekens die niet in een bestandsnaam mogen door `_`.
- **Tabblad 1 `Import`:** precies dezelfde headers en kolomvolgorde als de bron-CSV. Alle rijen van het betreffende Model (inclusief alle items die die Model-waarde delen), met de geaccepteerde wijzigingen verwerkt. Alle cellen als tekst (`t: 's'`), zodat `06231` en `TRUE` niet worden omgezet.
- **Tabblad 2 `Wijzigingen`:** `ID | Kolom | Oud | Nieuw | Reden | Foutmelding`. Ter controle; niet importeren.
- Optie in de instellingen: "alleen gewijzigde kolommen exporteren" (`<ID>` + gewijzigde kolommen) en "Wijzigingen als apart bestand", voor het geval de STEP-importconfiguratie geen tweede tabblad of geen ongewijzigde kolommen accepteert.
- Optioneel ook als CSV met `;` en UTF-8 met BOM, gelijk aan het bronformaat.

### 6.2 Open punten importformaat (in te vullen door Kevin / PIM-beheer)
- [ ] Accepteert de STEP-importconfiguratie exact de exportheaders (`<ID>`, `Cloudsuite Variant Naam`, …)? Of zijn attribuut-ID's nodig?
- [ ] Mag het bestand een tweede tabblad hebben?
- [ ] Hoe maak je een Model-waarde leeg via import (lege cel, of een speciale waarde)?
- [ ] Gewenste conventie voor een nieuwe Model-waarde van klantspecifieke producten.
- [ ] Extra kolommen in de export toevoegen: bovenliggend product-ID (`prd-…`), Artikelnummer ERP, klantnummer.

## 7. Schermen

1. **Upload:** twee dropzones (bron-CSV, foutlog), parse-voortgang, samenvatting (aantal rijen, aantal Models, aantal fouten, aantal gekoppeld/niet gekoppeld, datum van de exportbestandsnaam).
2. **Dashboard:**
   - KPI-tegels: totaal aantal foutmeldingen, per foutsoort (Group_by, Naam, Overrule, Attribuut, Producten), per "Actie bij", aantal gedeelde Models.
   - Tabel: Variant (Model) | Foutsoort(en) | Actie bij | Gedeeld Model? | # items | # ontbrekende producten | Status (open/voorstel geaccepteerd/geëxporteerd).
   - Filters op foutsoort, Actie bij en status; zoeken op Model of item-ID; sorteren.
   - Knoppen: "Alle geaccepteerde correcties exporteren", "Analyse exporteren" (hele tabel naar Excel).
3. **Detail** (paneel of pagina na klik):
   - Bovenaan in gewone taal: wat er mis is, waarom, bij wie de actie ligt.
   - Ruwe foutmelding (ingeklapt).
   - Itemtabel van het Model: ID, prefix, Model, Geblokkeerd, Inactief, Active, Group by, Naam, Attributen (prijs bewust weggelaten: prijzen blijven buiten beschouwing). Afwijkende waarden gemarkeerd; clusters (D1) als groepen met een kleur.
   - Bij D6: ontbrekende keys gemarkeerd, met hun status.
   - Correctievoorstellen: tabel oud → nieuw met accepteren/aanpassen/afwijzen en de resultaatcheck "na correctie".
   - Knop "Download PIM-importbestand" (uitgeschakeld zonder geaccepteerde wijzigingen) en "Download te controleren productkeys" (bij D6).
4. **Instellingen:** attribuut-mapping bewerken, lijst met werkende keys, exportopties (§6.1).

Taal van de UI: Nederlands. Status en instellingen bewaren in localStorage (geen productdata opslaan, alleen status per Model en instellingen).

## 8. Testgevallen (fixtures, verwachte uitkomst)

Maak kleine fixture-bestanden (bron-CSV-fragment + logregel) en test:

| Model | Verwacht |
|---|---|
| `18569 dant` | D1 zeker (item + custom-item); D2a; voorstel: custom-item-rijen krijgen een nieuw Model. Na correctie geen Group_by-conflict. |
| `10082` | D1 waarschijnlijk: 2 clusters (variant + att_cdstandeenhd / attributes + ETIM_EF000007). |
| `10539` | D2b: 1 item met lege variantvelden; voorstel: Model leegmaken. |
| `6231` (log) ↔ `06231` (bron) | Match via voorloopnul; D7 integratiefout. |
| `Norton Ice 80mm` | D4 zonder D3: 2 van de 3 items zonder naam; voorstel: naam `Norton Ice 80mm` op alle items. |
| `571` | D3; voorstel naam `Univet veiligheidsbril op sterkte 571`. |
| `Wiltec Mengbeker` | D5: `Att_Inhoud;att_cdstandeenhd` → `att_Inhoud;att_cdstandeenhd`. |
| `25082-771` | D5 typfout `att_cdatandeenhd` → `att_cdstandeenhd`; óók D1 waarschijnlijk (3 attribuutsets). |
| `Dermatril 740` | D7: geen item Active = Ja; D3. |
| `Tackler Long Women` | D6: ontbrekende items allemaal nieuwer → Productfeed. |
| `025934_7.1W12133010` | D6: geen enkel item bestaat in Cloudsuite, items geblokkeerd/inactief. |
| `3M 982 CubitronII fiber Ã˜125` (log) | Encoding hersteld naar `Ø125` en gematcht. |
| `Maskeertape Gold` | D7: attribuutwaarde met regeleinde (`att_TapeBreedte\n`); trimvoorstel. |

Verder: een parse-test op de volledige echte CSV (150.800 rijen), die binnen enkele seconden klaar moet zijn.

## 9. Werkwijze voor Claude Code

1. Eerst `parse/` en `analyze/` met tests (§8). Pas daarna de UI.
2. Daarna `fix/` en de export; open een gegenereerd xlsx-bestand in een test en controleer de headers en tekstcellen.
3. Daarna de UI-schermen in de volgorde van §7.
4. Hulp-scripts of README: hoe je de app start (`npm install`, `npm run dev`) en bouwt (`npm run build`).
5. Gebruik geen echte klantdata in de repository: fixtures zijn ingekorte, nagemaakte voorbeelden.
