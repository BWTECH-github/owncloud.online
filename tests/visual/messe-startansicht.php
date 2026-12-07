<?php
/**
 * Zaehlt die Datenbankabfragen der Start-Ansicht.
 *
 * Aufruf (aus WSL, im Arbeitsbaum):
 *   php tests/visual/messe-startansicht.php admin
 *
 * Gemessen wird jede der vier Quellen einzeln, damit sichtbar bleibt, wo die
 * Abfragen entstehen - eine Gesamtzahl allein sagt nicht, wo man ansetzt.
 */

require_once __DIR__ . '/../../lib/base.php';

if (\PHP_SAPI !== 'cli') {
	echo "Nur auf der Kommandozeile.\n";
	exit(1);
}

$benutzer = $argv[1] ?? 'admin';

/** Zaehlt mit, was ueber die Verbindung geht. */
final class Zaehler implements \Doctrine\DBAL\Logging\SQLLogger {
	public int $anzahl = 0;
	/** @var array<string,int> */
	public array $nachMuster = [];

	public function startQuery($sql, ?array $params = null, ?array $types = null): void {
		$this->anzahl++;
		// Auf das Wesentliche kuerzen, damit gleichartige Abfragen zusammenfallen.
		$kurz = \preg_replace('/\s+/', ' ', (string)$sql);
		$kurz = \preg_replace('/`?\*PREFIX\*`?/', '', $kurz);
		$kurz = \substr($kurz, 0, 70);
		$this->nachMuster[$kurz] = ($this->nachMuster[$kurz] ?? 0) + 1;
	}

	public function stopQuery(): void {
	}
}

$verbindung = \OC::$server->getDatabaseConnection();
$zaehler = new Zaehler();
$verbindung->getConfiguration()->setSQLLogger($zaehler);

/** @var \OCA\Dashboard\Service\FeedService $dienst */
$dienst = \OC::$server->query(\OCA\Dashboard\Service\FeedService::class);

$messungen = [];
$messen = static function (string $name, callable $was) use ($zaehler, &$messungen): void {
	$vorher = $zaehler->anzahl;
	$start = \microtime(true);
	$ergebnis = $was();
	$dauer = (\microtime(true) - $start) * 1000;
	$messungen[$name] = [
		'abfragen' => $zaehler->anzahl - $vorher,
		'ms'       => \round($dauer, 1),
		'eintraege' => \is_array($ergebnis)
			? (isset($ergebnis['entries']) ? \count($ergebnis['entries']) : \count($ergebnis))
			: 0,
	];
};

// Einmal warmlaufen lassen: der erste Zugriff baut Mounts und Cache auf, das
// gehoert nicht zur gemessenen Arbeit.
$dienst->getRecent($benutzer, 4);
$zaehler->anzahl = 0;
$zaehler->nachMuster = [];

$messen('getRecent(4)', static fn () => $dienst->getRecent($benutzer, 4));
$messen('getPinned(8)', static fn () => $dienst->getPinned($benutzer, 8));
$messen('getRootListing(8)', static fn () => $dienst->getRootListing($benutzer, 8));
$messen('getSubstituteActivity(8)', static fn () => $dienst->getSubstituteActivity($benutzer, 8));

echo "\n--- Start-Ansicht, Abfragen je Quelle (Benutzer: $benutzer) ---\n";
$summe = 0;
foreach ($messungen as $name => $m) {
	\printf(
		"  %-26s %5d Abfragen  %8s ms  %2d Eintraege\n",
		$name,
		$m['abfragen'],
		$m['ms'],
		$m['eintraege']
	);
	$summe += $m['abfragen'];
}
\printf("  %-26s %5d\n", 'SUMME', $summe);

echo "\n  Haeufigste Abfragen:\n";
\arsort($zaehler->nachMuster);
$i = 0;
foreach ($zaehler->nachMuster as $muster => $anzahl) {
	if ($i++ >= 6) {
		break;
	}
	\printf("    %4dx  %s\n", $anzahl, $muster);
}
echo "\n";
