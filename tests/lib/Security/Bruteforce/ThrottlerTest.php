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
 * Modified by BW-Tech GmbH on 2026-08-06.
 * Changes:
 *   - never let the brute-force throttler break authentication
 *   - detect password spraying across a whole IP subnet, not just one IP
 *   - throttle password spraying per-IP, reset delay on successful auth
 *   - cap bruteforce delay at 30s + prune oc_bruteforce_attempts
 */

namespace Test\Security\Bruteforce;

use OCO\Security\Bruteforce\Throttler;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\IDBConnection;
use OCP\ILogger;
use Test\TestCase;

/**
 * @group DB
 */
class ThrottlerTest extends TestCase {
	/** @var IDBConnection */
	private $db;

	/** @var Throttler */
	private $throttler;

	/** @var int controllable "current time" */
	private $now = 1000000;

	protected function setUp(): void {
		parent::setUp();
		$this->db = \OC::$server->getDatabaseConnection();

		$timeFactory = $this->createMock(ITimeFactory::class);
		$timeFactory->method('getTime')->willReturnCallback(function () {
			return $this->now;
		});

		$this->throttler = new Throttler($this->db, $timeFactory, $this->createMock(ILogger::class));
		// Diese Tests pruefen das Verhalten der Bremse selbst. Ob im jeweiligen
		// Baum zufaellig 'brute_force_protection' mitliegt - im Bundle ja, im Kern
		// nein - darf das Ergebnis nicht aendern, sonst faellt derselbe Test je
		// nach Repository verschieden aus. Das Zuruecktreten hat einen eigenen
		// Test weiter unten.
		$this->throttler->setAppHandlesPolicyForTesting(false);
		$this->wipe();
	}

	protected function tearDown(): void {
		$this->wipe();
		parent::tearDown();
	}

	private function wipe() {
		$qb = $this->db->getQueryBuilder();
		$qb->delete(Throttler::DB_TABLE)->execute();
	}

	public function testNoDelayWithoutAttempts() {
		$this->assertSame(0, $this->throttler->getDelay('login', '1.2.3.4', 'alice'));
	}

	/**
	 * Mistyping a password is normal behaviour, not an attack. The first three
	 * failures for one account must cost nothing at all - the fourth is where
	 * the cooldown starts.
	 */
	public function testFirstAttemptsAreFreeOfCharge() {
		for ($i = 1; $i <= 3; $i++) {
			$this->throttler->registerAttempt('login', '1.2.3.4', 'alice');
			$this->assertSame(
				0,
				$this->throttler->getDelay('login', '1.2.3.4', 'alice'),
				"attempt {$i} is within the grace and must not be throttled"
			);
		}

		$this->throttler->registerAttempt('login', '1.2.3.4', 'alice');
		$this->assertSame(
			5,
			$this->throttler->getDelay('login', '1.2.3.4', 'alice'),
			'the first cooldown past the grace is 5s'
		);
	}

	/**
	 * Zweiter Faktor: Wer für jeden Versuch eine neue Adresse nimmt, bekommt je
	 * Adresse neue Freiversuche. Das Maß über alle Adressen zählt trotzdem
	 * jeden Fehlversuch gegen das Konto.
	 */
	public function testRetryAfterForIdentifierCountsAcrossAddresses() {
		for ($i = 1; $i <= 10; $i++) {
			$this->throttler->registerAttempt('2fa', "198.51.{$i}.7", 'alice');
		}
		$this->assertSame(0, $this->throttler->getRetryAfterForIdentifier('2fa', 'alice'), 'ten attempts are free');
		$this->assertSame(0, $this->throttler->getRetryAfter('2fa', '198.51.11.7', 'alice'), 'a fresh address alone is not throttled');

		$this->throttler->registerAttempt('2fa', '198.51.11.7', 'Alice');
		$this->assertSame(5, $this->throttler->getRetryAfterForIdentifier('2fa', 'alice'));
		$this->assertSame(0, $this->throttler->getRetryAfterForIdentifier('2fa', 'bob'), 'other accounts stay free');
		$this->assertSame(0, $this->throttler->getRetryAfterForIdentifier('login', 'alice'), 'other actions stay free');

		for ($i = 0; $i < 20; $i++) {
			$this->throttler->registerAttempt('2fa', "203.0.113.{$i}", 'alice');
		}
		$this->assertSame(120, $this->throttler->getRetryAfterForIdentifier('2fa', 'alice'));
		$this->now += 121;
		$this->assertSame(0, $this->throttler->getRetryAfterForIdentifier('2fa', 'alice'), 'waiting counts');
	}

