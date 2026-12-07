<?php
/**
 *
 * Einheitlicher owncloud.online E-Mail-Footer (Signatur). Gruss + Slogan sind
 * uebersetzbar ($l->t -> folgt der Sprache).
 *
 * Die Pflichtangaben der BW-Tech GmbH (Anschrift, Geschaeftsfuehrer, Register,
 * USt-ID) stehen nur in Mails aus dem SaaS-Betrieb der BW-Tech GmbH. Den gibt
 * es nur in den SaaS-Builds (lib/private/Saas); dort zaehlt
 * 'bwtech.saas.enabled' (fehlt der Eintrag, gilt SaaS). Selbst betriebene
 * Installationen, Partner und MSP bekommen eine neutrale Signatur: Name,
 * Slogan und Adresse der eigenen Instanz bzw. des eigenen Themes.
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-06-25.
 * Changes:
 *   - use BW-TECH brand red #e6374b in the signature footer
 *   - unified BW-TECH signature footer, drop casual Cheers sign-off
 *   - Name im Gruß maskieren (t() setzt Parameter unmaskiert ein)
 *   - trägt die Instanz einen eigenen Namen, bezieht sich der Marken-Satz
 *     ausdrücklich auf owncloud.online statt auf diesen Namen
 *   - Farben mit ausreichendem Kontrast auf Weiß bei 12 Pixeln (WCAG 1.4.3):
 *     Markenrot #d6283c statt #e6374b (4,97 statt 4,19:1), Verweise in
 *     --oco-teal-ink #00806b statt #00b596 (4,88 statt 2,61:1)
 *   - 2026-12-05: Anschrift und Register der BW-Tech GmbH nur im SaaS-Betrieb
 *     der BW-Tech GmbH, sonst neutrale Signatur (Rückmeldung von Partnern)
 */
$bwtechSaas = \class_exists(\OC\Saas\OperatorSettingsPolicy::class)
	&& \OC::$server->getConfig()->getSystemValue('bwtech.saas.enabled', true) === true;
?>
<?php p($l->t('Best regards,')); ?><br>
<?php print_unescaped($l->t('your %s Team', [\OCP\Util::sanitizeHTML($theme->getName())])); ?>
<br><br>
<strong><?php p($theme->getName()); ?></strong> &ndash; <?php p($theme->getSlogan()); ?>
<br><br>
<?php if (!$bwtechSaas) { ?>
<a href="<?php p($theme->getBaseUrl()); ?>" style="color:#00806b;"><?php p($theme->getBaseUrl()); ?></a>
<?php } else { ?>
<?php if (\strcasecmp($theme->getName(), 'owncloud.online') !== 0) { ?>
<strong>owncloud.online</strong><br>
<?php } ?>
<?php p($l->t('A trademark of')); ?><br>
<span style="color:#d6283c;font-weight:bold;">BW-TECH GMBH</span><br>
IT Service für Systemintegration und Datensicherheit<br>
Albert-Bassermann-Strasse 31, D-68782 Brühl<br>
Telefon: +49 6202 95323 - 41 / Fax: +49 6202 95323 &ndash; 99
<br><br>
<a href="https://www.bw-tech.de" style="color:#00806b;">https://www.bw-tech.de</a> / <a href="<?php p($theme->getBaseUrl()); ?>" style="color:#00806b;"><?php p($theme->getBaseUrl()); ?></a>
<br><br>
<span style="color:#5b6675;">
Geschäftsführer: Thomas Wuckel | Frank Böttcher<br>
Registergericht: Mannheim . Registernummer: HRB 704981<br>
Ust-ID-Nr.: DE261314735&nbsp;&nbsp;Steuer-Nr.: 43004/12609
</span>
<?php } ?>
