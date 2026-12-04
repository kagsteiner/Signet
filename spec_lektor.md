# Signet AI Lektor

Designentwurf · 3. Dezember 2026

Der Lektor hilft dem Autor, Inkonsistenzen und sprachliche Stolperstellen im eigenen Manuskript zu entdecken. Er liest auf ausdrücklichen Wunsch und zeigt wenige, begründete Hinweise direkt am Text. Die Entscheidung über jede Stelle bleibt beim Autor.

## Ein Platz im bestehenden Schreibfluss

Im Story-Panel ergänzt „Manuskript gegenlesen…“ die vorhandenen Aktionen. Der Aufruf bietet zwei Möglichkeiten:

- **Auf Stimmigkeit lesen** prüft Kontinuität und innere Logik.
- **Auch auf Sprache achten** ergänzt eine zurückhaltende stilistische Durchsicht.

Danach wird das Panel geschlossen. Während des Lesens bleibt Schreiben möglich; eine dezente Statuszeile meldet den laufenden Durchgang und erlaubt dessen Abbruch. Ein abgeschlossener Durchgang bietet „Hinweise ansehen“. Es gibt keinen automatischen Sprung, der den Autor beim Weiterschreiben unterbricht.

Der Lektor läuft niemals automatisch nach Eingaben oder beim Öffnen einer Geschichte. Die normale Schreibansicht erhält keine dauerhaften Markierungen oder Fehlerzahlen. Das Gem behält ausschließlich seine bisherige Bedeutung.

## Gegenlesen im Manuskript

Beim Öffnen der Hinweise springt Signet zur ersten betreffenden Stelle und hebt sie vorübergehend hervor. Eine eingerückte Notiz mit einer feinen Linie am Rand steht direkt unter dem betroffenen Absatz. Sie scrollt mit dem Manuskript und der nächste Absatz rückt nach unten. Die Notiz gehört nicht zum editierbaren Manuskript und erscheint weder beim Kopieren noch im Export.

Ein Hinweis beschreibt eine konkrete Beobachtung und nennt die Belege:

> Hier öffnet Mara das Tor mit dem Messingschlüssel. Im vorigen Kapitel hat sie ihn Jorin gegeben; seither wird keine Rückgabe erwähnt.

Signet markiert das Zitat im Originaltext. „Vorige Stelle ansehen“ führt zum zugehörigen Beleg, „Zurück zum Hinweis“ zur Ausgangsstelle. So lassen sich auch weit auseinanderliegende Szenen vergleichen.

Es wird jeweils ein Hinweis gezeigt. Die Aktionen sind „Weiter“, „So beabsichtigt“ und „Gegenlesen beenden“. Frühere Hinweise bleiben über „Zurück“ erreichbar. Die Reihenfolge folgt dem Manuskript. Bei einer Änderung, durch die der Beleg nicht mehr eindeutig zugeordnet werden kann, verschwindet die Notiz. Über „Weiter“ in der Statuszeile lässt sich der Durchgang fortsetzen.

Der Autor kann direkt im Text arbeiten. Der Lektor ändert nichts selbst und bietet zunächst keine automatischen Ersatzformulierungen an. Für eine gewünschte Umschreibung steht weiterhin Transform zur Verfügung.

Am Ende steht eine knappe Rückmeldung. Auch „Keine hinreichend belegten Auffälligkeiten gefunden“ ist ein vollständiges Ergebnis; es verspricht keine Fehlerfreiheit.

## Gespräch über einen Hinweis

„Antworten…“ öffnet ein kurzes Gespräch unter der Notiz. Der Autor kann eine Rückfrage stellen, einen Gegenbeleg nennen oder die beabsichtigte Wirkung erklären. Der Lektor prüft den Befund anhand der verfügbaren Textstellen und kennzeichnet ihn als präzisiert oder zurückgezogen, wenn seine Einschätzung sich ändert. Eine Rücknahme gilt für den Hinweis in diesem Durchgang.

