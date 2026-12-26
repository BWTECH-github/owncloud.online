<?php
/**
 * @copyright Copyright (c) 2026, BW-Tech GmbH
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
 */

namespace OC\Http\Client;

use OCP\IConfig;

/**
 * Führt ein Rechnername nach draußen, oder zurück auf diesen Rechner und in das
 * Netz dahinter?
 *
 * Zwei Stellen fragen das: föderierte Freigaben immer (die Adresse bestimmt die
 * Gegenstelle, \OCA\Files_Sharing\External\Manager), externe Speicher nur mit
 * 'files_external_allow_local_hosts' => false (die Adresse bestimmt, wer
 * einbinden darf). Welche Ports und welche Ausnahmen gelten, entscheidet der
 * Aufrufer.
 *
 * Ein Objekt merkt sich aufgelöste Namen, also je Anfrage oder je Speicher eins.
 */
class PublicAddressCheck {
	/**
	 * Aufgeloeste Namen dieser Anfrage, Name => Adressliste. Verhindert, dass
	 * derselbe Name innerhalb eines Aufrufs mehrfach den Aufloeser beschaeftigt.
	 *
	 * @var array<string, string[]>
	 */
	private $resolvedHosts = [];

	/**
	 * Adressen der Netzwerkschnittstellen dieses Rechners, 4 oder 16 Byte lang.
	 *
	 * @var string[]|null null: noch nicht ermittelt
	 */
	private $ownAddresses;

	/**
	 * Netze, die nicht oeffentlich sind - sie fuehren zurueck in den Rechner
	 * selbst oder in das Netz dahinter. Ausgeschrieben statt ueber
	 * FILTER_FLAG_NO_PRIV_RANGE, weil dessen Liste Luecken hat; siehe
	 * isPublicAddress().
	 */
	private const BLOCKED_NETWORKS = [
		// IPv4
		'0.0.0.0/8',          // "dieses Netz", RFC 1122
		'10.0.0.0/8',         // privat, RFC 1918
		'100.64.0.0/10',      // Anbieter-NAT, RFC 6598 - gemessene Luecke
		'127.0.0.0/8',        // Rueckschleife
		'169.254.0.0/16',     // Link-Local, dort steht der Metadatendienst
		'172.16.0.0/12',      // privat, RFC 1918
		'192.0.0.0/24',       // IETF-Protokollzuweisungen, RFC 6890
		'192.0.2.0/24',       // Beispielnetz TEST-NET-1
		'192.168.0.0/16',     // privat, RFC 1918
		'198.18.0.0/15',      // Vergleichsmessungen, RFC 2544
		'198.51.100.0/24',    // Beispielnetz TEST-NET-2
		'203.0.113.0/24',     // Beispielnetz TEST-NET-3
		'224.0.0.0/4',        // Mehrfachsendung
		'240.0.0.0/4',        // reserviert, einschliesslich 255.255.255.255
		// IPv6 - eingebettete IPv4-Adressen sind schon zurückgeführt. Die
		// Liste folgt dem IANA-Register der Sonderadressen.
		'::ffff:0:0:0/96',    // übersetzte IPv4-Adressen, RFC 2765
		'64:ff9b:1::/48',     // NAT64 für den lokalen Gebrauch, RFC 8215
		'100::/64',           // Verwurf, RFC 6666
		'100:0:0:1::/64',     // Platzhalterpräfix, RFC 9780
		'2001::/23',          // IETF-Protokollzuweisungen, darunter Teredo; vergebene Netze beginnen bei 2001:200::
		'2001:db8::/32',      // Beispielnetz
		'3fff::/20',          // Beispielnetz, RFC 9637
		'5f00::/16',          // Segment Routing, RFC 9602
		'fc00::/7',           // eindeutig lokal
		'fe80::/10',          // Link-Local
		'fec0::/10',          // früher standortlokal, RFC 3879
		'ff00::/8',           // Mehrfachsendung
	];

	/**
	 * Die Prüfung für externe Speicher - oder null, solange sie in das eigene
	 * Netz zeigen dürfen (Schalter 'files_external_allow_local_hosts', Vorgabe
	 * true). Alles, was kein Ja ist, sperrt: occ speichert ohne --type=boolean
	 * den Text "false".
	 */
	public static function forExternalStorages(IConfig $config): ?self {
		$allowed = $config->getSystemValue('files_external_allow_local_hosts', true);
		return \filter_var($allowed, FILTER_VALIDATE_BOOLEAN) ? null : new self();
	}