	/**
	 * Mengengrenzen (Link-Mails): gezählt wird je Kennung über alle Adressen
	 * im gewählten Zeitfenster.
	 */
	public function testCountRecentForIdentifier() {
		$this->throttler->registerAttempt('link_mail', '198.51.100.1', 'anna');
		$this->throttler->registerAttempt('link_mail', '198.51.100.2', 'Anna');
		$this->throttler->registerAttempt('link_mail', '198.51.100.2', 'ben');
		$this->assertSame(2, $this->throttler->countRecentForIdentifier('link_mail', 'anna', 3600));
		$this->assertSame(0, $this->throttler->countRecentForIdentifier('login', 'anna', 3600));
		$this->now += 3601;
		$this->assertSame(0, $this->throttler->countRecentForIdentifier('link_mail', 'anna', 3600), 'the hour is over');
		$this->assertSame(2, $this->throttler->countRecentForIdentifier('link_mail', 'anna', 7200));
	}

	/**
	 * The back-off must climb but never exceed the 120s cap, so a locked-out
	 * user is always given a wait that can be stated honestly.
	 */
	public function testDelayGrowsButIsCappedAt120() {
		$prev = 0;
		for ($i = 1; $i <= 25; $i++) {
			$this->throttler->registerAttempt('login', '1.2.3.4', 'alice');
			$delay = $this->throttler->getDelay('login', '1.2.3.4', 'alice');
			$this->assertLessThanOrEqual(120, $delay, "attempt {$i} must stay <= 120s cap");
			$this->assertGreaterThanOrEqual($prev, $delay, 'delay must be monotonically non-decreasing');
			$prev = $delay;
		}
		$this->assertSame(120, $this->throttler->getDelay('login', '1.2.3.4', 'alice'));
	}

	/**
	 * Attempts are keyed on action+ip; unrelated IPs and actions must not be
	 * throttled. (A different identifier from the SAME ip is deliberately
	 * NOT unrelated - see testHorizontalSprayFromOneIpIsThrottled().)
	 */
	public function testDelayIsKeyedPerActionAndIp() {
		for ($i = 0; $i < 4; $i++) {
			$this->throttler->registerAttempt('login', '1.2.3.4', 'alice');
		}

		$this->assertGreaterThan(0, $this->throttler->getDelay('login', '1.2.3.4', 'alice'));
		$this->assertSame(0, $this->throttler->getDelay('login', '9.9.9.9', 'alice'), 'different IP');
		$this->assertSame(0, $this->throttler->getDelay('share_password', '1.2.3.4', 'alice'), 'different action');
	}

	/**
	 * Die Anmeldung loest den Namen unabhaengig von der Schreibweise auf, also
	 * muss auch die Bremse das tun. Sonst verschafft sich ein Angreifer fuer
	 * jede Schreibvariante desselben Kontos eigene Freiversuche und eine eigene
	 * Eskalation - bei einem Namen aus n Buchstaben 2^n mal.
	 *
	 * GEGENPROBE: Ohne Throttler::normalizeIdentifier() traegt jede Variante
	 * genau einen Versuch, alle vier bleiben in der Schonfrist, und getDelay()
	 * liefert 0 statt 5.
	 */
	public function testIdentifierIsCountedRegardlessOfSpelling() {
		foreach (['alice', 'Alice', 'ALICE', 'AlIcE'] as $schreibweise) {
			$this->throttler->registerAttempt('login', '1.2.3.4', $schreibweise);
		}

		$this->assertSame(
			5,
			$this->throttler->getDelay('login', '1.2.3.4', 'alice'),
			'four attempts on one account must land on one counter, whatever the casing'
		);
		$this->assertSame(
			5,
			$this->throttler->getDelay('login', '1.2.3.4', 'ALICE'),
			'and the lookup must find that counter from any spelling too'
		);
	}

