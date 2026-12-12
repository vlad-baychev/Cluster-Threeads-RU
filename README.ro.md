# Cluster Threeads: temă de cluster pentru BMW iDrive 7 (MGU)

[English](README.md)

O temă pentru clusterul (bordul digital) mașinilor BMW cu head unit iDrive 7 (HU_MGU): harta telefonului
(Maps on cluster) pe 2/3 în stânga, cu cardul de viraj, benzile și ora sosirii; viteza, turația, temperatura
exterioară, temperatura uleiului și autonomia în dreapta; un card media (copertă, titlu, progres) și un cerc la
butonul BC cu presiunea în pneuri și consumul.

> **Stadiu: la început, faza de colectare de date.** Tema e făcută și testată pe o singură mașină (G05 X5
> xDrive30d, diesel). Primele versiuni publice există mai ales ca să aflăm ce raportează alte mașini (motorizări,
> hibride, camere, firmware). Hibridele și electricele nu sunt încă suportate.

![Navigație: cardul de viraj, benzile și virajul următor](docs/images/navigation.png)

| | |
|---|---|
| ![Butonul BC: presiunea în pneuri](docs/images/tyre-pressure.png) | ![Cardul media](docs/images/media.png) |
| Butonul BC: presiunea în pneuri (apoi consumul) | Cardul media |
| ![Un avertisment al mașinii sub viteză](docs/images/warning.png) | |
| Un avertisment al mașinii (Check Control) sub viteză | |

*Imagini din preview-ul de pe PC (`preview.js`), cu date demo; harta e un fundal desenat.*

## Cerințe

- Un BMW cu head unit **iDrive 7** (HU_MGU). Făcută pe un G05 X5 xDrive30d (diesel).
- **Acces root prin SSH** la unitate și cheia privată root, o singură dată, pentru instalarea mgu Store. Pagina
  [mgu Store](https://github.com/robertnisipeanu/mgu-store) trimite la unealta care face asta (idrive7-8-ssh-root,
  prin cablu ENET).
- Un calculator (Windows, macOS sau Linux) cu clientul OpenSSH.
- **Apple CarPlay** (Waze, Apple Maps sau Google Maps) sau **Android Auto** (Google Maps) pentru hartă.
- Mașina parcată, contactul pus, ideal cu încărcător pe baterie, cât timp instalezi.

## Ghid de instalare

### 1. Instalezi mgu Store (o dată, de pe calculator)