„So beabsichtigt“ bleibt als eigenständige Aktion verfügbar. Ein Klick merkt sich die Entscheidung für spätere Durchgänge. Das Gespräch gehört zur aktuellen Notiz und bleibt beim Weiterblättern und beim erneuten Öffnen des Durchgangs erhalten.

## Was der Lektor prüft

Die Prüfung auf Stimmigkeit betrachtet Beziehungen über das gesamte Manuskript hinweg:

- Fähigkeiten, Besitz und Verfügbarkeit von Gegenständen.
- Aufenthaltsorte, Wege, Szenenübergänge und zeitliche Abläufe.
- Wissen einzelner Figuren und den Zeitpunkt, zu dem sie davon erfahren.
- Verletzungen, körperliche Zustände und etablierte Regeln der erzählten Welt.
- Widersprüchliche Angaben zu Figuren, Beziehungen und bereits geschehenen Ereignissen.

Eine fehlende Erwähnung allein genügt nicht für einen Hinweis. Eine neu auftauchende Fähigkeit kann eine bewusste Enthüllung sein. Eine ausdrücklich verlorene Fähigkeit, die später ohne Erklärung verwendet wird, liefert einen stärkeren Anlass. Unzuverlässiges Erzählen, Rückblenden und Perspektivwechsel müssen bei der Beurteilung berücksichtigt werden.

Bei der zusätzlichen Sprachprüfung sind vor allem konkrete, örtlich belegbare Auffälligkeiten relevant: gehäufte Wiederholungen, widersprüchliche Bilder, möglicherweise unbeabsichtigte Zeitform- oder Perspektivwechsel sowie deutliche Brüche in der etablierten Figurenstimme.

> „Die Stille lastete“ steht hier zum dritten Mal innerhalb weniger Absätze. Soll die Wiederholung ein Motiv bilden?

Der Maßstab ist die Stimme dieses Manuskripts. Allgemeine Regeln wie „kürzere Sätze“, „weniger Adjektive“ oder „mehr zeigen“ begründen für sich keinen Hinweis. Wenige belastbare Beobachtungen sind wichtiger als eine möglichst umfassende Kommentierung.

## Manuskript und Story Intent

Das Manuskript bestimmt, was bereits erzählt wurde. Der aufgelöste Story Intent – direkt eingetragen oder aus einer anderen Geschichte übernommen – liefert Hinweise auf Absichten, geplante Entwicklungen und bewusste Mehrdeutigkeiten. Geplante Ereignisse gelten nicht als bereits geschehen und dürfen fehlende Übergänge nicht stillschweigend ersetzen.

Wird ein Planungsdokument selbst gegengelesen, berücksichtigt der Lektor dessen Rolle als Intent für eine andere Geschichte. Unterschiedliche Entwurfsvarianten sind dort nicht automatisch erzählerische Widersprüche.

„So beabsichtigt“ merkt sich Signet für den betreffenden Hinweis innerhalb dieser Geschichte. Ein späterer Durchgang soll denselben unveränderten Sachverhalt nicht erneut beanstanden. Ändern sich die zugrunde liegenden Stellen wesentlich, darf er neu bewertet werden.

## Technische Umsetzungsskizze

Der Lektor wird ein eigener serverseitiger Prüfablauf neben Fortsetzung, Transform und Recall. Er arbeitet auf einem festgehaltenen Manuskriptstand mit der zugehörigen Intent-Fassung. Lange Texte werden kapitelweise erschlossen und anschließend übergreifend verglichen. Eine interne Übersicht über Ereignisse, Figurenwissen und Zustände unterstützt die Suche; jeder ausgegebene Hinweis muss zusätzlich am Originaltext überprüft werden.

Ein Hinweis enthält intern seine Art, eine knappe Erklärung und die betroffenen Textstellen mit Zitaten und Positionen. Signet prüft, ob die Belege tatsächlich im untersuchten Text stehen. Unbelegte oder doppelte Hinweise werden verworfen. Diese Prüfung sichert die Verankerung; die inhaltliche Bewertung bleibt fehlbar.