	/**
	 * Umschliessende Leerzeichen duerfen ebenso wenig einen zweiten Zaehler
	 * aufmachen.
	 */
	public function testIdentifierIsTrimmedBeforeCounting() {
		for ($i = 0; $i < 4; $i++) {
			$this->throttler->registerAttempt('login', '1.2.3.4', ' alice ');
		}

		$this->assertSame(5, $this->throttler->getDelay('login', '1.2.3.4', 'alice'));
	}

	public function identifiersTheColumnCannotStore() {
		return [
			'longer than the column' => [\str_repeat('a', 300)],
			'longer than the column in bytes' => [\str_repeat('ä', 200)],
			'null byte' => ["al\0ice"],
			'four-byte character' => ["alice\u{1F600}"],
		];
	}

	/**
	 * Der Name kommt vom Aufrufer, auch ohne Anmeldung. Was die Spalte nicht
	 * aufnimmt, weisen MySQL und PostgreSQL ab: Der Versuch bliebe ungezählt,
	 * und jeder stünde mit Stapelabzug im Protokoll. SQLite speichert alles,
	 * deshalb prüft der Test, was gespeichert wird.
	 *
	 * @dataProvider identifiersTheColumnCannotStore
	 */
	public function testIdentifierTheColumnCannotStoreIsCounted($identifier) {
		for ($i = 0; $i < 4; $i++) {
			$this->throttler->registerAttempt('login', '1.2.3.4', $identifier);
		}

		$this->assertSame(5, $this->throttler->getDelay('login', '1.2.3.4', $identifier));
		$this->assertSame(0, $this->throttler->getDelay('login', '1.2.3.4', $identifier . 'b'), 'another name has its own counter');

		$qb = $this->db->getQueryBuilder();
		$result = $qb->select('identifier')->from(Throttler::DB_TABLE)->execute();
		$stored = \array_unique(\array_column($result->fetchAllAssociative(), 'identifier'));
		$result->free();
		$this->assertCount(1, $stored);
		$this->assertLessThanOrEqual(255, \strlen($stored[0]));
		$this->assertSame(1, \preg_match('/^[\x{20}-\x{FFFF}]+$/u', $stored[0]));

		$this->throttler->resetDelay('login', '1.2.3.4', $identifier);
		$this->assertSame(0, $this->throttler->getDelay('login', '1.2.3.4', $identifier));
	}

	/**
	 * Die Kehrseite muss ebenfalls stimmen: Wer sich erfolgreich anmeldet, wird
	 * seinen Zaehler los - auch wenn er sich anders geschrieben hat als beim
	 * Fehlversuch. Ohne die Normalisierung bliebe die Bremse stehen und der
	 * legitime Nutzer waere weiter ausgesperrt.
	 */
	public function testResetDelayFindsTheCounterRegardlessOfSpelling() {
		for ($i = 0; $i < 4; $i++) {
			$this->throttler->registerAttempt('login', '1.2.3.4', 'alice');
		}
		$this->assertGreaterThan(0, $this->throttler->getDelay('login', '1.2.3.4', 'alice'));

		$this->throttler->resetDelay('login', '1.2.3.4', 'ALICE');

		$this->assertSame(
			0,
			$this->throttler->getDelay('login', '1.2.3.4', 'alice'),
			'a successful login must clear the counter it actually belongs to'
		);
	}

