<?php
/**
 * @author Lukas Reschke <lukas@statuscode.ch>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 *
 * @copyright Copyright (c) 2018, ownCloud GmbH
 * @license AGPL-3.0
 *
 * This code is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License, version 3,
 * as published by the Free Software Foundation.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License, version 3,
 * along with this program.  If not, see <http://www.gnu.org/licenses/>
 *
 * @copyright Copyright (c) 2026, BW-Tech GmbH
 *
 * Modified by BW-Tech GmbH on 2026-12-29.
 * Changes:
 *   - refuse addresses whose domain is longer than any domain
 *   - set the iMIP calendar body content type correctly
 *   - render HTML mail bodies as multipart/alternative instead of attachments
 *   - PHP 8.4 compatibility and owncloud.online design integration
 *   - php8.3 (#41449)
 */

namespace OC\Mail;

use Symfony\Component\Mime\Address;
use Symfony\Component\Mime\Email;
use Symfony\Component\Mime\Exception\RfcComplianceException;
use Symfony\Component\Mime\Part\DataPart;

/**
 * Class Message provides a wrapper around SwiftMail
 *
 * @package OC\Mail
 */
class Message {
	/**
	 * Name, unter dem das Mail-Logo am Rumpf haengt.
	 *
	 * Der gemeinsame Mailkopf (core/templates/html.mail.header.php) schreibt
	 * `src="cid:oco-mail-logo"`; wer den Wert hier aendert, muss ihn dort
	 * mitziehen.
	 */
	public const LOGO_CID = 'oco-mail-logo';

	/** @var Email */
	private $email;

	/** @var bool Verhindert, dass ein zweiter setHtmlBody() das Logo doppelt anhaengt. */
	private $logoHaengtAn = false;

	/**
	 * @param Email $email
	 */
	public function __construct(Email $email) {
		$this->email = $email;
	}

	/**
	 * Sucht die Datei des Mail-Logos im Dateisystem.
	 *
	 * Gleiche Reihenfolge wie OC\URLGenerator::getImagePath(): erst das Theme,
	 * dann der Kern, und je Ort .gif vor .png. Der Pfad kommt bewusst NICHT aus
	 * dem HTML-Rumpf - der traegt an anderer Stelle Fremdtext (etwa die
	 * persoenliche Notiz einer Freigabe), und ein daraus gelesener Pfad waere
	 * ein Weg, beliebige Dateien des Servers an eine Mail zu haengen.
	 *
	 * @return string|null
	 */
	private static function findeLogo() {
		$orte = [];
		try {
			$theme = \OC::$server->getThemeService()->getTheme();
			if ($theme->getDirectory() !== '') {
				$orte[] = $theme->getBaseDirectory() . '/' . $theme->getDirectory() . '/core/img/';
			}
		} catch (\Throwable $e) {
			// Ohne Theme-Dienst (Unit-Test, fruehe Bootphase) bleibt der Kern.
		}
		$orte[] = \OC::$SERVERROOT . '/core/img/';

		foreach ($orte as $ort) {
			foreach (['logo-mail.gif', 'logo-mail.png'] as $name) {
				if (\is_file($ort . $name)) {
					return $ort . $name;
				}
			}
		}
		return null;
	}

	/**
	 * Adresse des Mail-Logos auf der Instanz - der Rueckfall fuer setBody().
	 *
	 * @return string
	 */
	private static function logoAdresse() {
		try {
			$erzeuger = \OC::$server->getURLGenerator();
			return $erzeuger->getAbsoluteURL($erzeuger->imagePath('', 'logo-mail.gif'));
		} catch (\Throwable $e) {
			return '';
		}
	}

	/**
	 * SwiftMailer does currently not work with IDN domains, this function therefore converts the domains
	 * FIXME: Remove this once SwiftMailer supports IDN
	 *
	 * @param array $addresses Array of mail addresses, key will get converted
	 * @return array Converted addresses if `idn_to_ascii` exists
	 */
	protected function convertAddresses($addresses, bool $asAddressObjects = false) {
		$converter = function ($email, $name) {
			if(\is_int($email)) {
				return new Address($name);
			}

			if($name === null) {
				return new Address($email);
			}

			return new Address($email, $name);
		};

		if (!\function_exists('idn_to_ascii')) {
			return $asAddressObjects ? Address::createArray(array_map($converter, array_keys($addresses), array_values($addresses))) : $addresses;
		}

		$convertedAddresses = [];

		foreach ($addresses as $email => $readableName) {
			if (!\is_numeric($email)) {
				$convertedAddresses[$this->convertDomain($email)] = $readableName;
			} else {
				$convertedAddresses[$email] = $this->convertDomain($readableName);
			}
		}

		return $asAddressObjects ? Address::createArray(array_map($converter, array_keys($convertedAddresses), array_values($convertedAddresses))) : $convertedAddresses;
	}

