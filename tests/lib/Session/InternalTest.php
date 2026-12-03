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
 */

namespace Test\Session;

use OC\Session\Internal;
use OCP\Session\Exceptions\SessionNotAvailableException;
use Symfony\Component\EventDispatcher\GenericEvent;
use Test\TestCase;

/**
 * Sitzungsstart, wenn die Sitzungssperre belegt ist, und vorzeitiges Freigeben.
 *
 * Eine echte PHP-Sitzung ist prozessweit; jeder Test läuft deshalb in einem
 * eigenen Prozess. Statt Redis speichert FakeSessionSaveHandler im Speicher und
 * meldet sich wie phpredis, wenn die Sperre nicht frei wird.
 */
class InternalTest extends TestCase {
	private const SESSION_NAME = 'oc_internal_test';
	private const SESSION_ID = 'sid0123456789';
	// mit „,“ und „-“ wie bei session.sid_bits_per_character=6
	private const LONG_SESSION_ID = 'k3j8vq0d1m2n,p5r6s7t8u9w-x';

	/** @var FakeSessionSaveHandler */
	private $handler;

	private function prepare(?string $failure, array $stored = []): void {
		$this->handler = new FakeSessionSaveHandler();
		$this->handler->failure = $failure;
		$this->handler->store = $stored;
		\session_set_save_handler($this->handler, false);
		$_COOKIE[self::SESSION_NAME] = self::SESSION_ID;
		InternalWithCookieProbe::$deletedCookies = 0;
	}

	private function assertSessionIdUnavailable(Internal $session): void {
		try {
			$session->getId();
			$this->fail('getId() muss ohne Sitzung SessionNotAvailableException werfen');
		} catch (SessionNotAvailableException $e) {
			$this->addToAssertionCount(1);
		}
	}

