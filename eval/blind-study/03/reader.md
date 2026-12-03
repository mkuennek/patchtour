ripgrep kann die von einer Suche ausgegebenen Dateinamen direkt als Eingabe für die nächste übernehmen. Bisher musste der Aufrufer Pfade als Argumente übergeben oder ein Hilfsprogramm dafür einsetzen. Jetzt liest `--in` eine Pfadliste mit LF- oder CRLF-Zeilenenden. `--in0` trennt Einträge an Nullbytes und erhält dadurch auch Zeilenumbrüche in Dateinamen. In beiden Formaten darf beim letzten Eintrag das Trennzeichen fehlen.

Bei der Suche und beim Auflisten von Dateien lassen sich beide Optionen wiederholen und mit einzelnen Pfaden mischen. Jede Liste wird an ihrer Argumentposition in Listenreihenfolge eingefügt. Ohne ausdrücklich angegebene Musterquelle bleibt das erste Positionsargument das Suchmuster. Die Besuchsreihenfolge ist für einen Suchthread belegt. Welche Reihenfolge mehrere Threads liefern, lässt die Karte offen.

Ein `-` als Listenquelle liest Pfade aus der Standardeingabe. Ein `-` innerhalb einer benannten Liste bezeichnet die Standardeingabe als Suchdatei. Mehrfachzugriff führt zum Fehler, auch bei zwei gewöhnlichen `-` als Suchpfaden. Dieser Aufruf gab im früheren Versuch den Treffer einmal aus und endet jetzt mit Status 2.

Eine leere Liste als einzige Pfadquelle, fehlende Listen und fehlende aufgeführte Dateien führen zu Fehlern. Bei Nullbytes in einer Textliste verweist ripgrep auf `--in0`. Listen werden vor der Suche vollständig eingelesen. Unix erhält die Pfadbytes, Windows verlangt UTF-8.

Unabhängig davon verwenden alle vier Hilfeaufrufe der CI-Prüfung für die Shell-Vervollständigung jetzt `--no-config`, damit lokale Einstellungen das Ergebnis nicht beeinflussen. Eine ungenutzte Testhilfsmethode darf unter Windows ohne Warnung bleiben.
