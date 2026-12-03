# Referenzpunkte aus den Änderungen

Reihenfolge je Fall ist A bis D. Diese Kriterien stammen aus Diffs und gegebenenfalls einem separat nachvollzogenen Vorher/Nachher-Fall. Sie werden vor der jeweiligen Leserantwort festgehalten.

| Fall | A | B | C | D |
|---|---|---|---|---|
| 01 | Betroffen sind als veraltet markierte Befehle | Eigener Hilfetext geht nicht mehr durch die Übersetzung | Die Veraltungsmarkierung bleibt übersetzbar | Sowohl Langhilfe als auch Kurztext der Befehlsliste |
| 02 | Zwei bestehende jq-Filter wechseln aus jq-Ausdrücken in native Byteverarbeitung | Nur ASCII-Buchstaben ändern sich, auch bei Unicode | Eingebettetes Nullbyte beendet den Text nicht | Nicht-Strings haben nun filterspezifische Fehler |
| 03 | Pfadlisten mit Zeilen- bzw. Nullbyte-Trennung | Listen und direkte Positionsargumente in Eingabereihenfolge kombiniert | Standardeingabe kann verschiedene Rollen übernehmen, aber nur einmal konsumiert werden | Explizite leere Liste ohne weitere Pfade führt zum Fehler statt zur Standardsuche |
| 04 | Ausschließlich Pyright-Unterdrückungen | Eine Überladung von TimestampSigner.unsign | Die Zuweisung von TimedSerializer.default_signer | Keine Änderung des Laufzeitvertrags |
| 05 | Optimierung der rekursiven astuple-Konvertierung | Wörterbuchschlüssel und -werte exakter atomarer Typen überspringen die attrs-Klassenprüfung | Unterklassen behalten den bisherigen Prüfpfad, attrs-Objekte werden weiter konvertiert | Ergebnis und Regeln für den Wörterbuchtyp bleiben erhalten |
| 06 | Namespace-Attribute sind jetzt Ziele einer Mehrfachzuweisung | Parser erkennt sie an den einzelnen Zielpositionen | Compiler prüft die Namespace-Bedingung vor der Zuweisung, andere Objekte bleiben unzulässig | Lockerung nach dem Punkt: der Parser fordert dort kein Namenstoken mehr (auch konkretes Beispiel zählt) |
| 07 | Nur überlange Anfragen vom Ende betreffen die neue Regel | Bisher unbedienbar, jetzt gesamte vorhandene Darstellung | Inklusive Grenzen 0 bis Länge minus 1 | Suffixlänge null bleibt unbedienbar |
| 08 | Veraltungshinweis des alten Fehlernamens entfällt | Alias bleibt identisch mit der vorhandenen Fehlerklasse | Englische und chinesische Migrationsanleitung bereinigt | Laufzeit-, Typ- und Importtestvertrag bleiben erhalten |
| 09 | Ungültige Priorität bei add wird vor Einreihung abgelehnt | ±Unendlich bleiben zulässig, FIFO bei Gleichstand | Selbe Priorität erneut setzen erhält den Platz | Während der Wartezeit geänderte Priorität wird zur Laufzeit angezeigt |
| 10 | Geändert werden ausschließlich Konformitätsfälle | Bei logischem Oder behalten Ganzzahl- und Fließkomma-Null ihren Wert | Vergleich mit true/false unterscheidet boolesche Werte von Zahlen | Filter unterscheiden Wahrheit, Negation, Doppelnegation und konstante Bedingungen |
| 11 | Lesezeichen speichern die Tabelle und navigieren zum passenden Abfrageeditor, alte Paare bleiben lesbar | Existiert die Tabelle nicht mehr, bleibt SQL beim Wechsel in den allgemeinen Editor erhalten, ohne SQL gilt 404 | JSON-Export und -Import, vorhandene Einträge werden zusammengeführt, Namenskollisionen gewinnen importierte Einträge | Ganze Importdatei vor dem Zusammenführen validieren, ungültige Daten dürfen den Bestand nicht teilweise ändern |
