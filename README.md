# Carta Studio

Prototipo italiano di autopubblicazione cartacea. Servire questa directory con Python 3 (`python -m http.server 8000`) e aprire http://localhost:8000. L'app è statica ed è compatibile con GitHub Pages.

Nel browser si possono modificare la scheda, caricare una copertina e tavole o un PDF, verificare l'anteprima, inviare la bozza a revisione, approvarla per la vetrina locale e simulare un ordine. Le tavole si possono esportare come PDF tramite la finestra di stampa del browser. Un PDF importato viene visualizzato tramite il lettore del browser e può essere aperto o scaricato in versione originale.

Dati e file sono salvati in IndexedDB nel browser in uso. Il libro d'esempio è fittizio. Prezzi e ordini sono simulati. Per le vendite effettive servono account, autorizzazioni lato server, catalogo condiviso, pagamenti, gestione degli ordini e integrazione tipografica. Il formato A4 è una scelta di prova e richiede conferma con la tipografia.