	/**
	 * phpredis 6.0 bis 6.2 (und 6.3 ohne Lesemodus): nach lock_retries ×
	 * lock_wait_time „Failed to acquire session lock“, die Sitzung ist nicht
	 * lesbar. Die Anfrage beginnt eine neue, leere Sitzung (PHP schickt das neue
	 * Cookie mit): Sonst wartete jede weitere Anfrage mit dem alten Cookie
	 * wieder, bei einer verwaisten Sperre bis redis.session.lock_expire, und eine
	 * Anmeldung fände keinen Platz für ihr Formular-Token.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testLockTimeoutStartsANewSessionWhenTheOldOneIsUnreadable(): void {
		$this->prepare('locked', [self::SESSION_ID => 'user_id|s:5:"alice";']);
		$this->handler->failingId = self::SESSION_ID;

		$session = new InternalWithCookieProbe(self::SESSION_NAME);
		$newId = $session->getId();

		$this->assertTrue($session->hasReplacedLockedSession());
		$this->assertNotSame(self::SESSION_ID, $newId);
		$this->assertSame(PHP_SESSION_ACTIVE, \session_status(), 'neue Sitzung mit eigener Sperre');
		$this->assertFalse($session->isReadOnly());
		$this->assertSame('session_start(): Failed to acquire session lock', $session->getStartFailure());
		$this->assertNull($session->get('user_id'));
		$this->assertSame(0, InternalWithCookieProbe::$deletedCookies);

		$session->set('requesttoken', 'abc');
		$session->close();
		$this->assertSame('requesttoken|s:3:"abc";', $this->handler->store[$newId]);
		$this->assertSame('user_id|s:5:"alice";', $this->handler->store[self::SESSION_ID], 'die belegte Sitzung bleibt unberührt');
		$this->assertSame([], $this->handler->destroyed);
	}

	/**
	 * Lässt sich auch keine neue Sitzung öffnen (hier ist jede Kennung belegt),
	 * läuft die Anfrage ohne Sitzung weiter: im Speicher nutzbar, gespeichert
	 * wird nichts.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testWithoutAnyUsableSessionTheRequestContinuesWithoutSession(): void {
		$this->prepare('locked', [self::SESSION_ID => 'user_id|s:5:"alice";']);

		$session = new InternalWithCookieProbe(self::SESSION_NAME);

		$this->assertSame(0, InternalWithCookieProbe::$deletedCookies, 'die Sitzung ist nur belegt, nicht ungültig');
		$this->assertTrue($session->hasLockFailed());
		$this->assertFalse($session->hasReplacedLockedSession());
		$this->assertFalse($session->isReadOnly());
		$this->assertStringContainsString('Failed to acquire session lock', $session->getStartFailure());
		$this->assertSame(PHP_SESSION_NONE, \session_status());
		$this->assertSessionIdUnavailable($session);
		$this->assertNull($session->get('user_id'));

		$session->set('LAST_ACTIVITY', 1);
		$this->assertSame(1, $session->get('LAST_ACTIVITY'));
		$session->close();
		$this->assertSame(0, $this->handler->writes);
	}

	/**
	 * phpredis 5.3 und ab 6.3 mit redis.session.lock_failure_readonly: gelesen
	 * wird trotzdem, schreiben darf die Anfrage nicht. Eine Sitzung mit Inhalt
	 * (etwa ein angemeldeter Browser) bleibt so erhalten.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testLockTimeoutInReadOnlyModeKeepsTheDataAndWritesNothing(): void {
		$this->prepare('readonly', [self::SESSION_ID => 'user_id|s:5:"alice";']);
		$this->handler->failingId = self::SESSION_ID;

		$session = new InternalWithCookieProbe(self::SESSION_NAME);

		$this->assertSame('alice', $session->get('user_id'));
		$this->assertTrue($session->isReadOnly());
		$this->assertFalse($session->hasReplacedLockedSession());
		$this->assertSame(self::SESSION_ID, $session->getId());
		$this->assertSame(0, InternalWithCookieProbe::$deletedCookies);
		$this->assertStringContainsString('session will be read only', $session->getStartFailure());

		$session->set('LAST_ACTIVITY', 1);
		$session->close();
		$this->assertSame(0, $this->handler->writes, 'ohne Sperre wird nichts zurückgeschrieben');
		$this->assertSame('user_id|s:5:"alice";', $this->handler->store[self::SESSION_ID]);
	}

	public function providesAuthorizationHeaders(): array {
		return [
			'Bearer' => [['HTTP_AUTHORIZATION' => 'Bearer token-for-tests']],
			'Kopf nach Rewrite' => [['REDIRECT_HTTP_AUTHORIZATION' => 'Bearer token-for-tests']],
			'Basic über mod_php' => [['PHP_AUTH_USER' => 'alice', 'PHP_AUTH_PW' => 'kennwort']],
		];
	}

	/**
	 * Sync-Clients und andere Clients mit Authorization-Kopf melden sich mit
	 * jeder Anfrage selbst an. Ihnen nützt die belegte Sitzung nichts, sie
	 * bekommen eine neue, statt weiter bei jeder Anfrage auf die Sperre zu warten.
	 *
	 * @dataProvider providesAuthorizationHeaders
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testLockTimeoutWithAuthorizationHeaderStartsANewSession(array $server): void {
		$this->prepare('readonly', [self::SESSION_ID => 'user_id|s:5:"alice";']);
		$this->handler->failingId = self::SESSION_ID;
		$_SERVER = $server + $_SERVER;

		$session = new InternalWithCookieProbe(self::SESSION_NAME);

		$this->assertTrue($session->hasReplacedLockedSession());
		$this->assertNotSame(self::SESSION_ID, $session->getId());
		$this->assertFalse($session->isReadOnly());
		$this->assertNull($session->get('user_id'), 'die Anmeldung kommt mit dem Kopf, nicht aus der alten Sitzung');
		$this->assertStringContainsString('session will be read only', $session->getStartFailure());
		$session->close();
		$this->assertSame(1, $this->handler->writes, 'geschrieben wird nur die neue Sitzung');
		$this->assertSame('user_id|s:5:"alice";', $this->handler->store[self::SESSION_ID]);
		$this->assertSame([], $this->handler->destroyed);
	}

	/**
	 * Eine belegte, aber leere Sitzung (abgelaufen oder nach dem Abmelden
	 * verworfen, die Sperre steht noch) hat nichts zu bieten: neue Sitzung.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testLockTimeoutOnAnEmptySessionStartsANewSession(): void {
		$this->prepare('readonly');
		$this->handler->failingId = self::SESSION_ID;

		$session = new InternalWithCookieProbe(self::SESSION_NAME);

		$this->assertTrue($session->hasReplacedLockedSession());
		$this->assertNotSame(self::SESSION_ID, $session->getId());
		$this->assertFalse($session->isReadOnly());
	}

	/**
	 * Andere Startfehler behandelt Internal wie bisher: Cookie verwerfen.
	 * Der Speicherpfad (bei Redis womöglich mit Kennwort) erscheint nicht in der
	 * Meldung.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testOtherStartFailureStillDeletesTheCookieAndHidesTheSavePath(): void {
		$this->prepare('broken');

		$session = new InternalWithCookieProbe(self::SESSION_NAME);

		$this->assertSame(1, InternalWithCookieProbe::$deletedCookies);
		$this->assertFalse($session->hasLockFailed());
		$this->assertFalse($session->hasReplacedLockedSession());
		$this->assertSame('session_start(): Failed to read session data: redis', $session->getStartFailure());
	}

	/**
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testReleaseLockWritesTheSessionAndKeepsItReadable(): void {
		$this->prepare(null, [self::SESSION_ID => 'a|i:1;']);
		$session = new Internal(self::SESSION_NAME);
		$session->set('b', 2);

		$this->assertTrue($session->releaseLock());

		$this->assertSame(1, $this->handler->writes);
		$this->assertSame('a|i:1;b|i:2;', $this->handler->store[self::SESSION_ID]);
		$this->assertSame(PHP_SESSION_NONE, \session_status(), 'Sperre frei');
		$this->assertSame(1, $session->get('a'));
		$this->assertSame(self::SESSION_ID, $session->getId());

		// danach nur noch im Speicher, auch close() schreibt nichts mehr
		$session->set('c', 3);
		$this->assertSame(3, $session->get('c'));
		$session->close();
		$this->assertSame(1, $this->handler->writes);
	}

	/**
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testReacquireLockReadsWhatOthersWroteMeanwhile(): void {
		$this->prepare(null, [self::SESSION_ID => 'a|i:1;']);
		$session = new Internal(self::SESSION_NAME);
		$session->releaseLock();
		// eine parallele Anfrage derselben Sitzung speichert inzwischen
		$this->handler->store[self::SESSION_ID] = 'a|i:1;parallel|s:1:"x";';

		$this->assertTrue($session->reacquireLock());

		$this->assertSame(2, $this->handler->reads);
		$this->assertSame('x', $session->get('parallel'));
		$this->assertSame(PHP_SESSION_ACTIVE, \session_status(), 'wieder gesperrt offen');
		$session->set('d', 4);
		$session->close();
		$this->assertSame('a|i:1;parallel|s:1:"x";d|i:4;', $this->handler->store[self::SESSION_ID]);
	}

	/**
	 * Zu einer neuen Sitzung wechselt nur der erste Start. Holt eine Anfrage nach
	 * releaseLock() die Sperre zurück, gehören ihre Änderungen in ihre Sitzung –
	 * auch wenn die Sperre inzwischen belegt ist und ein Authorization-Kopf da ist.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testReacquireLockStaysWithItsSession(): void {
		$this->prepare(null, [self::SESSION_ID => 'a|i:1;']);
		$_SERVER['HTTP_AUTHORIZATION'] = 'Bearer token-for-tests';
		$session = new Internal(self::SESSION_NAME);
		$session->releaseLock();
		$this->handler->failure = 'readonly';
		$this->handler->failingId = self::SESSION_ID;

		$this->assertFalse($session->reacquireLock());

		$this->assertSame(self::SESSION_ID, $session->getId());
		$this->assertFalse($session->hasReplacedLockedSession());
		$this->assertSame(1, $session->get('a'));
	}

	/**
	 * Abmelden nach vorzeitigem Freigeben: clear() holt die Sperre zurück, damit
	 * das Leeren gespeichert wird.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testClearAfterReleaseLockEmptiesTheStoredSession(): void {
		$this->prepare(null, [self::SESSION_ID => 'user_id|s:5:"alice";']);
		$session = new Internal(self::SESSION_NAME);
		$session->releaseLock();

		$session->clear();
		$session->close();

		$this->assertNull($session->get('user_id'));
		$this->assertContains(self::SESSION_ID, $this->handler->destroyed);
		$this->assertStringNotContainsString('alice', \implode('', $this->handler->store));
	}

	/**
	 * Abmelden ohne Sperre (Lesemodus): die gespeicherte Sitzung wird verworfen,
	 * das braucht keine Sperre.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testClearInReadOnlyModeDestroysTheStoredSession(): void {
		$this->prepare('readonly', [self::SESSION_ID => 'user_id|s:5:"alice";']);
		$session = new Internal(self::SESSION_NAME);

		$session->clear();
		$session->close();

		$this->assertSame([self::SESSION_ID], $this->handler->destroyed);
		$this->assertSame(0, $this->handler->writes);
		$this->assertNull($session->get('user_id'));
	}

	/**
	 * Wiederöffnen holt die Sperre neu und liest frisch: Was eine parallele
	 * Anfrage derselben Sitzung inzwischen gespeichert hat, bleibt erhalten.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testReopenReadsWhatAParallelRequestSavedMeanwhile(): void {
		$this->prepare(null, [self::SESSION_ID => 'a|i:1;']);
		$session = new Internal(self::SESSION_NAME);
		$session->close();
		$this->handler->store[self::SESSION_ID] = 'a|i:1;parallel|s:1:"x";';

		$this->assertTrue($session->reopen());

		$this->assertSame(2, $this->handler->reads);
		$this->assertSame(PHP_SESSION_ACTIVE, \session_status(), 'wieder gesperrt offen');
		$this->assertSame('x', $session->get('parallel'));
		$session->set('b', 2);
		$session->close();
		$this->assertSame('a|i:1;parallel|s:1:"x";b|i:2;', $this->handler->store[self::SESSION_ID]);
	}

	/**
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testReopenOfAnOpenSessionChangesNothing(): void {
		$this->prepare(null, [self::SESSION_ID => 'a|i:1;']);
		$session = new Internal(self::SESSION_NAME);

		$this->assertFalse($session->reopen());

		$this->assertSame(1, $this->handler->reads);
		$this->assertSame(PHP_SESSION_ACTIVE, \session_status());
	}

	/**
	 * Ohne reopen() nimmt die geschlossene Sitzung nichts an: set() wirft
	 * SessionNotAvailableException, remove() wirkt nur in dieser Anfrage,
	 * gespeichert wird nichts. Nach reopen() landen Änderungen auf dem frisch
	 * gelesenen Stand.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testChangesOnAClosedSessionAreSavedOnlyAfterReopen(): void {
		$this->prepare(null, [self::SESSION_ID => 'a|i:1;gone|i:1;']);
		$session = new Internal(self::SESSION_NAME);
		$session->close();
		$this->handler->store[self::SESSION_ID] = 'a|i:1;gone|i:1;parallel|s:1:"x";';

		try {
			$session->set('b', 2);
			$this->fail('set() muss auf der geschlossenen Sitzung werfen');
		} catch (SessionNotAvailableException $e) {
			$this->addToAssertionCount(1);
		}
		$session->remove('gone');

		$this->assertNull($session->get('gone'), 'die Anfrage selbst sieht ihre Änderung');
		$this->assertSame(PHP_SESSION_NONE, \session_status(), 'nicht wieder geöffnet');
		$this->assertSame(1, $this->handler->reads);
		$this->assertSame('a|i:1;gone|i:1;parallel|s:1:"x";', $this->handler->store[self::SESSION_ID]);

		$this->assertTrue($session->reopen());
		$session->set('b', 2);
		$session->remove('gone');
		$session->close();

		$this->assertSame(PHP_SESSION_NONE, \session_status(), 'danach wieder geschlossen, die Sperre ist frei');
		$this->assertSame('a|i:1;parallel|s:1:"x";b|i:2;', $this->handler->store[self::SESSION_ID]);
		$this->assertSame(2, $this->handler->reads);
	}

	/**
	 * Abmelden nach dem Schließen leert die gespeicherte Sitzung, nicht nur die
	 * im Speicher.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testClearOnAClosedSessionEmptiesTheStoredSession(): void {
		$this->prepare(null, [self::SESSION_ID => 'user_id|s:5:"alice";']);
		$session = new Internal(self::SESSION_NAME);
		$session->close();

		$session->clear();

		$this->assertSame(PHP_SESSION_NONE, \session_status());
		$this->assertContains(self::SESSION_ID, $this->handler->destroyed);
		$this->assertStringNotContainsString('alice', \implode('', $this->handler->store));
		$this->assertNull($session->get('user_id'));
	}

	/**
	 * Bisher tat regenerateId() auf der geschlossenen Sitzung still nichts.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testRegenerateIdOnAClosedSessionMovesTheStoredData(): void {
		$this->prepare(null, [self::SESSION_ID => 'user_id|s:5:"alice";']);
		$session = new Internal(self::SESSION_NAME);
		$session->close();

		$session->regenerateId();

		$newId = $session->getId();
		$this->assertNotSame(self::SESSION_ID, $newId);
		$this->assertSame(PHP_SESSION_NONE, \session_status());
		$this->assertContains(self::SESSION_ID, $this->handler->destroyed);
		$this->assertSame('user_id|s:5:"alice";', $this->handler->store[$newId]);
	}

	/**
	 * Ohne Sitzungskennung gibt es nichts wieder zu öffnen (ebenso, wenn die
	 * Antwortköpfe schon gesendet sind). Dann wie bisher: set() wirft
	 * SessionNotAvailableException, remove() wirkt nur in dieser Anfrage.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testAClosedSessionThatCannotBeReopenedBehavesAsBefore(): void {
		$this->prepare(null, [self::SESSION_ID => 'a|i:1;']);
		$session = new Internal(self::SESSION_NAME);
		$session->close();
		\session_id('');

		$this->assertFalse($session->reopen());
		$session->remove('a');
		$this->assertNull($session->get('a'));
		try {
			$session->set('b', 2);
			$this->fail('set() muss werfen, wenn sich die geschlossene Sitzung nicht wieder öffnen lässt');
		} catch (SessionNotAvailableException $e) {
			$this->addToAssertionCount(1);
		}
		$this->assertSame(1, $this->handler->reads);
		$this->assertSame('a|i:1;', $this->handler->store[self::SESSION_ID]);
	}

	/**
	 * Wird die Sperre beim Wiederöffnen nicht rechtzeitig frei, geht es weiter
	 * wie bei einem solchen Sitzungsstart: nur lesend, gespeichert wird nichts.
	 * Das steht im Protokoll, statt still verloren zu gehen.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testReopenWithTheLockBusyReadsFreshContinuesReadOnlyAndLogsIt(): void {
		$this->prepare(null, [self::SESSION_ID => 'a|i:1;']);
		$session = new Internal(self::SESSION_NAME);
		$session->close();
		$this->handler->store[self::SESSION_ID] = 'a|i:1;parallel|s:1:"x";';
		$this->handler->failure = 'readonly';
		$this->handler->failingId = self::SESSION_ID;
		$logged = $this->captureLog();

		$this->assertFalse($session->reopen());
		$session->set('b', 2);

		$this->assertTrue($session->isReadOnly());
		$this->assertSame('x', $session->get('parallel'), 'frisch gelesen, nur ohne Sperre');
		$this->assertSame(1, $this->handler->writes, 'nur das erste Schließen hat geschrieben');
		$this->assertSame('a|i:1;parallel|s:1:"x";', $this->handler->store[self::SESSION_ID]);
		$this->assertSame(self::SESSION_ID, $session->getId(), 'bleibt bei ihrer Sitzung');
		$this->assertReopenWarning($logged, 'continuing read-only, changes to the session are not saved');
	}

	/**
	 * reopen() selbst meldet die belegte Sperre mit false. Die Sitzung ist dann
	 * nur lesend offen; weitere Änderungen warten nicht noch einmal auf die Sperre.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testReopenWithTheLockBusyReturnsFalseAndDoesNotWaitAgain(): void {
		$this->prepare(null, [self::SESSION_ID => 'a|i:1;']);
		$session = new Internal(self::SESSION_NAME);
		$session->close();
		$this->handler->failure = 'readonly';
		$this->handler->failingId = self::SESSION_ID;
		$logged = $this->captureLog();

		$this->assertFalse($session->reopen());

		$this->assertTrue($session->isReadOnly());
		$this->assertSame(1, $session->get('a'));
		$session->set('b', 2);
		$session->remove('a');
		$session->close();
		$this->assertSame(2, $this->handler->reads, 'nur ein Versuch, die Sperre zu holen');
		$this->assertSame(1, $this->handler->writes);
		$this->assertSame('a|i:1;', $this->handler->store[self::SESSION_ID]);
		$this->assertReopenWarning($logged, 'continuing read-only');
	}

	/**
	 * Abmelden nach dem Schließen, während eine andere Anfrage die Sperre hält:
	 * Die gespeicherte Sitzung wird trotzdem verworfen (dafür braucht phpredis
	 * keine Sperre), wie beim Abmelden im Lesemodus.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testClearOnAClosedSessionWithTheLockBusyStillDiscardsTheStoredSession(): void {
		$this->prepare(null, [self::SESSION_ID => 'user_id|s:5:"alice";']);
		$session = new Internal(self::SESSION_NAME);
		$session->close();
		$this->handler->failure = 'readonly';
		$this->handler->failingId = self::SESSION_ID;

		$session->clear();
		$session->close();

		$this->assertSame([self::SESSION_ID], $this->handler->destroyed);
		$this->assertArrayNotHasKey(self::SESSION_ID, $this->handler->store);
		$this->assertSame(1, $this->handler->writes);
		$this->assertNull($session->get('user_id'));
	}

	/**
	 * Neue Kennung nach dem Schließen, während eine andere Anfrage die Sperre
	 * der alten hält: Die neue hat ihre eigene Sperre, die Sitzung ist mit dem
	 * frisch gelesenen Stand wieder speicherbar.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testRegenerateIdOnAClosedSessionWithTheLockBusyMovesToANewId(): void {
		$this->prepare(null, [self::SESSION_ID => 'user_id|s:5:"alice";']);
		$session = new Internal(self::SESSION_NAME);
		$session->close();
		$this->handler->store[self::SESSION_ID] = 'user_id|s:5:"alice";parallel|s:1:"x";';
		$this->handler->failure = 'readonly';
		$this->handler->failingId = self::SESSION_ID;

		$session->regenerateId();
		$session->set('b', 2);
		$session->close();

		$newId = $session->getId();
		$this->assertNotSame(self::SESSION_ID, $newId);
		$this->assertFalse($session->isReadOnly());
		$this->assertContains(self::SESSION_ID, $this->handler->destroyed);
		$this->assertSame('user_id|s:5:"alice";parallel|s:1:"x";b|i:2;', $this->handler->store[$newId]);
	}

	/**
	 * Scheitert das erneute Lesen (etwa weil Redis kurz nicht antwortet), bleibt
	 * das Cookie: Eben war die Sitzung noch gültig. Der Fehler steht im
	 * Protokoll (ohne Speicherpfad), die Änderung gilt nur für diese Anfrage.
	 *
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testReopenAfterAReadErrorKeepsTheCookieAndLogsIt(): void {
		$this->prepare(null, [self::SESSION_ID => 'a|i:1;']);
		$session = new InternalWithCookieProbe(self::SESSION_NAME);
		$session->close();
		$this->handler->failure = 'broken';
		$logged = $this->captureLog();

		$this->assertFalse($session->reopen());
		$session->set('b', 2);
		$session->close();

		$this->assertSame(0, InternalWithCookieProbe::$deletedCookies);
		$this->assertSame(1, $this->handler->writes);
		$this->assertSame('a|i:1;', $this->handler->store[self::SESSION_ID]);
		$errors = \array_values(\array_filter($logged->getArrayCopy(), static function (array $entry) {
			return \strpos($entry['formattedMessage'], 'Session could not be reopened') === 0;
		}));
		$this->assertCount(1, $errors);
		$this->assertStringContainsString('Failed to read session data: redis', $errors[0]['formattedMessage']);
		$this->assertStringNotContainsString('auth=', $errors[0]['formattedMessage']);
	}

	/**
	 * @return \ArrayObject Argumente der Protokoll-Ereignisse ab jetzt
	 */
	private function captureLog(): \ArrayObject {
		$logged = new \ArrayObject();
		\OC::$server->getEventDispatcher()->addListener('log.beforewrite', static function (GenericEvent $event) use ($logged) {
			$logged->append($event->getArguments());
		});
		return $logged;
	}

