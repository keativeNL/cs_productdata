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

## Naar Cloudsuite sturen

In het foutdetail staat onderaan **Naar Cloudsuite sturen**. Daar maakt de app per (gecorrigeerd) Model de body voor
`PUT /api/origin/{origin}/productvariant/{key}/` en stuurt die na bevestiging naar Cloudsuite. Een PUT maakt de variant
aan als hij nog niet bestaat.

Hoe de body wordt gevuld:

| API-veld | Bron |
|---|---|
| `key` | Model (na correctie; na een split één call per nieuw Model) |
| `name` | Cloudsuite Variant Naam, leeg → Model (meest voorkomende waarde) |
| `active` | `true` |
| `filter` | Filters `Ja` → `true`, `Nee` → `false`; bij `Nee` mét attributen weggelaten (Cloudsuite zet hem dan op `true`) |
| `overrule_product_name` | `true` bij `group_by_variant` met een naam, anders `false` |
| `group_by` | Group by, leeg → `group_by_attributes` |
| `products` | `<ID>` van items met Active = Ja, niet geblokkeerd, niet inactief, en niet als ontbrekend in de foutlog; volgorde van de export |
| `attributes` | Attributen in volgorde (`sequence` 0, 1, …); `unique_search` = Unique Search `Ja` op alle attributen |
| `origin` | altijd de ingestelde origin (standaard `wiltec`) |

De body is voor versturen aan te passen en wordt eerst gecontroleerd. Het antwoord van Cloudsuite komt in beeld. Per
variant onthoudt de browser alleen wanneer hij naar welke omgeving ging en de HTTP-status.

De app stuurt alleen naar **productie**, via n8n. Knop: **⚡Naar Cloudsuite productie sturen**.

Route: browser → n8n-webhook (standaard `https://wiltecgroep.app.n8n.cloud/webhook/cloudsuite-varianten-productie`)
→ Cloudsuite. Er zit geen Netlify Function tussen: de Netlify-teamlogin laat geen POST/PUT naar een function door.
n8n controleert zelf de login; de Cloudsuite-sleutel staat alleen in n8n.

Instellen:

1. **n8n, Webhook-node**
   - *Authentication*: Header Auth, Basic Auth of JWT.
   - *Options → Allowed Origins (CORS)*: `https://variant-fixer.netlify.app`. Zonder dit blokkeert de browser het antwoord.
   - Workflow op **Active**; gebruik de Production URL (`/webhook/…`, niet `/webhook-test/…`).
2. **App, Instellingen → Cloudsuite via n8n**: webhook-URL, headernaam en waarde.
   - Header Auth: *Name* en *Value* uit de credential.
   - Basic Auth: `Authorization` en `Basic ` + base64 van `gebruiker:wachtwoord`.
   - JWT: `Authorization` en `Bearer <token>`.

   Deze gegevens staan alleen in de localStorage van die browser, per computer opnieuw invullen. Iedereen die de app in
   die browser gebruikt, kan ermee versturen.

Wat er verstuurd wordt: een `POST` met als body precies de JSON uit het tekstvak (de Cloudsuite-body met `key`, `name`,
`products`, `attributes`, `origin`, …). Antwoordt de workflow met `{ "status": <HTTP-status van Cloudsuite>,
"response": <antwoord van Cloudsuite> }`, dan toont de app of Cloudsuite het accepteerde; anders alleen dat n8n het
bericht ontving. Voorbeeldworkflow: `n8n/variant-fixer-workflow.json` (Webhook → HTTP Request PUT → Respond to Webhook).

Let op: pas ook de PIM aan via de export, anders zet de volgende integratierun de oude waarden terug.

## Status per Model

`open` → `voorstel geaccepteerd` → `geëxporteerd` gaan automatisch. **Aangepast in PIM** zet je zelf met de knop
rechtsboven in het foutdetail (nog een keer klikken haalt de markering weg); die status gaat voor de andere. Filteren
kan op het dashboard. De status staat alleen in deze browser.

## Prijzen

De kolom `Huidige Artikelprijs Verkoop` wordt genegeerd: de app toont hem niet en laat hem weg uit de PIM-export, zodat een import nooit prijzen kan wijzigen.

## Data

Echte PIM-exports en foutlogs horen **niet** in deze repo: `.gitignore` sluit `*.csv`, `*.xlsx`, `*.txt` en `data/` uit. De app verwerkt alles in de browser, er gaat geen data naar een server.