Durchgänge und Hinweise werden benutzergebunden auf dem Server gespeichert. Das ermöglicht Unterbrechungen und späteres Fortsetzen. Der Prüfauftrag bleibt an seinen Manuskriptstand gebunden; ein fehlgeschlagener Durchgang darf erneut gestartet werden, ohne doppelte Ergebnisse zu erzeugen.

Schreibt der Autor inzwischen weiter, werden Hinweise vor dem Anzeigen gegen den aktuellen Text geprüft. Eindeutig erhaltene Stellen können neu zugeordnet werden. Bei veränderten oder mehrdeutigen Belegen wird der Hinweis zurückgehalten. Ein alter Durchgang überschreibt niemals Text und markiert keine Stelle anhand veralteter Positionen. Änderungen machen frühere Hinweise nicht automatisch zu „behobenen Fehlern“.

## Tokenverbrauch und spätere Kostenschätzung

Bereits im MVP protokolliert der Server für jeden Modellaufruf eines Lektorengangs den tatsächlichen Modellnamen sowie die vom Anbieter gemeldete Anzahl der Input- und Output-Tokens. Eine gemeinsame Durchgangskennung ordnet sämtliche Aufrufe demselben Lektorengang zu, einschließlich Kapitelanalysen, übergreifender Prüfung und Wiederholungsversuchen.

Zum Abschluss wird der erfasste Verbrauch je Modell für den gesamten Durchgang zusammengefasst. Auch abgebrochene oder fehlgeschlagene Durchgänge behalten die bis dahin gemeldeten Verbrauchsdaten. Liefert der Anbieter für einen Aufruf keine Tokenzahlen, wird dies als unbekannter Verbrauch ausgewiesen, nicht als null. Manuskripttext und Prompts sind für dieses Verbrauchsprotokoll nicht erforderlich.

Modellname und Input- sowie Output-Tokenzahlen genügen zunächst, damit der Entwickler die Kosten seiner Experimente nachvollziehen kann. Eine Umrechnung in Geldbeträge gehört nicht zum MVP.

Nach den ersten Experimenten soll das UI vor dem Start eines Durchgangs eine geschätzte Kostenspanne anzeigen können. Die Schätzung berücksichtigt den Manuskriptumfang, die gewählte Lesemöglichkeit, die vorgesehenen Modelle und Prüfschritte sowie deren Preise. Die gemessenen Verbräuche dienen zur Kalibrierung. Die Anzeige bleibt ausdrücklich eine Schätzung, da insbesondere Outputumfang und Wiederholungsversuche variieren können. Preisregeln werden getrennt von den Verbrauchsdaten gehalten; zusätzliche Abrechnungskategorien des jeweiligen Anbieters können später ergänzt werden.

## Erste Ausbaustufe und Qualitätsmaßstab

Die erste Umsetzung umfasst den bewussten Aufruf, beide Lesemöglichkeiten, belegte Hinweise mit Navigation, „So beabsichtigt“ sowie das serverseitige Verbrauchsprotokoll. Durchgänge bleiben auf die jeweils ausgewählte Geschichte beschränkt. Ein allgemeiner Chat, automatische Korrekturen, eine sichtbare Figuren- oder Gegenstandsdatenbank und die Kostenschätzung im UI gehören nicht zum ersten Umfang.

Vor einer Freigabe wird der Lektor an längeren Beispieltexten mit bekannten Inkonsistenzen und an absichtlich ungewöhnlichen, aber stimmigen Passagen geprüft. Entscheidend sind nachvollziehbare Belege, wenige Fehlalarme und verlässliche Navigation auch nach Bearbeitungen. Ein Durchgang muss sich jederzeit beenden lassen; danach bleibt wieder die gewöhnliche Schreibansicht.

Die Auswahl des Modells, die Kosten je Durchgang und die Bearbeitungsdauer werden anhand dieser Textproben bestimmt. Recall mit seinem engen Zeitfenster ist dafür kein geeignetes Betriebsmodell. Der Lektor darf länger lesen, solange das Schreiben frei bleibt und sein Fortschritt verständlich ist.