	/**
	 * Password-spraying protection: one IP guessing against many different
	 * accounts must escalate too, even though each individual (ip,
	 * identifier) pair only ever sees a single failed attempt.
	 */
	public function testHorizontalSprayFromOneIpIsThrottled() {
		for ($i = 1; $i <= 21; $i++) {
			$this->throttler->registerAttempt('login', '1.2.3.4', "victim{$i}");
		}

		$this->assertGreaterThan(
			0,
			$this->throttler->getDelay('login', '1.2.3.4', 'frank'),
			'an untried identifier from the spraying IP must still be throttled'
		);
		$this->assertSame(0, $this->throttler->getDelay('login', '9.9.9.9', 'frank'), 'unrelated IP stays unaffected');
		$this->assertSame(0, $this->throttler->getDelay('share_password', '1.2.3.4', 'frank'), 'unrelated action stays unaffected');
	}

	/**
	 * One user mistyping their own password must not immediately slow down
	 * everyone else behind a shared address. The origin-wide dimension only
	 * starts once their failures pass IP_FREE_ATTEMPTS, which their own
	 * escalating cooldown paces them towards - a handful of typos stays their
	 * own business.
	 */
	public function testAFewFailuresOnOneAccountDoNotThrottleTheWholeAddress() {
		for ($i = 0; $i < 8; $i++) {
			$this->throttler->registerAttempt('login', '1.2.3.4', 'alice');
		}

		$this->assertGreaterThan(
			0,
			$this->throttler->getDelay('login', '1.2.3.4', 'alice'),
			'the account being mistyped is throttled'
		);
		$this->assertSame(
			0,
			$this->throttler->getDelay('login', '1.2.3.4', 'bob'),
			'a colleague on the same address must not pay for it'
		);
	}

	/**
	 * Ein Gerät mit altem Passwort fragt den ganzen Tag weiter. Das Konto selbst
	 * wartet dann zwei Minuten, die anderen hinter derselben Adresse höchstens
	 * zehn Sekunden.
	 */
	public function testAPersistentDeviceDoesNotLockOutTheWholeAddress() {
		for ($i = 0; $i < 60; $i++) {
			$this->throttler->registerAttempt('login', '1.2.3.4', 'alice');
		}

		$this->assertSame(120, $this->throttler->getRetryAfter('login', '1.2.3.4', 'alice'));
		$this->assertSame(10, $this->throttler->getRetryAfter('login', '1.2.3.4', 'bob'));

		$this->now += 10;
		$this->assertSame(110, $this->throttler->getRetryAfter('login', '1.2.3.4', 'alice'));
		$this->assertSame(0, $this->throttler->getRetryAfter('login', '1.2.3.4', 'bob'));
	}

	/**
	 * A legitimate user who mistyped their password a few times must not
	 * stay throttled after they finally log in correctly.
	 */
	public function testResetDelayClearsDelayWhenNoOtherAttemptsFromThatIp() {
		for ($i = 0; $i < 4; $i++) {
			$this->throttler->registerAttempt('login', '1.2.3.4', 'alice');
		}
		$this->assertGreaterThan(0, $this->throttler->getDelay('login', '1.2.3.4', 'alice'));

		$this->throttler->resetDelay('login', '1.2.3.4', 'alice');

		$this->assertSame(0, $this->throttler->getDelay('login', '1.2.3.4', 'alice'));
	}

	/**
	 * The cooldown is a minimum SPACING between attempts, so time the caller
	 * already waited has to count towards it. Without this a user who patiently
	 * sat out the wait would be charged the full delay all over again on their
	 * next try - which is exactly the "why is this taking so long" experience
	 * the countdown is meant to remove.
	 */
	public function testWaitingOutTheCooldownCountsTowardsIt() {
		for ($i = 0; $i < 4; $i++) {
			$this->throttler->registerAttempt('login', '1.2.3.4', 'alice');
		}
		$delay = $this->throttler->getDelay('login', '1.2.3.4', 'alice');
		$this->assertSame(5, $delay);
		$this->assertSame(5, $this->throttler->getRetryAfter('login', '1.2.3.4', 'alice'));

		$this->now += 2;
		$this->assertSame(3, $this->throttler->getRetryAfter('login', '1.2.3.4', 'alice'), 'two of the five seconds are served');

		$this->now += 3;
		$this->assertSame(0, $this->throttler->getRetryAfter('login', '1.2.3.4', 'alice'), 'the wait is over');
		$this->assertSame(
			$delay,
			$this->throttler->getDelay('login', '1.2.3.4', 'alice'),
			'the required spacing itself is unchanged - only the remaining wait ran out'
		);
	}

