# DOT.

Un coach di calisthenics da fare a casa, senza attrezzi o con quello che hai: una sedia, un tavolo, uno zaino. Si apre dal browser, si installa sulla schermata Home e funziona anche offline.

**Aprila qui: https://ciccio440.github.io/dot/**

![DOT su iPad: allenamento di oggi, settimana in corso e muscoli al lavoro](docs/ipad.png)

| Oggi | Allenamento | Zone |
|:---:|:---:|:---:|
| <img src="docs/oggi.png" width="240" alt="Schermata Oggi con l'elenco degli esercizi e il pulsante Start"> | <img src="docs/allenamento.png" width="240" alt="Esercizio in corso con la figura animata e il cronometro"> | <img src="docs/zone.png" width="240" alt="Corpo a puntini con petto e addome selezionati"> |
| **Skill** | **Badge** | **Dati** |
| <img src="docs/skill.png" width="240" alt="Percorsi Verticale e L-sit con il livello raggiunto"> | <img src="docs/badge.png" width="240" alt="Medaglie sbloccate e da sbloccare"> | <img src="docs/dati.png" width="240" alt="Grafici delle serie per settimana e dell'andamento"> |

*Le schermate usano dati inventati.*

## Cosa fa

- **Oggi**: propone l'allenamento del giorno, a rotazione fra spinta, trazione e gambe. Gli obiettivi cambiano in base a com'è andata l'ultima volta. Con *Adatta oggi* tieni conto di poco tempo, poco spazio, silenzio o zone da lasciare a riposo. *Dove fai fatica* ti propone esercizi per migliorare dove non raggiungi l'obiettivo o arrivi al limite. *DOT ha notato* segnala i muscoli sotto le 4 serie a settimana (media di 14 giorni) e gli esercizi pronti per un livello in più; dopo 14 giorni di pausa gli obiettivi ripartono più bassi.
- **Zone**: tocchi i muscoli e nasce un allenamento su misura. Con *Altri esercizi* ne aggiungi altri, fra più di 250.
- **Skill**: percorsi a passi verso verticale, L-sit, planche e altro, con badge da sbloccare.
- **Dati**: grafici, record, storico e backup.
- **Coach**: il pallino rosso. Risponde alle domande, spiega gli esercizi e crea allenamenti da avviare con un tocco.

## Cosa serve

L'app funziona subito, senza account. Il resto è facoltativo:

| Vuoi… | Ti serve |
|---|---|
| Solo allenarti | Niente: apri l'app |
| Il coach AI | Un Worker su Cloudflare e una chiave NVIDIA |
| Gli stessi progressi su più dispositivi | Lo stesso Worker, con un archivio KV |
| I promemoria | Lo stesso Worker, con KV e Cron Trigger |

## Installare DOT sul telefono

- **iPhone e iPad**: apri il link con Safari, tocca *Condividi*, poi *Aggiungi alla schermata Home*.
- **Android**: apri il link con Chrome, poi dal menu scegli *Aggiungi a schermata Home* o *Installa app*.

Su iPhone e iPad i promemoria arrivano solo se apri DOT dall'icona sulla schermata Home.

---

## Impostare il coach

L'app non contiene chiavi. Parla con un tuo **Worker**, un piccolo programma che gira su Cloudflare, ed è lui a custodire la chiave NVIDIA.