	/**
	 * Zeigt die Angabe aus den Einstellungen eines externen Speichers nach
	 * draußen? Hinter dem Rechner können Port und Pfad stehen, davor http(s)://.
	 *
	 * Die Speicher lesen dieselbe Angabe verschieden: In "8.8.8.8#@127.0.0.1"
	 * ist der Rechner für parse_url() 8.8.8.8, für libsmbclient 127.0.0.1. Darum
	 * wird hier nichts gedeutet: Vor Port und Pfad darf nur ein Name oder eine
	 * Adresse stehen, siehe Client::asciiHost().
	 *
	 * @param string $location
	 * @param bool $mayHaveScheme Löst der Speicher das Schema selbst ab? SMB
	 *   verbände sich bei "http://8.8.8.8" mit einem Rechner namens "http".
	 */
	public function isOutside(string $location, bool $mayHaveScheme = false): bool {
		if ($mayHaveScheme) {
			$location = \preg_replace('#^https?://#i', '', $location);
		}
		return \preg_match('#^(\[[^\]]*\]|[^/:]+)(?::\d*)?(?:/.*)?\z#s', $location, $matches) === 1
			&& $this->getOutsideAddresses($matches[1]) !== null;
	}

	/**
	 * Darf ein externer Speicher diesen Rechner ansprechen, wenn das eigene Netz
	 * gesperrt ist?
	 *
	 * Auch die öffentlichen Adressen dieses Rechners sind gesperrt: Der Verkehr
	 * dorthin läuft über die Rückschleife an der Firewall vorbei, und Dienste
	 * hier halten die Anfrage für eine von innen.
	 *
	 * @param string $host Name oder Adresse, IPv6 in eckigen Klammern
	 * @return string[]|null null: nicht erlaubt; sonst die Adressen, an die sich
	 *   die Verbindung binden lässt - leer, wenn ein Proxy auflöst
	 */
	public function getOutsideAddresses(string $host): ?array {
		$addresses = $this->resolvePublicAddresses($host);
		return $addresses === null || $this->isOnThisMachine($addresses) ? null : $addresses;
	}

	/**
	 * Dasselbe für eine ganze Adresse; Signatur wie Client::REMOTE_CHECK.
	 *
	 * @param string $url
	 * @return string[]|null
	 */
	public function getOutsideAddressesOfUrl(string $url): ?array {
		$parts = \parse_url($url);
		$scheme = \is_array($parts) ? \strtolower($parts['scheme'] ?? '') : '';
		if (($scheme !== 'http' && $scheme !== 'https') || !isset($parts['host'])) {
			return null;
		}
		return $this->getOutsideAddresses($parts['host']);
	}

	/**
	 * Gehört eine dieser Adressen zu einer Netzwerkschnittstelle hier?
	 *
	 * @param string[] $addresses
	 * @param bool $all true: Gehören alle hierher?
	 * @return bool
	 */
	public function isOnThisMachine(array $addresses, bool $all = false): bool {
		if ($this->ownAddresses === null) {
			$this->ownAddresses = [];
			$interfaces = \function_exists('net_get_interfaces') ? @\net_get_interfaces() : false;
			foreach (\is_array($interfaces) ? $interfaces : [] as $interface) {
				foreach ($interface['unicast'] ?? [] as $entry) {
					$binary = @\inet_pton($entry['address'] ?? '');
					if ($binary !== false) {
						$this->ownAddresses[] = $binary;
					}
				}
			}
		}
		$found = 0;
		foreach ($addresses as $address) {
			$found += (int)\in_array(@\inet_pton($address), $this->ownAddresses, true);
		}
		return $all ? $found === \count($addresses) : $found > 0;
	}

