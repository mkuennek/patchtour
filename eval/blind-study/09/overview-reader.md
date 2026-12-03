Die Aufgabenwarteschlange ändert sich an vier Stellen.

- **Beim Einreihen** konnten bisher auch nichtnumerische Prioritäten oder undefinierte Rechenergebnisse in die Warteschlange gelangen. Jetzt weist die Warteschlange solche Werte vor dem Einreihen zurück. Positive und negative Unendlichkeit sowie die Standardpriorität bleiben zulässig.
- **Bei gleicher Höchstpriorität** zählt die Ankunftsreihenfolge. Früher konnte eine neu eingereihte Aufgabe mit unendlicher Priorität ältere Aufgaben derselben Priorität überholen. Jetzt kommt die ältere zuerst zum Zug, auch wenn zwischen beiden eine Aufgabe mit niedrigerer Priorität eingereiht wurde.
- **Beim erneuten Setzen derselben Priorität** behält eine wartende Aufgabe ihren Platz. Bisher konnte sie dadurch hinter gleich priorisierte Aufgaben rutschen.
- **Beim Start** meldet eine Aufgabe mit eindeutiger Kennung die dann gültige Priorität. Wurde sie während der Wartezeit geändert, meldete die laufende Aufgabe früher noch den ursprünglichen Wert.

Die Übersicht nennt weder den Wert der Standardpriorität noch die Form der Zurückweisung. Wie die Meldung bei fehlender oder mehrfach vergebener Kennung ausfällt, bleibt offen. Ein Problem ist vermerkt, aber nicht beschrieben.