	/**
	 * Convert the domain part of a single address to ASCII (punycode).
	 *
	 * An address without a domain part ('hausmeister', 'foo@') or with a domain
	 * idn_to_ascii() rejects is returned unchanged: converting it used to raise
	 * 'Undefined array key 1' and a ValueError from idn_to_ascii('') - an Error
	 * no caller's catch (\Exception) sees. Symfony's Address rejects such an
	 * address afterwards with a regular RfcComplianceException.
	 *
	 * The domain starts after the last '@': a quoted local part may contain
	 * one itself ('"a@b"@example.com').
	 *
	 * @param string $address
	 * @return string
	 * @throws RfcComplianceException the domain is longer than any domain
	 */
	private function convertDomain($address) {
		$address = (string)$address;
		$at = \strrpos($address, '@');
		if ($at === false || $at === \strlen($address) - 1) {
			return $address;
		}
		$name = \substr($address, 0, $at);
		$domain = \substr($address, $at + 1);
		// symfony/mime lehnte so eine Adresse auch ab. Die Umwandlung davor
		// kostet aber Rechenzeit, die mit dem Quadrat der Länge wächst, und ein
		// Termin darf jede Adresse nennen.
		if (\mb_strlen($domain, 'UTF-8') > 255) {
			throw new RfcComplianceException('The mail address has a domain that is longer than any domain.');
		}
		if (\defined('INTL_IDNA_VARIANT_UTS46')) {
			$converted = \idn_to_ascii($domain, 0, INTL_IDNA_VARIANT_UTS46);
		} else {
			$converted = \idn_to_ascii($domain);
		}
		return $name . '@' . ($converted === false ? $domain : $converted);
	}

	/**
	 * Set the from address of this message.
	 *
	 * If no "From" address is used \OC\Mail\Mailer will use mail_from_address and mail_domain from config.php
	 *
	 * @param array $addresses Example: array('sender@domain.org', 'other@domain.org' => 'A name')
	 * @return $this
	 */
	public function setFrom(array $addresses) {
		$addresses = $this->convertAddresses($addresses, true);
		$this->email->from(...$addresses);
		return $this;
	}

	/**
	 * Get the from address of this message.
	 *
	 * @return array
	 */
	public function getFrom() {
		return $this->email->getFrom();
	}

	/**
	 * Set the Reply-To address of this message
	 *
	 * @param array $addresses
	 * @return $this
	 */
	public function setReplyTo(array $addresses) {
		$addresses = $this->convertAddresses($addresses, true);

		$this->email->replyTo(...$addresses);
		return $this;
	}

	/**
	 * Returns the Reply-To address of this message
	 *
	 * @return array
	 */
	public function getReplyTo() {
		return $this->email->getReplyTo();
	}

	/**
	 * Set the to addresses of this message.
	 *
	 * @param array $recipients Example: array('recipient@domain.org', 'other@domain.org' => 'A name')
	 * @return $this
	 */
	public function setTo(array $recipients) {
		$recipients = $this->convertAddresses($recipients, true);

		$this->email->to(...$recipients);
		return $this;
	}

	/**
	 * Get the to address of this message.
	 *
	 * @return array
	 */
	public function getTo() {
		return $this->email->getTo();
	}

	/**
	 * Set the CC recipients of this message.
	 *
	 * @param array $recipients Example: array('recipient@domain.org', 'other@domain.org' => 'A name')
	 * @return $this
	 */
	public function setCc(array $recipients) {
		$recipients = $this->convertAddresses($recipients, true);

		$this->email->cc(...$recipients);
		return $this;
	}

	/**
	 * Get the cc address of this message.
	 *
	 * @return array
	 */
	public function getCc() {
		return $this->email->getCc();
	}

	/**
	 * Set the BCC recipients of this message.
	 *
	 * @param array $recipients Example: array('recipient@domain.org', 'other@domain.org' => 'A name')
	 * @return $this
	 */
	public function setBcc(array $recipients) {
		$recipients = $this->convertAddresses($recipients, true);

		$this->email->bcc(...$recipients);
		return $this;
	}

	/**
	 * Get the Bcc address of this message.
	 *
	 * @return array
	 */
	public function getBcc() {
		return $this->email->getBcc();
	}