![Schema: DOT parla con il Worker, che usa NVIDIA, l'archivio KV e il Cron Trigger](docs/schema.svg)

Servono un account [Cloudflare](https://dash.cloudflare.com/sign-up) e uno [NVIDIA](https://build.nvidia.com). Per un uso personale il piano gratuito di Cloudflare basta. I nomi dei pulsanti possono cambiare un po' nel tempo.

### 1. Prendi la chiave NVIDIA

1. Apri la pagina del modello [nemotron-3.5-lightning-30b-a3b](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b).
2. Premi **Get API Key** e accedi.
3. Copia la chiave e tienila da parte per il passo 3.

### 2. Crea il Worker

1. Nel pannello di [Cloudflare](https://dash.cloudflare.com) vai in **Workers & Pages** e premi **Create application**.
2. Scegli il punto di partenza più semplice (di solito *Hello World*), dagli un nome e premi **Deploy**.
3. Apri il Worker e premi **Edit code**.
4. Cancella tutto, incolla il contenuto di [`worker.js`](worker.js) e premi **Deploy**.
5. Copia l'indirizzo del Worker: finisce con `.workers.dev`.

### 3. Aggiungi chiave e password

Nel Worker apri **Settings**, poi in **Variables and Secrets** premi **Add**. Scegli il tipo **Secret** e crea queste due voci, con i nomi scritti proprio così:

| Nome | Valore |
|---|---|
| `NVIDIA_KEY` | La chiave copiata al passo 1 |
| `APP_PASSWORD` | Una password lunga inventata da te. La scriverai anche in DOT |

Premi **Deploy** per salvare.

> [!IMPORTANT]
> Non scrivere mai la chiave o la password dentro `worker.js` o in altri file del repository.

**Usi una tua copia dell'app?** Aggiungi anche una variabile di testo `ORIGIN` con l'indirizzo del tuo sito, senza cartella e senza barra finale, per esempio `https://tuo-nome.github.io`. Senza, il Worker accetta solo l'app di questo repository.

### 4. Collega DOT al Worker

<img src="docs/coach-collegamento.png" width="260" align="right" alt="Pannello del coach con i campi per indirizzo e password del Worker">

1. Apri DOT e tocca il **pallino rosso**.
2. In fondo apri **Collegamento AI**.
3. Incolla l'indirizzo del Worker, con `https://` davanti.
4. Scrivi la password scelta per `APP_PASSWORD`.
5. Premi **Salva** e fai una domanda di prova.

In alto deve comparire **AI collegata**. Vuol dire che i dati sono salvati: la conferma vera è la risposta del coach.

Se il modello non viene usato per un po', la prima risposta può essere lenta. Per questo DOT, mentre è aperta, manda una richiesta minima al minuto e scrive **AI pronta** quando il modello risponde. Per tenerlo sveglio anche ad app chiusa, nel Worker vai in **Settings**, **Triggers**, **Cron Triggers** e aggiungi `* 5-21 * * *`: una richiesta al minuto dalle 5 alle 21 UTC. Conta nei limiti del tuo account NVIDIA.

Ripeti questo passo su ogni dispositivo.

<br clear="all">

<img src="docs/coach.png" width="260" align="right" alt="Il coach propone un allenamento di 20 minuti con il pulsante Inizia">

Quando il coach propone un allenamento compare il pulsante **Inizia**, che lo avvia subito. Con **Come si fa…?** scegli un esercizio e ne vedi l'esecuzione. La scheda breve funziona anche senza AI.

*Nell'immagine la risposta è un esempio.*

<br clear="all">

### 5. Sincronizza i progressi (facoltativo)

1. In Cloudflare apri **Workers KV**, premi **Create instance**, dai un nome all'archivio (per esempio `dot`) e conferma con **Create**.
2. Torna nel Worker, apri **Bindings** e premi **Add binding**.
3. Scegli **KV namespace**, scrivi `DATA` come **Variable name** e seleziona l'archivio appena creato.
4. Conferma con **Add binding**.

In DOT vai in **Dati** e premi **Sincronizza ora**. Poi succede da solo quando apri l'app e dopo ogni allenamento. Si sincronizzano allenamenti e record, non le impostazioni.

### 6. Attiva i promemoria (facoltativo)

<img src="docs/promemoria.png" width="260" align="right" alt="Impostazioni dei promemoria con orario e pulsante Manda una prova">

Prima completa il passo 5: i promemoria usano lo stesso archivio.

1. Nel Worker vai in **Settings**, **Triggers**, **Cron Triggers** e aggiungi:
   ```
   0 * * * *
   ```
   Vuol dire «ogni ora». Cloudflare può metterci fino a 15 minuti ad attivarlo.
2. In DOT apri le **Impostazioni** (l'icona con i cursori).
3. In **Promemoria** accendi **Avvisami se sono indietro** e consenti le notifiche.
4. Scegli l'orario e premi **Manda una prova**.

L'avviso arriva solo se sei indietro con la settimana: da mercoledì in poi e al massimo un giorno sì e uno no.

<br clear="all">

### Riepilogo del Worker

| Nome | Tipo | Serve per |
|---|---|---|
| `APP_PASSWORD` | Secret | Tutto: senza, il Worker non risponde |
| `NVIDIA_KEY` | Secret | Coach AI |
| `DATA` | KV namespace | Sincronizzazione e promemoria |
| `0 * * * *` | Cron Trigger | Promemoria |
| `* 5-21 * * *` | Cron Trigger, facoltativo | Coach sempre pronto, anche ad app chiusa |
| `ORIGIN` | Testo, facoltativo | Una tua copia dell'app su un altro indirizzo |
| `MODEL` | Testo, facoltativo | Usare un altro modello NVIDIA |

> [!NOTE]
> Il Worker non si aggiorna da solo. Quando `worker.js` cambia, va incollato di nuovo in **Edit code** e pubblicato con **Deploy**. Secret, archivio e Cron Trigger restano al loro posto.

---

## Se qualcosa non va

**Prova veloce:** apri l'indirizzo del Worker nel browser. Se leggi `{"error":"metodo"}`, il codice è a posto e il Worker risponde.

| Messaggio in DOT | Cosa controllare |
|---|---|
| La password non è giusta | `APP_PASSWORD` e la password scritta in DOT devono essere uguali |
| Nel Worker mancano i Secret | Nomi di `NVIDIA_KEY` e `APP_PASSWORD`, e di aver premuto **Deploy** |
| Non riesco a collegarmi | Internet, indirizzo del Worker e, se usi una tua copia, `ORIGIN` |
| NVIDIA ha rifiutato la richiesta: la chiave non è valida | Crea una chiave nuova e aggiorna `NVIDIA_KEY` |
| NVIDIA ha rifiutato la richiesta: il modello non è disponibile | Scegli un altro modello su build.nvidia.com e scrivine il nome in `MODEL` |
| Troppe richieste | Aspetta un minuto |
| Il Worker non ha ancora l'archivio | Il collegamento KV deve chiamarsi `DATA` (passo 5) |
| Il controllo orario non parte ancora | Manca il Cron Trigger, oppure è stato aggiunto da poco (passo 6) |
| Il Worker è vecchio | Incolla di nuovo `worker.js` e premi **Deploy** |

## Dati e privacy

- Allenamenti e impostazioni restano nel browser del dispositivo. Se colleghi il Worker con l'archivio KV, allenamenti e record vengono salvati anche nel tuo account Cloudflare, insieme all'iscrizione alle notifiche se attivi i promemoria.
- Quando scrivi al coach, a NVIDIA arrivano il messaggio e gli ultimi della chat, con un riassunto degli allenamenti recenti senza date, i record e i muscoli a riposo. Non scrivere dati personali. La richiesta che tiene sveglio il modello contiene solo la parola «ok».
- Indirizzo e password del Worker restano sul dispositivo e non entrano nel backup.
- In **Dati** trovi **Esporta backup** e **Ripristina backup**. Se cancelli i dati del browser senza un backup o la sincronizzazione, i progressi si perdono.

DOT non sostituisce un medico. Con un dolore forte o che continua, fermati e senti un professionista.

## Farne una copia tua

1. Fai un **Fork** di questo repository.
2. Nel tuo fork vai in **Settings**, **Pages**, scegli *Deploy from a branch*, poi `main` e `/ (root)`.
3. Dopo qualche minuto l'app è su `https://tuo-nome.github.io/dot/`.
4. Per il coach segui i passi qui sopra, compreso `ORIGIN`.

Per provarla sul computer:

```
python -m http.server 4173 --bind 127.0.0.1
```

Poi apri http://127.0.0.1:4173. Da questo indirizzo il coach non si collega, perché il Worker accetta solo il sito indicato in `ORIGIN`.

## File

| File | Contenuto |
|---|---|
| `index.html` | Tutta l'app: HTML, CSS e JavaScript, senza librerie |
| `sw.js` | Uso offline e notifiche |
| `manifest.webmanifest`, `icon-*.png` | Installazione sulla schermata Home |
| `worker.js` | Codice da incollare nel Worker di Cloudflare |
| `docs/` | Immagini di questa pagina |

A ogni modifica dell'app aumenta insieme `VERSION` in `index.html` e il numero di `CACHE` in `sw.js`, altrimenti i dispositivi tengono la versione vecchia.
