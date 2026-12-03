# Wie verständlich ist die gerenderte Review-Ansicht von Patchtour?

**8 von 11 Karten erreichen die vorab festgelegte Schwelle für leicht verständliche Sprache und Darstellung.** Dafür waren mindestens 4 von 5 in beiden Kategorien erforderlich. Die Orientierung erreicht elfmal 4. Für den Entscheidungsnutzen vergibt Neon zehnmal 3 („mit Mühe“) und einmal 2 („erhebliche Hürde“).

Jede Bewertung stammt von einer eigenen Instanz von Gemini 4 Neon. Die Leser sahen die gerenderten Ansichten eines einzigen Falls, einschließlich der Startseite auf Desktop und Telefon. Sie hatten weder die vorherigen Bewertungen noch den Diff. [Versuchsaufbau](protokoll.md) · [42 Bildschirmaufnahmen und sichtbarer UI-Text](ansichten)

| Einzelurteil | Sprache | Orientierung | Darstellung | Entscheidungsnutzen |
|---|---:|---:|---:|---:|
| [Click](01.md) | 3 | 4 | 4 | 3 |
| [jq](02.md) | 4 | 4 | 4 | 3 |
| [ripgrep](03.md) | 4 | 4 | 4 | 3 |
| [ItsDangerous](04.md) | 4 | 4 | 4 | 3 |
| [attrs](05.md) | 4 | 4 | 4 | 3 |
| [Jinja](06.md) | 3 | 4 | 4 | 3 |
| [range-parser](07.md) | 4 | 4 | 4 | 3 |
| [Commander.js](08.md) | 3 | 4 | 3 | 2 |
| [p-queue](09.md) | 4 | 4 | 4 | 3 |
| [JMESPath](10.md) | 4 | 4 | 4 | 3 |
| [sqlite-web](11.md) | 4 | 4 | 4 | 3 |

## Wo Menschen nach Einschätzung der Leser gut einsteigen können

Aus den Zielkarten und ihrem Vorher/Nachher lässt sich der Hauptzweck meist zuverlässig ablesen. Ein komplexer Change kann dadurch leichter zu erfassen sein als ein kleiner. Bei p-queue machen vier getrennte Ziele die vier Regeln der Warteschlange sichtbar. Bei Click lässt schon die kurze Beispielausgabe „application translation“ vor der Änderung und „sub help“ danach offen, welches Ergebnis erwünscht ist. Die Leser empfehlen, die Quelle der Übersetzung und die jeweilige Hilfeansicht anzugeben. [p-queue](09.md) · [Click](01.md)

Die gemeinsame Schwelle erreichen zwei von vier kleinen, drei von drei mittleren und drei von vier komplexen Fällen. Die drei Fälle unter der Schwelle sind Click, Jinja und Commander.js. Diese kleinen, gezielt ausgewählten Gruppen tragen keine allgemeine Rangfolge nach Komplexität.

## Was ein Review erschwert

1. **Der Prüfstatus fehlt dort, wo die Entscheidung fällt.** In fünf Einzelurteilen ist die Kombination aus „No problems found in this goal“ auf der Zielseite und ausstehender unabhängiger Prüfung auf der Startseite die größte Hürde. Beide Aussagen können gleichzeitig stimmen. Leser könnten die erste trotzdem als Bestätigung der Änderung auffassen. Direkt am Ziel wären zwei kurze Angaben eindeutiger: „Offene Befunde: 0“ und „Unabhängige Prüfung: ausstehend“. [ripgrep](03.md) · [ItsDangerous](04.md) · [attrs](05.md) · [range-parser](07.md) · [JMESPath](10.md)
2. **Gekürzte Belege können die Bedeutung der Zahlen umkehren.** Bei sqlite-web stehen im sichtbaren Beispiel zwei Zeilen vorher und eine nachher. Die vollständige Aufzeichnung zeigt, dass das Öffnen des Lesezeichens die zweite Zeile früher sofort einfügte, während die neue Version auf „Execute“ wartet. Eine Zeile ging nicht verloren. Gleich beschriftete Felder auf beiden Seiten – geöffnete Seite, Schreibaktion ausgeführt, Anzahl der Zeilen – würden das direkt zeigen. [Urteil](11.md) · [Zielseite](ansichten/11/goal-1.png) · [Originalaufzeichnung](../11/media/navigate.json)
3. **Ein Fachbegriff braucht ein erkennbares Beispiel.** Bei Jinja sagt „non-name field ok“ wenig darüber aus, welcher Ausdruck akzeptiert wurde. Bei Commander.js blieb die alte Bezeichnung der Fehlerklasse im sichtbaren Beispiel offen. Der Leser sah zudem Kästchen im chinesischen Dateinamen und lediglich true/false als Ergebnis. Dieser Schriftbefund betrifft die Aufnahmeumgebung. Beschriftungen wie „Englisches Handbuch“ und „Chinesisches Handbuch“ sowie der konkrete Name des Alias würden die Aussage unabhängig von der Schrift verständlicher machen. [Jinja](06.md) · [Commander.js](08.md)
4. **Detailtiefe und Auffindbarkeit sind verschiedene Fragen.** Bei jq fehlte dem Leser der alte Fehlertext im sichtbaren Vorher/Nachher. Die vollständige Map beschreibt den früheren internen Schritt. Ein direkter Vergleich der Meldungen am Verhaltensfall würde zeigen, was Aufrufer bemerken. Ähnlich blieb bei p-queue ohne die Ausgangswerte zweier Aufgaben unklar, warum eine gemeldete Priorität falsch ist. [jq](02.md) · [p-queue](09.md)

## Einordnung

Das Ergebnis spricht für die bestehende visuelle Hierarchie und für kurze Zielkarten. Die größten konkret belegten Verbesserungsmöglichkeiten liegen beim Prüfstatus und bei der Auswahl der Informationen, die unmittelbar neben einer Behauptung stehen. Ein vollständiger Mitschnitt kann als Vertiefung dienen.

Gemessen wurde die Einschätzung eines einzigen Modelltyps für technisch interessierte, englisch lesende Menschen ohne Projektkenntnis. Pro Fall gab es einen Leser. Die Leser konnten die Desktop- und Mobil-Startseiten und die Desktop-Detailansichten betrachten, aber keine weiteren Abschnitte aufklappen. Ein im sichtbaren Ausschnitt fehlender Beleg kann im interaktiven Review zugänglich sein. Die Noten belegen weder menschliche Lesezeiten noch tatsächliche Fehlentscheidungen.