	/**
	 * Set the subject of this message.
	 *
	 * @param $subject
	 * @return $this
	 */
	public function setSubject($subject) {
		$this->email->subject($subject);
		return $this;
	}

	/**
	 * Get the from subject of this message.
	 *
	 * @return string
	 */
	public function getSubject() {
		return $this->email->getSubject();
	}

	/**
	 * Set the plain-text body of this message.
	 *
	 * @param string $body
	 * @return $this
	 */
	public function setPlainBody($body) {
		$this->email->text($body);
		return $this;
	}

	/**
	 * Get the plain body of this message.
	 *
	 * @return string
	 */
	public function getPlainBody() {
		return $this->email->getBody();
	}

	/**
	 * Set the HTML body of this message. Consider also sending a plain-text body instead of only an HTML one.
	 *
	 * addPart(new DataPart(...)) würde das HTML als Attachment anhängen
	 * (DataPart setzt Content-Disposition: attachment) statt es als
	 * multipart/alternative-Body zu rendern — html() ist der kanonische Weg.
	 *
	 * @param string $body
	 * @return $this
	 */
	public function setHtmlBody($body) {
		$this->email->html($this->logoEinbetten($body));
		return $this;
	}

	/**
	 * Haengt das Mail-Logo an den Rumpf, wenn dieser den Marker traegt.
	 *
	 * Vorher stand im Kopf die absolute Adresse der Instanz. Das Bild blieb
	 * damit bei jedem Empfaenger leer, der die Instanz nicht erreicht - hinter
	 * dem Firmennetz, im Webmailer, bei selbst ausgestelltem Zertifikat - und
	 * genau so kam die Einladung am 15.09.2026 an. Als Anhang mit Content-ID
	 * ist das Bild Teil der Mail und braucht keine Verbindung zum Server.
	 *
	 * Ein data:-URI waere der kuerzere Weg, wird aber von Gmail und Outlook
	 * nicht geladen.
	 *
	 * @param string $body
	 * @return string
	 */
	private function logoEinbetten($body) {
		if ($this->logoHaengtAn || \strpos((string)$body, 'cid:' . self::LOGO_CID) === false) {
			return $body;
		}
		$datei = self::findeLogo();
		if ($datei === null) {
			// Kommt nur vor, wenn die Auslieferung unvollstaendig ist. Dann
			// bleibt der Verweis leer und der alt-Text traegt den Namen.
			return $body;
		}
		$this->email->embedFromPath($datei, self::LOGO_CID);
		$this->logoHaengtAn = true;
		return $body;
	}

	/**
	 * Get's the underlying SwiftMessage
	 * @deprecated Use getMessage() instead.
	 * @return Email
	 */
	public function getSwiftMessage() {
		return $this->getMessage();
	}

	/**
	 * Get's the underlying SwiftMessage
	 * @return Email
	 */
	public function getMessage() {
		return $this->email;
	}

	/**
	 * @param string $body
	 * @param string $contentType
	 * @return $this
	 */
	public function setBody($body, $contentType) {
		// Symfony's Email::text()/html() force text/plain resp. text/html, and
		// the previous Email::text($body, $contentType) call silently used the
		// content type as the charset. Build the body part ourselves so an
		// explicit content type -- notably the iMIP 'text/calendar; method=...'
		// used for calendar invitations -- keeps its media type and parameters.
		$segments = \explode(';', $contentType);
		$mediaType = \trim(\array_shift($segments));
		$subtype = \explode('/', $mediaType, 2)[1] ?? 'plain';
		$charset = 'utf-8';
		$parameters = [];
		foreach ($segments as $segment) {
			if (\strpos($segment, '=') === false) {
				continue;
			}
			[$key, $value] = \explode('=', $segment, 2);
			$key = \strtolower(\trim($key));
			$value = \trim($value, " \"");
			if ($key === 'charset') {
				$charset = $value;
			} else {
				$parameters[$key] = $value;
			}
		}
		if ($subtype === 'html') {
			// setBody() ersetzt den ganzen Rumpf, ein angehaengtes Bild waere
			// danach nicht mehr erreichbar. Auf diesem Weg bleibt deshalb die
			// Adresse der Instanz stehen - schwaecher als der Anhang aus
			// setHtmlBody(), aber kein toter Verweis.
			$body = \str_replace('cid:' . self::LOGO_CID, self::logoAdresse(), (string)$body);
		}
		$part = new \Symfony\Component\Mime\Part\TextPart($body, $charset, $subtype);
		if ($parameters !== []) {
			$part->getHeaders()->addParameterizedHeader('Content-Type', $mediaType, $parameters);
		}
		$this->email->setBody($part);
		return $this;
	}
}
