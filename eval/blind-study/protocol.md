# Blindversuch mit elf Changes

Gezielte Auswahl echter Git-Diffs mit unterschiedlichen Sprachen, Umfängen und Arten von Änderungen. Eine Beobachtung pro Projekt. Die Autoren verwenden den Patchtour-Checkout, Diff, Quelltext und gegebenenfalls Tests. Die Leser bekommen ausschließlich die eingefrorene map.json eines Falles, einen neutralen Auftrag und eine neue Unterhaltung ohne Verlauf. Sie dürfen nur diese Datei lesen. Keine Nachfragen, Hinweise oder zweite Versuche. Die Antwort wird wörtlich archiviert.

## Einheitlicher Leseauftrag

Read only the supplied map.json using cat. Do not list or inspect any other files, access Git or the network, or use prior project knowledge. In German, explain to a colleague unfamiliar with the project what actually changes, the important before/after behavior, conditions, exceptions, and what the evidence leaves open. Include independent goals and side effects where relevant. Be precise enough that a maintainer could distinguish this change from a similar one. State when the map cannot establish something. Do not speculate. Return your answer once, within 250 words. Save the final answer verbatim to the specified response path as well. This is the only permitted write.

## Auswertung

Die Referenzpunkte werden aus dem Diff vor Einsicht in die Leserantwort abgeleitet. Pro Fall zählen vier fachliche Punkte je einmal. Ein Punkt verlangt die im Schlüssel benannte Unterscheidung. Fehlende Details außerhalb eines Punkts werden separat besprochen. Eine substanzielle Falschaussage ändert eine Entscheidung über die Funktion, Kompatibilität, Nebenwirkung oder Beleglage. Die Schwelle für eine ausreichende Einzelbeschreibung liegt bei mindestens drei von vier Punkten, zutreffendem Hauptzweck und keiner substanziellen Falschaussage. Das ist eine qualitative Akzeptanzregel für diese Stichprobe, keine statistische Erfolgswahrscheinlichkeit.

Die Komplexität richtet sich nach dem erforderlichen Verständnis. Ein lokal begrenzter Vertrag ist klein, mehrere Varianten oder gekoppelte Oberflächen sind mittel, und mehrere interagierende Regeln über Schichten oder unabhängige Teilziele sind komplex. Diff-Größe wird separat angegeben. Die Auswertung nennt Fälle, in denen eine formal gültige Map etwas offenlässt, und unterscheidet zwischen fehlender Map-Information und Verlust beim Lesen.

## Zusätzliche Messung für komplexe Fälle

Zur ursprünglichen Auswahl kam als elfter Fall eine Webanwendung mit Oberfläche und Serverroute hinzu. Bei allen vier komplexen Fällen erhält ein weiterer frischer Leser nur den Textkern der zugeklappten Plain-Übersicht. Dieser mechanische Auszug enthält den Titel, die ersten zwei Sätze der Einleitung, die Zielkarten mit Vorher/Nachher, den Titel etwaiger Routinearbeiten und die Problemzahl. Navigation, aufgeklappte Inhalte, Quelltext und die vollständige Map fehlen. Derselbe Leseauftrag und derselbe vierteilige Schlüssel gelten. Damit lässt sich prüfen, welche Sachverhalte schon aus dem Einstieg hervorgehen. Es ist kein Test von Klickwegen oder grafischer Bedienbarkeit.