	/**
	 * Within the grace there is nothing to wait for.
	 */
	public function testRetryAfterIsZeroWithinGrace() {
		$this->throttler->registerAttempt('login', '1.2.3.4', 'alice');
		$this->assertSame(0, $this->throttler->getRetryAfter('login', '1.2.3.4', 'alice'));
	}

	/**
	 * The remaining wait can never exceed the cooldown itself, whatever the
	 * attempt count - the interactive login renders this number, so an
	 * out-of-range value would be shown to a user.
	 */
	public function testRetryAfterNeverExceedsTheCap() {
		for ($i = 0; $i < 40; $i++) {
			$this->throttler->registerAttempt('login', '1.2.3.4', 'alice');
		}

		$retryAfter = $this->throttler->getRetryAfter('login', '1.2.3.4', 'alice');
		$this->assertGreaterThan(0, $retryAfter);
		$this->assertLessThanOrEqual(120, $retryAfter);
	}

	/**
	 * resetDelay() must clear only the exact (action, ip, identifier) it is
	 * given. If an attacker spraying an IP gets lucky and logs into one
	 * account, that success must not erase the origin's failure history for
	 * the OTHER accounts they are still guessing - otherwise a single lucky
	 * guess would let them continue the spray unthrottled.
	 */
	public function testResetDelayDoesNotEraseOtherIdentifiersOriginHistory() {
		// Comfortably past the origin-wide threshold, not sitting exactly on it:
		// what is under test is that a success only clears its OWN identifier's
		// rows, not that a spray parked one attempt above the grace survives
		// losing that attempt.
		for ($i = 1; $i <= 30; $i++) {
			$this->throttler->registerAttempt('login', '1.2.3.4', "victim{$i}");
		}
		$this->assertGreaterThan(0, $this->throttler->getDelay('login', '1.2.3.4', 'frank'));

		// Attacker gets lucky on one of them and logs in.
		$this->throttler->resetDelay('login', '1.2.3.4', 'victim7');

		$this->assertGreaterThan(
			0,
			$this->throttler->getDelay('login', '1.2.3.4', 'frank'),
			'the other failed attempts from the same IP must still throttle untried accounts'
		);
	}

	/**
	 * Password-spraying protection across a subnet: an attacker rotating
	 * through many different IPv4 addresses in the same /24 must still be
	 * detected, even though no single IP alone accumulates enough attempts
	 * to trip the per-IP dimension.
	 */
	public function testSubnetSprayAcrossMultipleIpv4AddressesInSame24IsThrottled() {
		for ($i = 1; $i <= 25; $i++) {
			$this->throttler->registerAttempt('login', "10.0.0.{$i}", "victim{$i}");
		}

		$this->assertGreaterThan(
			0,
			$this->throttler->getDelay('login', '10.0.0.250', 'frank'),
			'a fresh IP/identifier pair in the same /24 must still be throttled by the subnet dimension'
		);
		$this->assertSame(0, $this->throttler->getDelay('login', '10.0.1.1', 'frank'), 'different /24 stays unaffected');
		$this->assertSame(0, $this->throttler->getDelay('share_password', '10.0.0.250', 'frank'), 'unrelated action stays unaffected');
	}

	/**
	 * Same protection for IPv6, bucketed on /64 instead of /24.
	 */
	public function testSubnetSprayAcrossMultipleIpv6AddressesInSame64IsThrottled() {
		for ($i = 1; $i <= 25; $i++) {
			$this->throttler->registerAttempt('login', \sprintf('2001:db8:1234:5678::%x', $i), "victim{$i}");
		}

		$this->assertGreaterThan(
			0,
			$this->throttler->getDelay('login', '2001:db8:1234:5678::ffff', 'frank'),
			'a fresh IPv6 address in the same /64 must still be throttled by the subnet dimension'
		);
		$this->assertSame(0, $this->throttler->getDelay('login', '2001:db8:1234:9999::1', 'frank'), 'different /64 stays unaffected');
	}

