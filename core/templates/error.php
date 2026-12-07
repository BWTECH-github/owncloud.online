<?php
/*
 * Fehlerseite ohne Schale (Layouts „guest“ und „error“). Inhalt und Rückweg aus
 * error.part.php; $_['wege'] ersetzt den Standardweg (Start bzw. Anmeldung).
 */
$fehler = [];
foreach ($_['errors'] as $error) {
	$fehler[] = [(string)$error['error'], isset($error['hint']) ? (string)$error['hint'] : ''];
}
print_unescaped($this->inc('error.part', ['app' => 'core', 'fehler' => $fehler]));
