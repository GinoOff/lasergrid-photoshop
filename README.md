# LaserGrid per Photoshop

Pannello UXP per Adobe Photoshop con 28 griglie di layout e 55 formati di artboard, in anteprima diretta sul documento. Riproduce le funzioni di [Gridlaser](https://gridlaser.gumroad.com/l/gridlaser), che esiste solo per Illustrator. È un progetto indipendente: codice, nome e grafica sono originali e non c'è alcun legame con Gridlaser Studio.

![Il pannello con tre artboard](docs/preview.png)

*Immagine presa dall'anteprima nel browser (`npm run preview`), non da Photoshop.*

> **Stato (1.0.2):** l'elenco delle griglie funziona in Photoshop, ma cliccando una griglia Photoshop si chiude. La causa non è ancora nota: la 1.0.2 serve a individuarla e toglie alcuni comandi sospetti. I test automatici usano un Photoshop simulato e non riproducono il problema.

## Installazione

Serve Photoshop 24.2 (febbraio 2023) o successivo, su Windows o macOS.

1. Scarica [`dist/LaserGrid.ccx`](dist/LaserGrid.ccx) e fai doppio clic: lo installa l'app Creative Cloud, che avvisa che il plugin non viene dal Marketplace.
2. In Photoshop apri **Plugin › LaserGrid › LaserGrid**.

In alternativa, con [UXP Developer Tool](https://developer.adobe.com/photoshop/uxp/2022/guides/devtool/): **Add Plugin**, scegli `plugin/manifest.json`, poi **Load**.

Dopo l'installazione apri il menu del pannello e scegli **Run Self-Test**: in un documento temporaneo prova tutte le griglie e le altre funzioni, poi mostra un resoconto da copiare.

### Se Photoshop si chiude

Il plugin annota su disco ogni passo prima di eseguirlo. Riapri Photoshop e il pannello: un avviso giallo indica gli ultimi passi, e **Details** mostra l'elenco completo. Se l'avviso non compare, lo stesso elenco è nel menu del pannello, alla voce **Show Last Session**.

## Uso

**Grids.** Seleziona un artboard, o un livello al suo interno, e clicca una griglia. I campi aggiornano subito il disegno. Frecce su e giù cambiano il valore, con Maiusc di dieci in dieci. L'icona della catena separa i due margini o i due gutter.

- **Add second grid**: due griglie sullo stesso artboard, gestite separatamente.
- **Copy / Paste**: porta una griglia su un altro artboard.
- **Create as strokes** (per i punti, **filled dots**): livello sbloccato, da modificare come qualsiasi forma. **Detach from panel** lo stacca, così il pannello non lo sostituisce più.
- **Line and guides**: colore, spessore e, per le griglie fatte solo di linee orizzontali e verticali, anche le guide di Photoshop.
- **Save Custom Grid**: salva le impostazioni nella scheda **Custom**.
- **Bento**: trascina sulle celle per unirle, clicca un riquadro per dividerlo.

**Artboards.** Scegli un formato o scrivi le misure, poi **Create Artboard**. **Fit Background** adatta il livello selezionato all'artboard; se non c'è un livello adatto, crea uno sfondo con il colore di primo piano.

Il comando **Plugin › LaserGrid › Show or Hide All Grids** nasconde o mostra tutte le griglie del documento.

## Differenze rispetto a Illustrator

- **Le griglie compaiono nelle esportazioni e in stampa.** Le guide di Photoshop possono essere solo rette orizzontali o verticali, quindi cerchi, spirali e diagonali non si possono fare come guide. Ogni griglia è un livello forma vettoriale bloccato: nascondile prima di esportare.
- Ogni ridisegno è un passo nella cronologia di Photoshop.
- Le impostazioni sono salvate nel livello della griglia, quindi restano nel PSD e seguono gli artboard duplicati.
- Se ridimensioni un artboard, il pannello propone di aggiornare la griglia; non lo fa da solo.

## Cosa è ricostruito e cosa no

Il riferimento sono la pagina e le immagini pubbliche di Gridlaser. Per 14 combinazioni di impostazioni visibili in quelle immagini, il numero di tracciati coincide. Sono invece scelte di questo progetto, perché non visibili:

- i nomi *Manuscript* e *Header & Footer*;
- i campi di *Diagonal* e i valori iniziali di diverse griglie;
- l'elenco esatto dei 55 formati (il numero è lo stesso).

## Sviluppo

Serve Node 20 o successivo. Il plugin non ha dipendenze né passaggi di compilazione.

| Comando | Cosa fa |
| --- | --- |
| `npm test` | Prova geometria, comandi per Photoshop e pannello. Le prove del pannello richiedono Playwright e senza vengono saltate. |
| `npm run preview` | Apre il pannello nel browser accanto a un Photoshop simulato |
| `npm run assets` | Rigenera miniature e icone (richiede Playwright) |
| `npm run package` | Crea `dist/LaserGrid.ccx` |

| File in `plugin/src` | Contenuto |
| --- | --- |
| `grids.js`, `geometry.js`, `bento.js` | Le griglie e i loro campi, senza dipendenze da Photoshop |
| `host.js` | Tutto ciò che parla con Photoshop |
| `panel.js` | L'interfaccia |
| `selftest.js`, `trace.js` | Il controllo da eseguire dentro Photoshop e il registro dei passi |
| `formats.js`, `store.js`, `units.js`, `main.js` | Formati, preset salvati, unità di misura, avvio |