	/**
	 * inet_pton()-based masking must treat two textually different but
	 * network-identical IPv6 addresses (:: compression + leading zeros vs
	 * fully expanded) as the SAME bucket - a naive string-prefix comparison
	 * on the raw address would not.
	 */
	public function testIpv6BucketIsCanonicalRegardlessOfCompressionStyle() {
		for ($i = 1; $i <= 13; $i++) {
			$this->throttler->registerAttempt('login', "2001:db8:0:42::{$i}", "compressed{$i}");
		}
		for ($i = 1; $i <= 13; $i++) {
			$suffix = \sprintf('%04x', $i);
			$this->throttler->registerAttempt('login', "2001:0db8:0000:0042:0000:0000:0000:{$suffix}", "expanded{$i}");
		}

		$this->assertGreaterThan(
			0,
			$this->throttler->getDelay('login', '2001:db8:0:42::ffff', 'frank'),
			'compressed and expanded forms of the same /64 must aggregate into one bucket'
		);
	}

	/**
	 * A malformed/unparseable remote address must not crash the throttle
	 * path - it just falls back to no bucket dimension, while the exact-IP
	 * dimension keeps working as before.
	 */
	public function testMalformedIpDoesNotCrashRegisterAttempt() {
		for ($i = 0; $i < 4; $i++) {
			$this->throttler->registerAttempt('login', 'not-an-ip', 'alice');
		}
		$this->assertGreaterThan(0, $this->throttler->getDelay('login', 'not-an-ip', 'alice'));
	}

	/**
	 * The subnet-bucket dimension has its own, lower cap than a single
	 * account - a false positive here punishes bystanders sharing the
	 * origin's subnet, not just the attacker.
	 */
	public function testBucketDimensionCapIsLowerThanPerAccountCap() {
		for ($i = 1; $i <= 100; $i++) {
			$this->throttler->registerAttempt('login', "10.0.0.{$i}", "victim{$i}");
		}

		$this->assertSame(10, $this->throttler->getDelay('login', '10.0.0.250', 'frank'));
	}

	/**
	 * cleanupOldAttempts() must remove only rows outside the lookback window and
	 * leave live-window rows (and thus the current delay) intact.
	 */
	public function testCleanupDeletesOnlyExpiredRows() {
		$this->now = 1000000;
		$this->throttler->registerAttempt('login', '1.2.3.4', 'alice'); // expires later

		$this->now = 1000000 + 13 * 3600; // +13h: the first row is now older than the 12h window
		// Enough live rows to be past the grace, so the surviving ones are
		// observable through getDelay() below.
		for ($i = 0; $i < 4; $i++) {
			$this->throttler->registerAttempt('login', '1.2.3.4', 'alice');
		}

		$deleted = $this->throttler->cleanupOldAttempts();
		$this->assertSame(1, $deleted, 'exactly the expired row is removed');

		// the surviving live-window rows must still count towards the delay
		$this->assertGreaterThan(0, $this->throttler->getDelay('login', '1.2.3.4', 'alice'));
	}

	/**
	 * A broken or outdated attempts table - most notably right after an upgrade
	 * whose migrations have not been run yet, where the ip_bucket column is still
	 * missing - must never take authentication down with it. Every entry point
	 * has to swallow (and log) the storage error and let the caller continue
	 * unthrottled instead of turning each login into a 500.
	 */
	public function testStorageFailureDoesNotBreakAuthentication() {
		$brokenDb = $this->createMock(IDBConnection::class);
		$brokenDb->method('getQueryBuilder')
			->willThrowException(new \Doctrine\DBAL\Exception('table has no column named ip_bucket'));
		$logger = $this->createMock(ILogger::class);
		$logger->expects($this->atLeastOnce())->method('logException');
		$timeFactory = $this->createMock(ITimeFactory::class);
		$timeFactory->method('getTime')->willReturn(1000000);

		$throttler = new Throttler($brokenDb, $timeFactory, $logger);

		$throttler->registerAttempt('login', '1.2.3.4', 'alice');
		$throttler->resetDelay('login', '1.2.3.4', 'alice');
		$this->assertSame(0, $throttler->getDelay('login', '1.2.3.4', 'alice'), 'no delay can be derived, so none is imposed');
		$this->assertSame(0, $throttler->cleanupOldAttempts());
		$throttler->sleepDelay('login', '1.2.3.4', 'alice');
	}

