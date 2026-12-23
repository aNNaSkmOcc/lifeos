# LifeOS

Eine kleine, private Oberfläche (PWA) über einem Obsidian-Vault, der in einem **privaten** GitHub-Repo liegt. Dieses Repo enthält nur den App-Code: keine Notizen, keine Tokens, keine Namen.

- **Heute** (Lernplan, Klausur-Countdown, Schnelleingabe, Aufgaben, Termine, Gesundheit), **Aufgaben**, **Studium**, **Gebet** (Gebetszeiten nach den Diyanet-Kriterien, auf dem Gerät berechnet), **Wissen** (Suche und Notizen lesen)
- Notizen liegen auf dem Gerät in IndexedDB und sind offline lesbar. Eingaben warten offline und werden später gesendet.
- Der Zugriff läuft direkt vom Gerät zur GitHub-API, mit einem Token nur für das Vault-Repo (Contents: Read and write).
- Geschrieben wird als Absicht („To-Do X abhaken“), immer auf den neuesten Stand und ohne Force-Push. Fehlt die erwartete Stelle in der Notiz, bricht die App ab und zeigt die Eingabe wieder an.
- Der Standort für die Gebetszeiten wird nur auf Knopfdruck abgefragt, gerundet und nur auf dem Gerät gespeichert.
- Pfade, Vorlagen und der Standardort stehen in `lifeos.json` im Vault, nicht hier.

## Entwickeln

```
git clone --bare <vault> <testkopie>.git
node test/dev-server.mjs <testkopie>.git 8770
node --test --test-force-exit test/vault.test.mjs test/prayer.test.mjs test/sync.test.mjs
```

Der Testserver spielt die GitHub-API auf der Kopie nach. Nach Änderungen an App-Dateien `CACHE` in `sw.js` hochzählen.
