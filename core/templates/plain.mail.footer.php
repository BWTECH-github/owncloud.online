<?php
/**
 *
 * Einheitlicher owncloud.online Plaintext-E-Mail-Footer (Signatur). Gruss +
 * Slogan folgen der Sprache ($l->t). Die Pflichtangaben der BW-Tech GmbH nur
 * im SaaS-Betrieb der BW-Tech GmbH, sonst neutral - wie html.mail.footer.php.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-06-25.
 * Changes:
 *   - unified BW-TECH signature footer, drop casual Cheers sign-off
 *   - trägt die Instanz einen eigenen Namen, bezieht sich der Marken-Satz
 *     ausdrücklich auf owncloud.online statt auf diesen Namen
 *   - 2026-12-05: Anschrift und Register der BW-Tech GmbH nur im SaaS-Betrieb
 *     der BW-Tech GmbH, sonst neutrale Signatur (Rückmeldung von Partnern)
 */
$bwtechSaas = \class_exists(\OC\Saas\OperatorSettingsPolicy::class)
	&& \OC::$server->getConfig()->getSystemValue('bwtech.saas.enabled', true) === true;
p($l->t('Best regards,'));
p("\n");
p($l->t('your %s Team', [$theme->getName()]));
p("\n\n");
p($theme->getName() . ' - ' . $theme->getSlogan());
p("\n\n");
if (!$bwtechSaas) {
	p($theme->getBaseUrl());
	return;
}
if (\strcasecmp($theme->getName(), 'owncloud.online') !== 0) {
	p("owncloud.online\n");
}
p($l->t('A trademark of'));
p("\nBW-TECH GMBH");
p("\nIT Service für Systemintegration und Datensicherheit");
p("\nAlbert-Bassermann-Strasse 31, D-68782 Brühl");
p("\nTelefon: +49 6202 95323 - 41 / Fax: +49 6202 95323 – 99");
p("\n\nhttps://www.bw-tech.de / " . $theme->getBaseUrl());
p("\n\nGeschäftsführer: Thomas Wuckel | Frank Böttcher");
p("\nRegistergericht: Mannheim . Registernummer: HRB 704981");
p("\nUst-ID-Nr.: DE261314735  Steuer-Nr.: 43004/12609");
