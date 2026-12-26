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

namespace Test\Http\Client;

use OC\Http\Client\PublicAddressCheck;
use OCP\IConfig;
use Test\TestCase;

/**
 * Welche Rechner liegen draußen? Die Regeln für föderierte Freigaben (Ports,
 * eigene Instanz) prüft \OCA\Files_Sharing\Tests\External\ManagerTest.
 */
class PublicAddressCheckTest extends TestCase {
	/** @var PublicAddressCheck */
	private $check;

	protected function setUp(): void {
		parent::setUp();
		$this->check = new PublicAddressCheck();
		// Kein Test fragt den Auflöser des Rechners.
		$this->preset('resolvedHosts', [
			'partner.example' => ['8.8.8.8', '2001:4860:4860::8888'],
			'inside.example' => ['10.0.0.5'],
			'both.example' => ['8.8.8.8', '10.0.0.5'],
			'this.example' => ['8.8.4.4'],
			'unknown.example' => [],
			'xn--mnchen-3ya.example' => ['8.8.8.8'],
		]);
		$this->preset('ownAddresses', \array_map('inet_pton', ['127.0.0.1', '8.8.4.4']));
	}

	private function preset(string $name, array $value): void {
		$property = new \ReflectionProperty(PublicAddressCheck::class, $name);
		$property->setAccessible(true);
		$property->setValue($this->check, $value);
	}

	public function providesHostNameShape() {
		return [
			// Diese Formen duerfen den Aufloeser erreichen.
			['owncloud.com', true],
			['cloud.example.org', true],
			['a-b.example.co.uk', true],
			['owncloud.com.', true],
			// kein Rechnername nach Norm, im DNS aber möglich und in Gebrauch
			['my_cloud.example.org', true],
			['_cloud.example.org', true],
			// Diese nicht - jede Frage waere verschenkte Wartezeit auf einer
			// unangemeldeten Route.
			['127.1', false],
			['0177.0.0.1', false],
			['2130706433', false],
			['localhost', false],
			['beispiel.123', false],
			['beispiel.a', false],
			['beispiel.a_b', false],
			['-anfang.example.org', false],
			['ende-.example.org', false],
			['leer..example.org', false],
			[\str_repeat('a', 250) . '.example.org', false],
		];
	}

	/**
	 * Das Tor vor der Namensaufloesung. Es entscheidet ueber die Wartezeit
	 * einer oeffentlichen Route, deshalb hat es eigene Proben.
	 *
	 * @dataProvider providesHostNameShape
	 * @param string $host
	 * @param bool $expected
	 */
	public function testHostNameShape($host, $expected): void {
		$this->assertSame($expected, $this->check->isPossibleHostName($host), $host);
	}

	public function providesAddressReachability() {
		return [
			// Oeffentlich routbar.
			['8.8.8.8', true],
			['1.1.1.1', true],
			['93.184.216.34', true],
			['2606:4700:4700::1111', true],
			// Nicht routbar oder zurueck in das eigene Netz.
			['0.0.0.0', false],
			['10.1.2.3', false],
			['100.64.0.1', false],
			['100.127.255.255', false],
			['100.128.0.1', true],
			['127.0.0.1', false],
			['169.254.169.254', false],
			['172.16.0.1', false],
			['172.32.0.1', true],
			['192.0.0.1', false],
			['192.0.2.1', false],
			['192.168.1.1', false],
			['198.18.0.1', false],
			['198.20.0.1', true],
			['198.51.100.1', false],
			['203.0.113.1', false],
			['224.0.0.1', false],
			['240.0.0.1', false],
			['255.255.255.255', false],
			['::', false],
			['::1', false],
			['::ffff:127.0.0.1', false],
			['::ffff:8.8.8.8', true],
			['2002:7f00:1::', false],
			['64:ff9b::7f00:1', false],
			['fc00::1', false],
			['fd00::1', false],
			['fe80::1', false],
			['ff02::1', false],
			['2001:db8::1', false],
			// Sonderbereiche von IPv6, die in einem Netz geroutet sein können
			['fec0::1', false],
			['64:ff9b:1::7f00:1', false],
			['64:ff9b:1::808:808', false],
			['::ffff:0:7f00:1', false],
			['100:0:0:1::1', false],
			['2001::1', false],
			['2001:0:4136:e378:8000:63bf:3fff:fdd2', false],
			['2001:1ff:ffff::1', false],
			['3fff::1', false],
			['5f00::1', false],
			// vergebene Netze direkt dahinter und gewöhnliche öffentliche Adressen
			['2001:200::1', true],
			['2001:4860:4860::8888', true],
			['2606:4700:4700::1111', true],
			['kein.name', false],
		];
	}

	/**
	 * @dataProvider providesAddressReachability
	 * @param string $address
	 * @param bool $expected
	 */
	public function testPublicAddress($address, $expected): void {
		$this->assertSame($expected, $this->check->isPublicAddress($address), $address);
	}

	public function switchValues(): array {
		return [
			'Vorgabe' => [null, false],
			'an' => [true, false],
			'an, von occ ohne Typ gespeichert' => ['true', false],
			'an als Zahl' => [1, false],
			'aus' => [false, true],
			'aus, von occ ohne Typ gespeichert' => ['false', true],
			'aus als Zahl' => [0, true],
			'leer' => ['', true],
			'vertippt' => ['flase', true],
		];
	}