	/**
	 * Stellt die App 'brute_force_protection' die Richtlinie, tritt diese Bremse
	 * fuer Anmeldung und Link-Passwoerter zurueck: sie zaehlt dann nicht mehr mit
	 * und verhaengt keine Wartezeit, damit nicht zwei Richtlinien nebeneinander
	 * laufen und dem Nutzer zwei verschiedene Wartezeiten nennen.
	 */
	public function testCoreStandsDownWhereTheAppOwnsThePolicy() {
		$this->throttler->setAppHandlesPolicyForTesting(true);

		foreach (['login', 'share_password'] as $action) {
			for ($i = 0; $i < 30; $i++) {
				$this->throttler->registerAttempt($action, '1.2.3.4', 'alice');
			}
			$this->assertSame(0, $this->throttler->getDelay($action, '1.2.3.4', 'alice'), "{$action}: keine Wartezeit");
			$this->assertSame(0, $this->throttler->getRetryAfter($action, '1.2.3.4', 'alice'), "{$action}: keine Restzeit");
		}

		$this->assertSame(0, $this->zaehleZeilen(), 'die Versuche werden gar nicht erst festgehalten');
	}

	/**
	 * Fuer Aktionen ohne Gegenstueck in der App bleibt die Bremse zustaendig.
	 *
	 * 'oco_mcp' ist der Fall, an dem das haengt. Ein FALSCHES Kontopasswort faengt
	 * brute_force_protection ab, weil die Basic-Auth am Rahmenwerk scheitert und
	 * dabei ihre Ereignisse feuert. Stimmt das Passwort aber und fehlt nur das
	 * App-Token, GELINGT diese Anmeldung - es feuert kein Fehlschlag, die App
	 * sieht nichts davon, und erst McpController lehnt ab
	 * (McpController.php:105-107) und zaehlt hier unter 'oco_mcp'. Live gemessen:
	 * fuenf solche Anfragen ergeben fuenf Zeilen hier und null bei der App. Ohne
	 * diese Bremse liesse sich der Token-Pfad mit einem gueltigen Passwort
	 * ungebremst durchprobieren.
	 */
	public function testCoreKeepsActionsTheAppDoesNotCover() {
		$this->throttler->setAppHandlesPolicyForTesting(true);

		for ($i = 0; $i < 30; $i++) {
			$this->throttler->registerAttempt('oco_mcp', '1.2.3.4', 'alice');
		}

		$this->assertGreaterThan(0, $this->throttler->getDelay('oco_mcp', '1.2.3.4', 'alice'));
		$this->assertGreaterThan(0, $this->zaehleZeilen());
	}

	/**
	 * @return int
	 */
	private function zaehleZeilen() {
		// selectAlias statt select(COUNT(*)): die CI faehrt MySQL, MariaDB,
		// PostgreSQL und SQLite, und nur mit Alias liefern alle vier denselben
		// Spaltennamen zurueck.
		$qb = $this->db->getQueryBuilder();
		$qb->selectAlias($qb->createFunction('COUNT(*)'), 'anzahl')
			->from(Throttler::DB_TABLE);
		// fetchAssociative ohne closeCursor - so liest auch der Throttler selbst
		// (Throttler.php:437). Doctrine\DBAL\Result kennt closeCursor() in dieser
		// Fassung nicht mehr.
		$zeile = $qb->execute()->fetchAssociative();
		return $zeile === false ? 0 : (int)$zeile['anzahl'];
	}
}