Urmezi [instrucțiunile mgu Store](https://github.com/robertnisipeanu/mgu-store): te conectezi la hotspotul Wi-Fi al
mașinii (unitatea e de obicei `172.16.222.97`) sau prin ENET, rulezi instalatorul cu cheia root
(`first-install --identity <cheia ta>`) și răspunzi `y` când întreabă dacă repornește unitatea. După aceea tile-ul
**Store** e în aplicațiile mașinii. De aici încolo totul se face în mașină.

### 2. Instalezi Maps on cluster (aduce cluster-render)

1. Store → **Store** → sursa `robertnisipeanu/idrive-apps` (e sursă implicită; dacă lipsește, o adaugi din
   Settings → **Add source**) → instalezi **Maps on cluster**. Instalează și **cluster-render** (trebuie 0.8.19
   sau mai nou), waze-on-cluster și mgu-deploy.
2. Repornești unitatea când îți cere Store-ul (Settings → **Restart head unit**).
3. În mașină: **Instrument cluster → Central display area → Map view**.
4. Conectezi telefonul (CarPlay sau Android Auto) și pornești navigația: harta trebuie să apară pe cluster.
   Dacă nu apare, rezolvi întâi asta (vezi pagina Maps on cluster): tema se desenează în jurul hărții.

### 3. Instalezi Cluster Threeads

1. Store → Settings → **Add source** → `adivro-hub/cluster-threeads` → alegi branch-ul **main**
   (nu *Lansări* sau *Etichete*: nu există pachete gata construite, unitatea construiește aplicația din cod; cu *Lansări*
   apare „no catalog release”).
2. Settings → **Check now**, apoi instalezi **Cluster Threeads**. Store-ul construiește aplicația pe unitate cu
   SDK-ul mașinii (câteva minute); în repo nu e nimic proprietar.
3. Tile-ul **Cluster Threeads** apare în aplicațiile mașinii.
4. Opțional: instalezi **Cluster Threeads data sharing** din aceeași sursă, dacă vrei să trimiți datele pe care ai
   acceptat să le împarți (vezi [Date](#date)). Are nevoie de mgu-uplink (internetul mașinii în Store).

### 4. Pornești tema

Tema **pornește singură cu mașina** (setarea **Start with the car**, activată implicit). Prima dată, după instalare,
deschizi **Cluster Threeads** și apeși **Start theme** (sau repornești unitatea). Rămâne pornită cât rulează
aplicația, chiar cu ecranul ei închis. Ecranul aplicației arată starea:

| Rândul | Bine | Dacă nu |
|---|---|---|
| cluster-render | `connected` | `missing`: instalezi Maps on cluster (pasul 2) |
| Map | `in panel` | `waiting for Maps on cluster`: Map view, telefonul conectat, navigația pornită |
| Loop guard | `ok` | `STOPPED BY SERVICE`: cluster-render a oprit tema; se poate porni din nou după următorul contact |

În dreapta, **Data sharing** arată `on` sau `off`, id-ul instalării (vezi [Ștergerea datelor](#ștergerea-datelor)), rapoartele
care așteaptă în mașină și ce a făcut ultima dată tool-ul de trimitere (`sender: ok, sent 3`, `no uplink`, `send failed`...;
`sender: none` = tool-ul nu e instalat sau e mai vechi de 0.1.2). **Check Control** arată dacă mașina răspunde la
semnalele de avertizare.

**Stop theme** dă imediat clusterul înapoi lui BMW (la fel „Stop all” din kit); cu **Start with the car** activat,
tema revine la următoarea pornire.

### 5. Setări

În aplicație: **Settings**. Valorile implicite sunt cele recomandate.

- **Start with the car**: activat = tema pornește singură; dezactivat = apeși **Start theme** de fiecare dată.
- **Map window**: cu telefonul (implicit) sau mereu, când mașina e gata de drum; sau cu telefonul și cu motorul oprit (ușa deschisă nu o mai închide).
- **Turn card / ETA**: pornit, oprit, sau oprit cât ghidează Android Auto (Google Maps își desenează propriul card pe harta de pe cluster).
- **Traffic signs**: stop, cedează trecerea, sens giratoriu, depășirea interzisă, trecerea de pietoni, lucrări, denivelare, sfârșitul tuturor restricțiilor, oprirea interzisă și intrarea pe autostradă, citite de camera din față, clipesc câteva secunde în stânga vitezei, apoi dispar.
- **Fuel tank size**: pentru procentul din rezervor de pe rândul de jos (mașina trimite litri): automat după model (caracterele 4-7 din VIN, citite local, se păstrează doar codul) unde rezervorul e cunoscut, altfel 80 l; sau litrii aleși de mână.
- **Tyre pressure unit**: ca unitățile (implicit), sau bar, psi ori kPa, separat de ele.
- **BC button**: butonul BC de pe maneta semnalizării trece prin muzică → presiunea în pneuri → consum → ascuns.
- **Units**: metric (km/h, km, °C, l/100 km, bar), UK (mph, mile, °C, mpg, psi) sau US (mph, mile, °F, mpg, psi).
- **Data sharing**: întreabă-mă / activat / dezactivat (vezi [Date](#date)).
- **Demo data**: ca să încerci tema fără să mergi.

Ceasul temei urmează ceasul mașinii (fusul orar și ora de vară setate în iDrive).

### 6. Actualizări

Actualizările nu se instalează singure: Store → Settings → **Check now** → **Installed** → **Update**.

Dacă ai adăugat sursa cu numele vechi `Cluster-adivro`, Store-ul se oprește cu „more than the expected 1024 bytes”
(GitHub redirecționează numele vechi): o elimini și adaugi `adivro-hub/cluster-threeads` (branch **main**).

### 7. Dacă ceva nu merge

- **Clusterul se stinge și revine în buclă:** apeși **Stop theme** și dezactivezi **Start with the car**; dacă nu
  poți, dezinstalezi Cluster Threeads
  din Store (**Installed**). Nu omorî niciodată procesul aplicației: unitatea șterge atunci datele aplicației și,
  la al doilea crash, o dezinstalează.
- **Build-ul eșuează în Store:** deschide un issue (șablonul **Problem**) cu mesajul de eroare al Store-ului.
- **Merge (sau nu) pe mașina ta:** un issue cu șablonul **Car report** ajută cel mai mult.
- **Loguri:** logul aplicației e `threeads_cluster.log` în folderul de date al aplicației pe unitate; pagina de telefon a
  Store-ului (Settings → **Phone access**) arată instalările, erorile și logurile.

### Dezinstalare

Store → **Installed** → Cluster Threeads → dezinstalezi. Clusterul e din nou al lui BMW.

## Poza mașinii

Oprită din 0.22.1: la mărimea ei, poza uneori nu mai încăpea în memoria de imagini a clusterului la oprirea
motorului. Cu motorul oprit, ultimul drum (distanța, durata, consumul mediu) apare în continuare în zona hărții.
Codul rămâne (car.js, scripts/car.py) pentru altceva în locul ei.

## Virajul pe HUD

Cu Google Maps sau Apple Maps prin CarPlay / Android Auto, HUD-ul BMW rămâne gol. Setări → **HUD turn info** (implicit
Off) pune acolo următorul viraj: săgeata, distanța, strada sau benzile și ora sosirii, în colțul din dreapta jos al
parbrizului. *While a route runs* (cât rulează un traseu) sau *Only turns under 1 km* (doar virajele sub 1 km). Când îl
pornești apare un exemplu 10 s. Mărime 100-150 %, poziție (stânga / dreapta, sus / jos), alb sau chihlimbar. Merge și cu
tema oprită.

- Când ghidează navigația BMW, rămâne cartonașul ei: stratul HUD se scoate.
- Waze nu trimite viraje, deci cu Waze HUD-ul rămâne gol.
- Nu are nevoie de aplicația HUD Navigatie. Pe o mașină fără HUD, ecranul de stare scrie *HUD: masina nu are HUD* și
  nu mai încearcă.
- În Maps on cluster nu alege HUD-ul ca ecran cât e pornit asta: ar desena amândouă acolo.

## Limba

Implicit în engleză. Setări → **Language / Limba** → *Romana* trece textele de pe cluster (cardul de viraj, data,
cardurile BC, volumul) și ecranul aplicației în română (fără diacritice, ecranul aplicației nu le are). *Thai* trece textele
de pe cluster în thailandeză; ecranul aplicației rămâne în engleză (fonturile lui nu au thailandeză). Fontul clusterului e
Noto Sans cu Noto Sans Thai, așa că numele de străzi, melodiile și mesajele mașinii apar cu diacritice sau în thailandeză,
oricare ar fi limba. Etichetele setărilor rămân în engleză. Numele mesajelor Check Control vin de la mașină, în limba setată în iDrive.

## Avertizările mașinii (Check Control)

Panoul temei acoperă mesajul Check Control al mașinii, așa că tema îl scrie singură: un rând mic sub dată, cu un
triunghi roșu sau galben și numele mesajului (alb cât e nou sau roșu, gri pentru unul galben mai vechi). Martorii
mașinii (centură, frână, airbag...) îi desenează clusterul peste temă.

> **Nu merge încă (0.16.0):** pe mașina dezvoltatorului lista de avertizări nu ajunge la temă, deci rândul nu apare;
> se repară. Până atunci avertizările sunt în iDrive (Notificări). Rândul **Check Control** de pe ecranul de status
> arată ce răspunde mașina.

## Date

La prima pornire aplicația te întreabă dacă vrei să trimiți date dezvoltatorului (**Yes, share** / **No**). Tema
merge la fel în ambele cazuri, iar răspunsul se poate schimba oricând din **Settings → Data sharing**.

Cu **Yes**, tema strânge:

- **VIN-ul** mașinii și unitățile de control (care există: model, motor, versiuni software), citite o dată la fiecare
  pornire, prin diagnoză doar în citire;
- **semnele de circulație** citite de camera din față: tipul, valoarea, plăcuța, partea și poziția față de mașină
  (metri în față / lateral) și viteza mașinii. **Fără GPS, fără locație**;
- **problemele hărții și ale temei**: la fiecare avertizare sau eroare din logul aplicației, rândurile de log de
  dinaintea ei;
- un id aleator al instalării, versiunea aplicației și unitățile.

Nu se strâng niciodată: locația sau destinațiile, numele străzilor, muzica / radioul, contactele, imaginile de la camere.

Aplicația doar scrie datele în folderul ei pe unitate (cel mult 50 de fișiere; **No** le șterge). Le trimite un tool
separat, opțional, din Store: **Cluster Threeads data sharing** (aceeași sursă, vezi ghidul de instalare), care
trimite fiecare fișier la serverul dezvoltatorului și apoi îl șterge. Fără tool-ul acesta nimic nu iese din mașină.
Serverul păstrează doar câmpurile de mai sus, fără adresa IP ([server/](server/README.md)). Serverul e online de la versiunea 0.1.1 a tool-ului.

### Ștergerea datelor

Ecranul de status al aplicației arată **Data sharing** cu id-ul instalării, de exemplu `id 1a2b3c4d` (primele 8
caractere ale id-ului aleator; se creează prima dată când trimiți date). Ca tot ce a trimis instalarea ta să fie șters
de pe server:

1. dezactivezi **Settings → Data sharing** (asta șterge și ce mai așteaptă în mașină);
2. deschizi un issue cu șablonul **Delete my data** și acel id. Nu pune VIN-ul: id-ul e de ajuns.

Datele se șterg și issue-ul se închide în cel mult 30 de zile.

## Imaginile posturilor de radio

Sunt incluse imaginile a 11 posturi românești (Actualitati, Digi FM, Digi24 FM, Europa FM, Guerilla, Kiss FM,
Magic FM, Pro FM, Rock FM, Romantic FM, ZU): logo-ul pe card și o copertă în dreapta. Logo-urile sunt ale posturilor.
Pentru altele, le pui în `data/radio/` și rulezi `node scripts/radio.js`; vezi
[data/radio/README.md](data/radio/README.md).

## Dezvoltare

```sh
node test/cluster_tema.test.js && node test/warn.test.js && node test/hud.test.js && node test/car.test.js && node test/doors.test.js && node test/telemetry.test.js && node scripts/check-node8.js
node native/threeads-telemetry-d/test/test_sender.js && node server/test/test_worker.mjs   # tool-ul de trimitere, serverul
python3 kit/tools/build.py --preview-only threeads_cluster     # fără SDK
```

Pe unitate rulează Node.js 8: fără `?.`, `??`, `catch {}` fără parametru, `.flat()`, `Object.fromEntries`.

## Licențe

- Codul temei: MIT ([LICENSE](LICENSE)).
- `kit/`, `deploy/`: [idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) la 22f120e, MIT
  ([LICENSE-kit](LICENSE-kit)).
- `apps/threeads_cluster/cluster_render_client.js`: MPL-2.0 ([LICENSE-nav.txt](apps/threeads_cluster/LICENSE-nav.txt)).
- Fonturile Noto Sans și Noto Sans Thai: SIL OFL ([OFL-Noto.txt](apps/threeads_cluster/OFL-Noto.txt)).

Fără legătură cu BMW AG. BMW și iDrive sunt mărci ale BMW AG.
