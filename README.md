# cs_productdata — Variant Fixer

Lokale webapp die de foutlog van de Cloudsuite-variantintegratie koppelt aan de PIM-export (STEP), per foutmelding uitlegt wat er mis is en een gecorrigeerd Excelbestand maakt dat terug te importeren is in PIM.

De volledige bouwspecificatie staat in [SPEC.md](SPEC.md).

## Bouwen met Claude Code

Open deze repo in Claude Code en geef als opdracht:

> Lees SPEC.md en bouw de app volgens §9: eerst parse/analyze met de tests uit §8, daarna de fix-regels en de Excel-export, daarna de UI. Vraag mij als iets in §6.2 een keuze nodig heeft.

## Starten (zodra de app gebouwd is)

```
npm install
npm run dev
```

Open daarna de URL die in de terminal verschijnt, upload de PIM-export (`CS_Varianten-*.csv`) en plak of upload de foutlog.

## Data

Echte PIM-exports en foutlogs horen **niet** in deze repo: `.gitignore` sluit `*.csv`, `*.xlsx`, `*.txt` en `data/` uit. De app verwerkt alles in de browser, er gaat geen data naar een server.
