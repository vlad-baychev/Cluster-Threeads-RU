# Imaginile posturilor de radio (Cluster harta)

Pune aici imagini JPEG sau PNG pentru posturile pe care le vrei pe cardul din cluster.

**Numele fișierului = postul:**
- după nume: `GUERILLA.jpg`, `KISS FM.png`. Numele de pe iDrive trebuie să-l conțină („RADIO GUERILLA” se potrivește
  cu `GUERILLA`); diacriticele, spațiile, semnele și literele mari/mici nu contează. Merge în orice oraș.
- după frecvență: `94.8.jpg`. Doar unde postul e pe frecvența aceea; folosit când niciun nume nu se potrivește (unele
  posturi trimit prin RDS titlul piesei în loc de nume).

**Coperta și logo-ul (opțional, amândouă):** același nume, iar la logo „logo” la sfârșit:

```
GUERILLA.jpg         coperta (lată, 16:9, de la 512×288 în sus)
GUERILLA logo.png    logo-ul (pătrat, de la 288×288 în sus)
```

Cu amândouă: logo-ul pe card, coperta estompată în dreapta (și în spatele vitezei). Doar coperta lată: ca la muzică
(sus pe card + estompată în dreapta). Doar un logo / o imagine pătrată: logo pe card, estompat în dreapta.

**Format:** JPEG (și progresiv) sau PNG, orice mărime; se taie pe mijloc (nu pune text lângă margini). Transparentul
iese negru, deci mai bine cu fundal plin.

**După ce adaugi sau schimbi o imagine:**

```sh
node scripts/radio.js        # scrie apps/threeads_cluster/radio_img.js (se comite)
```

apoi crește `version` în `apps/threeads_cluster/app.json`, commit, push pe `main` și actualizezi din Store.