	/**
	 * Die oeffentlichen Adressen eines Rechners - oder null, wenn er kein
	 * erlaubtes Ziel ist.
	 *
	 * @param string $host Name oder Adresse, IPv6 auch in eckigen Klammern
	 * @param bool $acceptInternal auch Adressen im eigenen Netz annehmen; nur
	 *   für die eigene Instanz, siehe \OCA\Files_Sharing\External\Manager
	 * @return string[]|null null: nicht erlaubt; leer: erlaubt, aber hier nicht
	 *   aufloesbar, weil ein Proxy aufloest
	 */
	public function resolvePublicAddresses(string $host, bool $acceptInternal = false): ?array {
		// Dieselbe Schreibweise, in der der HTTP-Client den Namen anfragt.
		$host = Client::asciiHost($host);
		if ($host === null) {
			return null;
		}
		if ($host[0] === '[') {
			// Eckige Klammern stehen nur um eine IPv6-Adresse. Früher fielen sie
			// von jedem Namen ab: "[ab.be]" wurde als "ab.be" geprüft, während
			// die HTTP-Bibliothek die Adresse in ihrer Schreibweise bekam.
			$host = \substr($host, 1, -1);
			if (\filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6) === false) {
				return null;
			}
		}

		if (\filter_var($host, FILTER_VALIDATE_IP) !== false) {
			return $this->isPublicAddress($host) ? [$host] : null;
		}

		// Ein Name kommt nur dann zur Aufloesung, wenn er ueberhaupt ein Name
		// sein kann. Das ist keine Kosmetik, sondern die Bremse gegen den
		// zweiten Weg desselben Angriffs - siehe isPossibleHostName().
		if (!$this->isPossibleHostName($host)) {
			return null;
		}

		// Namen aufloesen und JEDE Adresse pruefen: ein Name, der auch nur auf
		// eine private Adresse zeigt, ist kein Ziel fuer diesen Weg. Das faengt
		// den naheliegenden Umweg ab, dem Angreifer statt "127.0.0.1" einen
		// eigenen Namen mit A-Eintrag auf 127.0.0.1 zu geben.
		//
		// Je Anfrage wird derselbe Name hoechstens einmal aufgeloest.
		if (!isset($this->resolvedHosts[$host])) {
			$this->resolvedHosts[$host] = $this->resolveHostAddresses($host);
		}
		$addresses = $this->resolvedHosts[$host];