	/**
	 * Wer den Schalter setzt, will die Sperre: Alles, was kein Ja ist, sperrt.
	 *
	 * @dataProvider switchValues
	 */
	public function testSwitchForExternalStorages($value, bool $checked): void {
		$config = $this->createMock(IConfig::class);
		$config->method('getSystemValue')->willReturnCallback(static function ($key, $default) use ($value) {
			return $key === 'files_external_allow_local_hosts' && $value !== null ? $value : $default;
		});
		$this->assertSame($checked, PublicAddressCheck::forExternalStorages($config) !== null);
	}

	public function storageHosts(): array {
		return [
			// Angabe, Schema erlaubt, erlaubtes Ziel
			'Name' => ['partner.example', false, true],
			'Name in Großbuchstaben' => ['Partner.Example', false, true],
			'Name mit Umlaut' => ['münchen.example', false, true],
			'Adresse' => ['8.8.8.8', false, true],
			'IPv6-Adresse' => ['[2001:4860:4860::8888]', false, true],
			'Port' => ['partner.example:2222', false, true],
			'Port und Pfad' => ['partner.example:8443/cloud/remote.php?a=b#c@d', false, true],
			'Schema bei WebDAV' => ['https://partner.example/cloud', true, true],
			'großes Schema bei WebDAV' => ['HTTP://partner.example', true, true],

			'interner Name' => ['inside.example', false, false],
			'Name mit Adressen drinnen und draußen' => ['both.example', false, false],
			'dieser Server unter seinem öffentlichen Namen' => ['this.example', false, false],
			'dieser Server unter seiner öffentlichen Adresse' => ['8.8.4.4', false, false],
			'nicht aufzulösen' => ['unknown.example', false, false],
			'Rückschleife' => ['127.0.0.1', false, false],
			'Rückschleife mit Port und Pfad' => ['127.0.0.1:8080/x', false, false],
			'Rückschleife, IPv6' => ['[::1]', false, false],
			'Rückschleife mit Schema' => ['http://127.0.0.1', true, false],
			'Rückschleife, mit Prozentzeichen geschrieben' => ['%3127.0.0.1', false, false],
			'Rückschleife als Zahl' => ['2130706433', false, false],
			'localhost' => ['localhost', false, false],
			'Rechner im eigenen Netz' => ['fileserver', false, false],
			'Metadatendienst' => ['169.254.169.254', false, false],

			// SMB verbände sich mit "http" oder "fileserver"
			'Schema ohne WebDAV' => ['http://8.8.8.8', false, false],
			'Rechner als Schema' => ['fileserver://8.8.8.8', true, false],
			// verschieden gelesen: 8.8.8.8 oder 127.0.0.1?
			'Nutzername hinter einer Raute' => ['8.8.8.8#@127.0.0.1', false, false],
			'Nutzername' => ['8.8.8.8@127.0.0.1', false, false],
			'Nutzername und Kennwort' => ['a:b@127.0.0.1', false, false],
			'Rückstrich' => ['8.8.8.8\\@127.0.0.1', false, false],
			'Rückstrich statt Schrägstrich' => ['127.0.0.1\\x', false, false],
			'Zeilenumbruch' => ["8.8.8.8\n127.0.0.1", false, false],
			'IPv6 ohne Klammern' => ['::1', false, false],
			'Klammern um einen Namen' => ['[partner.example]', false, false],
			'Platzhalter' => ['$user', false, false],
			'leer' => ['', false, false],
			'nur ein Schema' => ['https://', true, false],
		];
	}

	/**
	 * @dataProvider storageHosts
	 */
	public function testHostOfAStorage(string $location, bool $mayHaveScheme, bool $expected): void {
		$this->assertSame($expected, $this->check->isOutside($location, $mayHaveScheme));
	}

	public function urls(): array {
		return [
			'öffentlich' => ['https://partner.example:8443/x', ['8.8.8.8', '2001:4860:4860::8888']],
			'Umlaut, vom WebDAV-Client kodiert' => ['https://m%C3%BCnchen.example/x', ['8.8.8.8']],
			'intern' => ['https://inside.example/x', null],
			'auch intern' => ['https://both.example/x', null],
			'dieser Server' => ['http://this.example/server-status', null],
			'Rückschleife' => ['http://127.0.0.1:8080/x', null],
			'anderes Schema' => ['gopher://partner.example/x', null],
			'ohne Schema' => ['partner.example/x', null],
			'kein Rechner' => ['http:///x', null],
		];
	}

	/**
	 * Geprüft wird vor jeder Verbindung und vor jeder Weiterleitung.
	 *
	 * @dataProvider urls
	 */
	public function testAddressesOfAUrl(string $url, ?array $expected): void {
		$this->assertSame($expected, $this->check->getOutsideAddressesOfUrl($url));
	}

	/**
	 * Hinter einem Proxy löst der Proxy auf: Interne Adressen bleiben gesperrt,
	 * binden lässt sich nichts.
	 */
	public function testBehindAProxy(): void {
		$config = \OC::$server->getConfig();
		$before = $config->getSystemValue('proxy', null);
		$config->setSystemValue('proxy', 'proxy.example:3128');
		try {
			$this->assertSame([], $this->check->getOutsideAddressesOfUrl('https://partner.example/x'));
			$this->assertSame([], $this->check->getOutsideAddressesOfUrl('https://unknown.example/x'));
			$this->assertNull($this->check->getOutsideAddressesOfUrl('https://inside.example/x'));
			$this->assertNull($this->check->getOutsideAddressesOfUrl('https://10.0.0.5/x'));
		} finally {
			if ($before === null) {
				$config->deleteSystemValue('proxy');
			} else {
				$config->setSystemValue('proxy', $before);
			}
		}
	}
}