	private function assertReopenWarning(\ArrayObject $logged, string $expected): void {
		$warnings = \array_values(\array_filter($logged->getArrayCopy(), static function (array $entry) {
			return \strpos($entry['formattedMessage'], 'Session lock not acquired in time') === 0;
		}));
		$this->assertCount(1, $warnings);
		$this->assertSame('core', $warnings[0]['app']);
		$this->assertStringContainsString('when reopening the session', $warnings[0]['formattedMessage']);
		$this->assertStringContainsString($expected, $warnings[0]['formattedMessage']);
		$this->assertStringNotContainsString(self::SESSION_ID, $warnings[0]['formattedMessage']);
	}

	public function providesStartFailures(): array {
		return [
			'files-Handler nennt die Kennung im Dateinamen' => [
				'session_start(): open(/var/lib/php/sessions/sess_' . self::LONG_SESSION_ID . ', O_RDWR) failed: Permission denied (13)',
				'session_start(): open(/var/lib/php/sessions/sess_***, O_RDWR) failed: Permission denied (13)',
			],
			'Kennung aus dem Cookie im Meldungstext' => [
				'session_start(): Failed to read session ' . self::LONG_SESSION_ID,
				'session_start(): Failed to read session ***',
			],
			'Redis-Pfad mit Zugangsdaten' => [
				'session_start(): Failed to read session data: redis (path: tcp://127.0.0.1:6379?auth=geheim)',
				'session_start(): Failed to read session data: redis',
			],
		];
	}

	/**
	 * Die Meldung landet im Protokoll, das Admins auch unter Einstellungen >
	 * Allgemein lesen: Speicherpfad und Sitzungskennung bleiben draußen.
	 *
	 * @dataProvider providesStartFailures
	 * @runInSeparateProcess
	 * @preserveGlobalState disabled
	 */
	public function testStartFailureHidesStoragePathAndSessionId(string $failure, string $expected): void {
		\session_name(self::SESSION_NAME);
		$_COOKIE[self::SESSION_NAME] = self::LONG_SESSION_ID;
		$session = (new \ReflectionClass(Internal::class))->newInstanceWithoutConstructor();
		$property = new \ReflectionProperty(Internal::class, 'startFailure');
		$property->setValue($session, $failure);

		$this->assertSame($expected, $session->getStartFailure());
	}
}

/**
 * Hält fest, wie oft Internal das Sitzungs-Cookie verwerfen will (in der CLI
 * kommen gesetzte Cookies nicht in headers_list() an).
 */
class InternalWithCookieProbe extends Internal {
	/** @var int */
	public static $deletedCookies = 0;

	protected function deleteSessionCookie(): void {
		self::$deletedCookies++;
	}
}