		if ($addresses === []) {
			// GESCHLOSSEN, nicht offen. Frueher stand hier "return true" mit
			// der Begruendung, ein nicht aufloesbarer Name sei ohnehin nicht
			// erreichbar. Das ist falsch, und es wurde gemessen:
			// metadata.google.internal kam so durch, weil PHPs Aufloeser
			// nichts lieferte - curl haette es danach mit seinem eigenen Weg
			// versucht. Wer hier nichts findet, hat auch nichts zu
			// foederieren.
			//
			// EINE Ausnahme, und sie ist keine Luecke: Steht ein Proxy in der
			// Konfiguration, loest nicht dieser Rechner auf, sondern der
			// Proxy - dann sagt das Schweigen des hiesigen Aufloesers nichts
			// ueber die Erreichbarkeit, und geschlossen zu bleiben wuerde
			// Foederation hinter einem Proxy stillschweigend abschalten. Die
			// Sperre fuer Adressen und fremde Ports gilt weiter, und sie ist
			// die, die den Portscanner verhindert.
			return $this->hasHttpProxy() ? [] : null;
		}
		foreach ($addresses as $address) {
			if (!$acceptInternal && !$this->isPublicAddress($address)) {
				return null;
			}
		}
		// Hinter einem Proxy baut nicht dieser Rechner die Verbindung auf: Die
		// hier gefundenen Adressen sind geprueft, aber nichts, woran sich die
		// Verbindung binden liesse.
		return $this->hasHttpProxy() ? [] : $addresses;
	}

	/**
	 * Laeuft der ausgehende Verkehr ueber einen Proxy?
	 *
	 * @return bool
	 */
	private function hasHttpProxy(): bool {
		try {
			$proxy = \OC::$server->getConfig()->getSystemValue('proxy', null);
		} catch (\Throwable $e) {
			return false;
		}
		return \is_string($proxy) && $proxy !== '';
	}

	/**
	 * Kann diese Zeichenkette ueberhaupt ein Rechnername im Netz sein?
	 *
	 * DER ZWEITE ANGRIFF, gemessen: Die Namensaufloesung selbst ist der teure
	 * Teil. Fuer Eingaben, die der Aufloeser nicht beantwortet, kostete jeder
	 * Aufruf 10,0-10,2 s (zwei Versuche zu je 5 s), und die Route ist
	 * unangemeldet erreichbar - damit war die Haertung selbst zum
	 * Erschoepfungsweg geworden, und das Zeitorakel von 0,33 s auf 10 s
	 * gewachsen statt zu verschwinden. Belegt an 127.1 (10,039 s),
	 * 2130706433 (10,024 s), 0177.0.0.1 (10,100 s), 2852039166 (10,171 s).
	 *
	 * Genau diese vier Eingaben sind Kurzschreibweisen einer IPv4-Adresse,
	 * keine Namen. Wer sie abweist, bevor der Aufloeser gefragt wird, nimmt
	 * dem Angriff die Kosten. Die Regeln stammen aus RFC 1123 Abschnitt 2.1
	 * und RFC 3696 Abschnitt 2:
	 *
	 *   - hoechstens 253 Zeichen, Punkte trennen Marken zu je 1-63 Zeichen aus
	 *     Buchstaben, Ziffern und Bindestrich, nicht am Rand. Dazu der
	 *     Unterstrich: Die Norm kennt ihn in Rechnernamen nicht, das DNS schon,
	 *     und es gibt Server mit solchen Namen;
	 *   - mindestens zwei Marken - ein Foederationspartner steht unter einem
	 *     vollstaendigen Namen. Das schliesst zugleich "localhost" und andere
	 *     Einwortnamen des eigenen Netzes aus, ohne zu fragen;
	 *   - die letzte Marke ist eine oberste Domaene: mindestens zwei Zeichen,
	 *     beginnt mit einem Buchstaben, besteht also nicht nur aus Ziffern.
	 *     Daran scheitern 127.1 und 0177.0.0.1.
	 *
	 * @param string $host bereits kleingeschrieben
	 * @return bool
	 */
	public function isPossibleHostName(string $host): bool {
		// Der abschliessende Punkt der Wurzel ist erlaubt und traegt nichts bei.
		$host = \rtrim($host, '.');
		if ($host === '' || \strlen($host) > 253) {
			return false;
		}
		$labels = \explode('.', $host);
		if (\count($labels) < 2) {
			return false;
		}
		foreach ($labels as $label) {
			if (\preg_match('/^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/', $label) !== 1) {
				return false;
			}
		}
		$tld = \end($labels);
		return \strlen($tld) >= 2 && \preg_match('/^[a-z][a-z0-9-]*$/', $tld) === 1;
	}

	/**
	 * Alle Adressen eines Namens, IPv4 und IPv6.
	 *
	 * Bevorzugt wird socket_addrinfo_lookup(): das ist EIN getaddrinfo() ueber
	 * beide Familien - derselbe Weg, den auch curl spaeter nimmt, also
	 * dieselbe Sicht auf /etc/hosts und die Aufloeser-Kette, und nur eine
	 * Wartezeit statt zweier. Der frueher genutzte Doppelgriff
	 * gethostbynamel() + dns_get_record(DNS_AAAA) verdoppelte im Fehlerfall
	 * genau die Wartezeit, um die es geht.
	 *
	 * @param string $host
	 * @return string[] leer, wenn nichts ermittelbar war
	 */
	private function resolveHostAddresses(string $host): array {
		$addresses = [];

		if (\function_exists('socket_addrinfo_lookup')) {
			$infos = @\socket_addrinfo_lookup($host, null, ['ai_socktype' => SOCK_STREAM]);
			if (!\is_array($infos) || $infos === []) {
				// Der Aufloeser hat geantwortet, und die Antwort ist leer.
				return [];
			}
			foreach ($infos as $info) {
				$explained = @\socket_addrinfo_explain($info);
				if (!\is_array($explained) || !isset($explained['ai_addr'])) {
					continue;
				}
				// sin_addr bei IPv4, sin6_addr bei IPv6.
				foreach (['sin_addr', 'sin6_addr'] as $key) {
					if (isset($explained['ai_addr'][$key])) {
						$addresses[] = $explained['ai_addr'][$key];
						break;
					}
				}
			}
			if ($addresses !== []) {
				return \array_values(\array_unique($addresses));
			}
			// Eintraege da, aber keine lesbare Adresse darin: nicht
			// stillschweigend sperren, sondern den alten Weg gehen.
		}

		// Rueckfallweg fuer Instanzen ohne ext-sockets.
		if (\function_exists('gethostbynamel')) {
			$v4 = \gethostbynamel($host);
			if (\is_array($v4)) {
				$addresses = $v4;
			}
		}
		// AAAA nur, wenn der Aufloeser eben geantwortet hat. Schweigt er,
		// liefe die zweite Frage in dieselbe Wartezeit - und das Ergebnis
		// waere so oder so "nichts gefunden", also abgelehnt.
		if ($addresses !== [] && \function_exists('dns_get_record')) {
			foreach (@\dns_get_record($host, DNS_AAAA) ?: [] as $record) {
				if (isset($record['ipv6'])) {
					$addresses[] = $record['ipv6'];
				}
			}
		}
		return \array_values(\array_unique($addresses));
	}

	/**
	 * Oeffentlich routbare Adresse?
	 *
	 * Frueher stand hier allein FILTER_FLAG_NO_PRIV_RANGE |
	 * FILTER_FLAG_NO_RES_RANGE. Das laesst Luecken, von denen eine gemessen
	 * wurde: 100.64.0.1 (RFC 6598, der Bereich der Anbieter-NAT, 100.64/10)
	 * kam durch. Genauso fehlen der Bereich fuer Vergleichsmessungen
	 * (198.18/15), die Beispielnetze und die Mehrfachsendungen ab 224.0.0.0.
	 * Darum steht die Liste hier ausgeschrieben statt in zwei Schaltern.
	 *
	 * IPv6 mit eingebetteter IPv4-Adresse - ::ffff:127.0.0.1, 2002:7f00:1::,
	 * 64:ff9b::7f00:1 - wird auf die IPv4-Adresse zurueckgefuehrt und dann
	 * gegen dieselbe Liste geprueft; sonst waere jede Sperre mit einer
	 * anderen Schreibweise zu umgehen.
	 *
	 * @param string $address
	 * @return bool
	 */
	public function isPublicAddress(string $address): bool {
		if (\filter_var($address, FILTER_VALIDATE_IP) === false) {
			return false;
		}
		$binary = @\inet_pton($address);
		if ($binary === false) {
			return false;
		}
		if (\strlen($binary) === 16) {
			$embedded = $this->extractEmbeddedIpv4($binary);
			if ($embedded !== null) {
				$binary = $embedded;
			}
		}
		foreach (self::BLOCKED_NETWORKS as $cidr) {
			if ($this->isInNetwork($binary, $cidr)) {
				return false;
			}
		}
		return true;
	}

	/**
	 * Die IPv4-Adresse aus einer IPv6-Schreibweise, die eine traegt.
	 *
	 * @param string $binary 16 Byte
	 * @return string|null 4 Byte, oder null wenn keine eingebettet ist
	 */
	private function extractEmbeddedIpv4(string $binary): ?string {
		// ::a.b.c.d - schliesst :: und ::1 ein.
		if (\strncmp($binary, \str_repeat("\x00", 12), 12) === 0) {
			return \substr($binary, 12, 4);
		}
		// ::ffff:a.b.c.d
		if (\strncmp($binary, \str_repeat("\x00", 10) . "\xff\xff", 12) === 0) {
			return \substr($binary, 12, 4);
		}
		// 64:ff9b::a.b.c.d (NAT64, RFC 6052)
		if (\strncmp($binary, "\x00\x64\xff\x9b" . \str_repeat("\x00", 8), 12) === 0) {
			return \substr($binary, 12, 4);
		}
		// 2002:aabb:ccdd:: (6to4, RFC 3056)
		if (\strncmp($binary, "\x20\x02", 2) === 0) {
			return \substr($binary, 2, 4);
		}
		return null;
	}

	/**
	 * Liegt die Adresse im angegebenen Netz?
	 *
	 * @param string $binary 4 oder 16 Byte aus inet_pton()
	 * @param string $cidr Netz/Praefixlaenge
	 * @return bool
	 */
	private function isInNetwork(string $binary, string $cidr): bool {
		$slash = \strrpos($cidr, '/');
		$network = @\inet_pton(\substr($cidr, 0, $slash));
		if ($network === false || \strlen($network) !== \strlen($binary)) {
			return false;
		}
		$bits = (int)\substr($cidr, $slash + 1);
		$fullBytes = \intdiv($bits, 8);
		if ($fullBytes > 0 && \strncmp($binary, $network, $fullBytes) !== 0) {
			return false;
		}
		$restBits = $bits % 8;
		if ($restBits === 0) {
			return true;
		}
		$mask = \chr(0xff << (8 - $restBits) & 0xff);
		return ($binary[$fullBytes] & $mask) === ($network[$fullBytes] & $mask);
	}
}
