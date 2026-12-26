# LaserGrid per Photoshop

Pannello UXP per Adobe Photoshop con 28 griglie di layout, create come **guide vere di Photoshop**, e 55 formati di tavola da disegno. Riproduce le funzioni di [Gridlaser](https://gridlaser.gumroad.com/l/gridlaser), che esiste solo per Illustrator. È un progetto indipendente: codice, nome e grafica sono originali e non c'è alcun legame con Gridlaser Studio.

![Il pannello con la griglia Colonne](docs/preview.png)

*Immagine presa dall'anteprima nel browser (`npm run preview`), non da Photoshop.*

> **Stato (1.2.0):** griglie, guide e controlli funzionano in Photoshop. Le novità della 1.2.0, cioè le guide sui punti chiave, sono provate solo con un Photoshop simulato.

## Installazione

Serve Photoshop 24.2 (febbraio 2023) o successivo, su Windows o macOS.

1. Scarica [`dist/LaserGrid.ccx`](dist/LaserGrid.ccx) e fai doppio clic: lo installa l'app Creative Cloud, che avvisa che il plugin non viene dal Marketplace.
2. In Photoshop apri **Plug-in › LaserGrid › LaserGrid**.

In alternativa, con [UXP Developer Tool](https://developer.adobe.com/photoshop/uxp/2022/guides/devtool/): **Add Plugin**, scegli `plugin/manifest.json`, poi **Load**.

### Se qualcosa non va

- **Esegui la verifica**, nel menu del pannello, prova tutte le funzioni in un documento temporaneo e mostra un resoconto da copiare.
- **Mostra il registro**, nello stesso menu, elenca gli ultimi passi del plugin. Sono scritti su disco prima di essere eseguiti: se Photoshop si chiude, alla riapertura un avviso giallo dice dove si è fermato.

## Uso

**Griglie.** Seleziona una tavola da disegno, o un livello al suo interno, e fai clic su una griglia. I campi aggiornano subito il risultato. Frecce su e giù cambiano il valore, con Maiusc di dieci in dieci. L'icona della catena separa i due margini o i due spazi.

Per agganciare i livelli alle guide servono **Visualizza › Effetto calamita** e **Visualizza › Aggancia a › Guide** attivi.

- **Aggiungi seconda griglia**: due griglie sulla stessa tavola, con colori diversi e gestite separatamente.
- **Copia / Incolla**: porta una griglia su un'altra tavola.
- **Crea come tracciati** (per i punti, **punti pieni**): un livello forma modificabile al posto delle guide. **Stacca dal pannello** lo rende definitivo.
- **Colore e linee**: colore delle guide e, dove ci sono linee disegnate, spessore.
- **Salva griglia**: conserva le impostazioni in **Le mie**.
- **Bento**: trascina sulle celle per unirle, fai clic su un riquadro per dividerlo.

**Tavole.** Scegli un formato o scrivi le misure, poi **Crea tavola da disegno**. **Adatta sfondo** adatta il livello selezionato alla tavola; se non c'è un livello adatto, crea uno sfondo con il colore di primo piano.

Il comando **Plug-in › LaserGrid › Mostra o nascondi le griglie** agisce su tutto il documento.

## Limiti di Photoshop

- **Le guide sono solo rette orizzontali o verticali e attraversano tutto il documento**, non solo la tavola attiva. 17 griglie su 28 sono fatte soltanto di guide. Le altre 11 hanno curve o linee oblique: vedi la tabella qui sotto.
- Photoshop non può nascondere una singola guida: l'occhio del pannello toglie le guide della griglia e poi le rimette.
- Ogni ridisegno è un passo nella cronologia.
- Le impostazioni sono salvate nei metadati del documento, quindi restano nel PSD.

### Griglie con curve o linee oblique

Le guide passano per i punti chiave della figura, così i livelli si agganciano lì. Il disegno sta su un livello forma bloccato, che non fa da calamita e si vede nelle esportazioni: si può togliere con **Disegna anche le linee**. Il campo **Guide** permette di averne meno (**Essenziali**) o nessuna.

| Griglia | Dove passano le guide |
| --- | --- |
| Concentrica | Centro e bordi di ogni cerchio |
| Radiale | Centro e punti in cui i raggi toccano i margini |
| Armatura del rettangolo | Tutti gli incroci: metà, terzi, quarti e quinti |
| Spirale aurea | Tutti i tagli aurei, dove la spirale passa da un quadrato all'altro |
| Cornice in proporzione | Bordi della cornice e centro |
| Diagramma di Villard | Divisioni e incroci con le diagonali |
| Griglia di punti | Una riga e una colonna di guide per ogni punto: non serve il disegno |
| Isometrica, Triangolare | Tutti i vertici dei triangoli |
| Esagonale | Tutti i vertici degli esagoni |
| Diagonale | Gli incroci, oppure gli estremi se le linee vanno in un solo verso |
| Simmetria dinamica | Estremi e incroci delle diagonali con le perpendicolari |

## Cosa è ricostruito e cosa no

Il riferimento sono la pagina e le immagini pubbliche di Gridlaser. Per 14 combinazioni di impostazioni visibili in quelle immagini, il numero di tracciati coincide. Sono invece scelte di questo progetto, perché non visibili:

- le griglie *Manoscritto* e *Testata e piede*, di cui si vede solo la forma;
- i campi di *Diagonale* e i valori iniziali di diverse griglie;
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
| `panel.js`, `ui.js` | L'interfaccia e i suoi controlli |
| `selftest.js`, `trace.js` | La verifica da eseguire dentro Photoshop e il registro |
| `formats.js`, `store.js`, `units.js`, `main.js` | Formati, preset salvati, unità di misura, avvio |
