# cs_productdata — Variant Fixer

Lokale webapp die de foutlog van de Cloudsuite-variantintegratie koppelt aan de PIM-export (STEP), per foutmelding uitlegt wat er mis is en een gecorrigeerd Excelbestand maakt dat terug te importeren is in PIM.

De volledige bouwspecificatie staat in [SPEC.md](SPEC.md).

## Bouwen met Claude Code

Open deze repo in Claude Code en geef als opdracht:

> Lees SPEC.md en bouw de app volgens §9: eerst parse/analyze met de tests uit §8, daarna de fix-regels en de Excel-export, daarna de UI. Vraag mij als iets in §6.2 een keuze nodig heeft.

## Starten

Vereist Node.js 20 of nieuwer.

```
npm install
npm run dev
```

Open daarna de URL die in de terminal verschijnt, upload de PIM-export (`CS_Varianten-*.csv`) en plak of upload de foutlog. Tekstbestanden uit Kladblok werken in elke codering (UTF-8, ANSI of Unicode); de app herkent dat zelf.

De foutlog mag in deze vormen: `Variant<TAB>Oorzaak`, `Variant;Oorzaak` of het Cloudsuite-formaat `1000001010;productvariant;Fout;<Variant>;<Oorzaak>;`. Bij de PIM-export worden scheidingsteken (`;`, tab, komma) en de kopregel automatisch herkend.

Overige commando's:

| Commando | Wat het doet |
|---|---|
| `npm test` | Unit tests (Vitest): parsen, detectors, fix-regels, Excel-export, performance op 150.800 rijen |
| `VF_REAL_CSV=/pad/naar/CS_Varianten-….csv npm test` | Draait ook de parse-test op een echte export |
| `npm run build` | Typecheck en build naar `dist/` |
| `npm run preview` | Serveert de build lokaal |

`dist/` is een statische site die je op een interne webserver kunt zetten. Dubbelklikken op `dist/index.html` (via `file://`) werkt niet: browsers blokkeren dan de scripts en de Web Worker. Gebruik `npm run preview` of een webserver.

## Opbouw

```
src/
  parse/     sourceCsv.ts (PIM-export), errorLog.ts (foutlog), encoding.ts (mojibake-herstel)
  analyze/   groupModels.ts (index, koppelen log ↔ bron), sharedModel.ts (D1), detectors.ts (D1–D7), items.ts
  fix/       rules.ts (correctievoorstellen), recheck.ts (controle na correctie), attributeMap.json/.ts, buildExport.ts
  ui/        Upload, Dashboard, ErrorDetail, Settings (React)
  test/      fixtures/ (nagemaakte voorbeelden) en *.test.ts
```

De businesslogica in `parse/`, `analyze/` en `fix/` heeft geen UI-afhankelijkheden.

## Keuzes bij de open punten (SPEC §6.2)

Zolang PIM-beheer de punten uit §6.2 niet heeft ingevuld, gaat de app hiervan uit. Alles is aan te passen in Instellingen of in de code:

- **Headers:** de export gebruikt exact de headers van de bron-CSV.
- **Tweede tabblad:** standaard aan (`Import` + `Wijzigingen`). Met "Wijzigingen als apart bestand" komt er een los bestand voor de wijzigingen.
- **Model leegmaken:** gebeurt met een lege cel.
- **Nieuwe Model-waarde (D1):** `<Model> (<cluster>)`, bijv. `18569 dant (custom-item)`. Bevat de export de kolommen klantnummer en Artikelnummer ERP (`att_cdprodext`), dan wordt het `<klantnummer>_<ERP>`. De app controleert dat de nieuwe waarde nog niet in de bron bestaat.
- **Extra kolommen:** worden automatisch herkend en ongewijzigd teruggeschreven. Het gaat om een kolom met `prd-`-waarden of de header "Bovenliggend"/"Parent", om "Artikelnummer ERP"/`att_cdprodext` en om "Klantnummer".

## Hoe voorstellen werken

- Voorstellen worden in vaste volgorde opgebouwd: witruimte trimmen → attribuut-keys vervangen (D5) → gedeeld Model splitsen (D1) → items zonder variantvelden (D2b) → per resulterend Model Group by gelijktrekken (D2c), één naam (D3) of ontbrekende namen invullen (D4).
- Elk voorstel bouwt voort op de vorige, behalve als die is afgewezen. Een naamvoorstel geldt daarom per nieuw Model.
- Alleen geaccepteerde voorstellen gaan in de export. "Na correctie" draait de conflictchecks opnieuw op de gecorrigeerde data.
- In localStorage staan alleen beslissingen, status per Model en instellingen, nooit productdata.

## Data

Echte PIM-exports en foutlogs horen **niet** in deze repo: `.gitignore` sluit `*.csv`, `*.xlsx`, `*.txt` en `data/` uit. De app verwerkt alles in de browser, er gaat geen data naar een server.
