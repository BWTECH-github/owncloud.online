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
 * Modified by BW-Tech GmbH on 2026-12-26.
 * Changes:
 *   - cap the wait for everybody else behind the same IP at 10s
 *   - count attempts against names the database column cannot store
 *   - never let the brute-force throttler break authentication
 *   - detect password spraying across a whole IP subnet, not just one IP
 *   - throttle password spraying per-IP, reset delay on successful auth
 *   - cap bruteforce delay at 30s + prune oc_bruteforce_attempts
 */

namespace OCO\Security\Bruteforce;

use OCP\AppFramework\Utility\ITimeFactory;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;
use OCP\ILogger;

/**
 * Rate-limits repeated failed authentication attempts (login, WebDAV/OCS basic
 * auth, public-share-link passwords, oco_mcp), keyed on the combination of
 * remote IP and the targeted identifier (login name / share token).
 *
 * The model is a MINIMUM SPACING between attempts, not "sleep this long on
 * every try": getDelay() returns how far apart attempts have to be, and
 * getRetryAfter() turns that into the seconds still left of the current
 * cooldown. Time the caller has already waited therefore counts towards the
 * cooldown instead of being charged again on the next attempt.
 *
 * That distinction is what makes the wait explainable. An interactive caller
 * (the web login) asks getRetryAfter() up front, refuses the attempt and shows
 * the remaining time, so the user is told what is happening instead of staring
 * at a page that hangs. The attacker's maximum rate is unchanged - one attempt
 * per cooldown either way - but no PHP worker is held while they wait.
 *
 * Deliberately DB-backed rather than OCP\ICache: on installations without a
 * configured distributed cache backend (Redis/Memcached/APCu), ICacheFactory
 * can fall back to a per-request cache with no persistence across requests,
 * which would make the throttle silently ineffective.
 *
 * There is no permanent lockout: every cooldown expires on its own, so an
 * attacker cannot lock a legitimate user out of their account for good. See
 * project memory "security-audit-2026-07" for the design discussion.
 *
 * @package OCO\Security\Bruteforce
 */
class Throttler {
	public const DB_TABLE = 'bruteforce_attempts';

	/** Länge der Spalte identifier in DB_TABLE */
	private const IDENTIFIER_MAX_BYTES = 255;

	/** How far back failed attempts are still counted. */
	private const LOOKBACK_SECONDS = 12 * 3600;

	/**
	 * Failed attempts per (IP, identifier) that stay free of any cooldown.
	 * Mistyping a password - or reaching for an old one - is what people
	 * actually do, and punishing the first try trains them to distrust the
	 * form. Brute forcing a password needs orders of magnitude more than three
	 * guesses, so the security value of charging for them is negligible.
	 */
	private const IDENTIFIER_FREE_ATTEMPTS = 3;

	/**
	 * Failed attempts from one IP across ALL identifiers before that dimension
	 * starts a cooldown. This is the password-spraying brake, and it counts raw
	 * attempts rather than distinct accounts on purpose: resetDelay() removes
	 * the rows of the one identifier that just succeeded, so a distinct-account
	 * counter would hand an attacker a free slot back for every account they
	 * crack, and they could sit on the threshold indefinitely. Against a raw
	 * total, one success barely dents the count.
	 *
	 * Twenty is well clear of the per-identifier grace so that a single user
	 * having a bad morning does not slow down everyone behind a shared address
	 * (office NAT, computer lab, family router). Getting there alone takes real
	 * persistence, because their own escalating cooldown paces them long before
	 * the twentieth try - and even then their colleagues pay at most
	 * IP_MAX_DELAY_SECONDS.
	 */
	private const IP_FREE_ATTEMPTS = 20;

	/**
	 * Obergrenze je Adresse über alle Kennungen, deutlich unter
	 * MAX_DELAY_SECONDS: Hinter einer Adresse sitzt oft ein ganzes Büro oder
	 * eine Schule, und ein einziges Gerät mit altem Passwort fragt den ganzen
	 * Tag weiter. Das darf nicht alle anderen minutenlang aussperren. Wer von
	 * einer Adresse aus viele Konten durchprobiert, kommt damit auf höchstens
	 * 360 Versuche in der Stunde; für das einzelne Konto bleibt es bei
	 * MAX_DELAY_SECONDS.
	 */
	private const IP_MAX_DELAY_SECONDS = 10;

	/**
	 * Freiversuche je Kennung über alle Adressen (getRetryAfterForIdentifier()).
	 * Großzügiger als je Adresse, weil hier auch die Versuche des echten Nutzers
	 * mitzählen: Wer sich ein paarmal vertippt, soll nicht warten müssen.
	 */
	private const IDENTIFIER_ANY_IP_FREE_ATTEMPTS = 10;

	/**
	 * First cooldown once the grace is used up. The ladder then doubles
	 * (5, 10, 20, 40, 80 ...) up to MAX_DELAY_SECONDS. Starting at five
	 * seconds rather than one keeps the very first cooldown long enough to
	 * matter while still reading as "a moment" to a human.
	 */
	private const FIRST_DELAY_SECONDS = 5;

	/**
	 * Upper bound for a cooldown. Two minutes caps an attacker at roughly 30
	 * guesses an hour on a single account, and it is a wait a locked-out user
	 * can be told about honestly - which is precisely why it may be this long:
	 * the interactive caller shows the remaining time instead of blocking.
	 */
	private const MAX_DELAY_SECONDS = 120;

	/**
	 * Hard ceiling for how long sleepDelay() may occupy the process,
	 * independent of the cooldown. Non-interactive callers (WebDAV/OCS basic
	 * auth, share passwords, MCP) have no way to render a countdown and are
	 * still slowed by sleeping, but a flood of parallel attempts must not tie
	 * up FPM workers for minutes and take the instance down (self-DoS).
	 */
	private const MAX_SLEEP_SECONDS = 30;

	/**
	 * Attempts within a subnet bucket (see computeIpBucket()) before that
	 * dimension starts adding delay. Deliberately higher than the per-IP
	 * threshold: a /24 or /64 bucket can contain many unrelated legitimate
	 * users (NAT, corporate gateway, mobile carrier) whose combined,
	 * unrelated failed logins must not immediately throttle the whole
	 * subnet.
	 */
	private const BUCKET_FREE_ATTEMPTS = 20;

	/**
	 * Upper bound for the subnet-bucket dimension, deliberately lower than
	 * MAX_DELAY_SECONDS: a false positive here punishes bystanders sharing
	 * the origin's subnet, not just the attacker.
	 */
	private const BUCKET_MAX_DELAY_SECONDS = 10;

	/** @var IDBConnection */
	private $db;

	/** @var ITimeFactory */
	private $timeFactory;

	/** @var ILogger */
	private $logger;

	/**
	 * App, die die Richtlinie fuer Anmeldung und Link-Passwoerter stellt, sobald
	 * sie installiert ist.
	 */
	private const POLICY_APP = 'brute_force_protection';

	/**
	 * Ob diese App aktiv ist - einmal je Anfrage ermittelt, weil die Frage auf
	 * jedem Anmeldeweg gestellt wird.
	 *
	 * @var bool|null
	 */
	private $appHandlesLogin = null;

	/**
	 * @param IDBConnection $db
	 * @param ITimeFactory $timeFactory
	 * @param ILogger $logger
	 */
	public function __construct(IDBConnection $db, ITimeFactory $timeFactory, ILogger $logger) {
		$this->db = $db;
		$this->timeFactory = $timeFactory;
		$this->logger = $logger;
	}

	/**
	 * Stellt die App 'brute_force_protection' die Richtlinie fuer diese Aktion?
	 *
	 * Die App bringt eine eigene, vom Administrator einstellbare Sperre fuer die
	 * Anmeldung und fuer Link-Passwoerter mit. Laufen beide nebeneinander, zaehlt
	 * jede fuer sich, und der Nutzer bekommt zwei verschiedene Wartezeiten
	 * genannt. Ist die App aktiv, tritt diese Bremse auf genau diesen beiden
	 * Wegen zurueck und laesst ihr den Vortritt.
	 *
	 * Nicht zurueck tritt sie bei allen uebrigen Aktionen - der MCP-Endpunkt
	 * etwa hat in der App kein Gegenstueck und stuende sonst ungeschuetzt da.
	 *
	 * @param string $action
	 * @return bool
	 */
	private function appHandlesAction($action) {
		if ($action !== 'login' && $action !== 'share_password') {
			return false;
		}
		if ($this->appHandlesLogin === null) {
			try {
				$this->appHandlesLogin = \OC_App::isEnabled(self::POLICY_APP);
			} catch (\Throwable $e) {
				$this->appHandlesLogin = false;
			}
		}
		return $this->appHandlesLogin;
	}

	/**
	 * Legt fest, ob die App die Richtlinie stellt, statt es zu ermitteln.
	 *
	 * Nur fuer Tests: die Testsuite prueft das Verhalten dieser Bremse selbst und
	 * muss dafuer unabhaengig davon sein, ob im jeweiligen Baum zufaellig eine App
	 * mitliegt - im Bundle tut sie das, im Kern nicht, und derselbe Test soll in
	 * beiden gleich ausfallen.
	 *
	 * @param bool $handles
	 */
	public function setAppHandlesPolicyForTesting($handles) {
		$this->appHandlesLogin = (bool)$handles;
	}

	/**
	 * Bringt die Kennung auf eine kanonische Schreibweise, BEVOR sie zum
	 * Zaehlerschluessel wird.
	 *
	 * DER ANGRIFF: Die Anmeldung loest den Namen unabhaengig von Gross- und
	 * Kleinschreibung auf (AccountMapper::getByUid), der Zaehler stand bis
	 * hierher aber auf dem rohen Eingabewert. Damit war die Bremse je Konto
	 * geschenkt: Wer bei jedem Versuch die Schreibweise wechselt, bekommt fuer
	 * jede Variante eigene Freiversuche und eine eigene, wieder bei Null
	 * beginnende Eskalation. Am laufenden System belegt - je fuenf
	 * Fehlversuche gegen 'admin', 'Admin', 'ADMIN' und 'aDmin' erzeugten VIER
	 * getrennte Zaehler mit je vier Zeilen, obwohl alle vier dasselbe Konto
	 * meinen (POST user=ADMIN meldet sich als 'admin' an). Bei einem Namen aus
	 * n Buchstaben stehen so 2^n Varianten zur Verfuegung; uebrig blieb allein
	 * die viel spaeter greifende Bremse je IP.
	 *
	 * DIE GEGENMASSNAHME: derselbe Schluessel fuer dasselbe Ziel. Kleinbuchstaben
	 * und keine umschliessenden Leerzeichen - danach fallen alle Schreibweisen
	 * auf einen Zaehler, und die Eskalation je Konto greift wieder ab dem
	 * vierten Versuch.
	 *
	 * WICHTIG, damit hier nichts kippt: Das ist ausschliesslich der
	 * Zaehlerschluessel. Die Anmeldung selbst sieht diesen Wert nie - sie
	 * bekommt weiterhin den Namen, den der Aufrufer geschickt hat, und
	 * entscheidet unveraendert selbst, wie streng sie ihn nimmt.
	 *
	 * ZU DEN TOKEN (Aktion 'share_password'): Auch sie werden hier klein
	 * geschrieben. Zwei verschiedene Token muessten sich dafuer in NUR der
	 * Gross-/Kleinschreibung unterscheiden, sonst faellt nichts zusammen; bei
	 * fuenfzehn zufaelligen Zeichen ist das praktisch ausgeschlossen. Und
	 * selbst dann waere die Folge ein gemeinsamer Zaehler, also mehr Bremse
	 * statt weniger - die Richtung, in die ein Fehler hier fallen darf.
	 *
	 * @param string $identifier roher Anmeldename oder Token
	 * @return string
	 */
	private function normalizeIdentifier($identifier) {
		$identifier = \trim((string)$identifier);
		if (\function_exists('mb_strtolower')) {
			// Ausdruecklich UTF-8: ohne feste Angabe haengt das Ergebnis an der
			// internen Kodierung der Instanz, und derselbe Name ergaebe je nach
			// Einstellung verschiedene Schluessel.
			$klein = \mb_strtolower($identifier, 'UTF-8');
			// Bei ungueltigem UTF-8 liefert mb_strtolower eine leere
			// Zeichenkette. Dann lieber den getrimmten Rohwert behalten, als
			// alle solchen Kennungen auf denselben Zaehler zu werfen.
			if ($klein !== '' || $identifier === '') {
				return $this->fitIdentifier($klein);
			}
		}
		return $this->fitIdentifier(\strtolower($identifier));
	}

	/**
	 * Was die Spalte nicht aufnimmt, zählt unter seiner Prüfsumme.
	 *
	 * Den Namen bestimmt der Aufrufer, auch ohne Anmeldung. Ist er zu lang,
	 * enthält er ein Nullbyte (PostgreSQL) oder ein Zeichen aus vier Byte
	 * (MySQL ohne utf8mb4), weist die Datenbank die Zeile ab: Der Versuch bliebe
	 * ungezählt, und jeder stünde mit Stapelabzug im Protokoll.
	 *
	 * @param string $identifier
	 * @return string
	 */
	private function fitIdentifier($identifier) {
		if (\strlen($identifier) <= self::IDENTIFIER_MAX_BYTES
			&& \preg_match('/^[\x{20}-\x{FFFF}]*$/u', $identifier) === 1
		) {
			return $identifier;
		}
		return 'sha256:' . \hash('sha256', $identifier);
	}

	/**
	 * Record a failed authentication attempt.
	 *
	 * @param string $action e.g. 'login', 'share_password'
	 * @param string $ip remote address of the caller
	 * @param string $identifier the targeted login name or share token
	 */
	public function registerAttempt($action, $ip, $identifier) {
		if ($this->appHandlesAction($action)) {
			return;
		}
		try {
			$qb = $this->db->getQueryBuilder();
			$qb->insert(self::DB_TABLE)
				->values([
					'action' => $qb->createNamedParameter($action),
					'occurred' => $qb->createNamedParameter($this->timeFactory->getTime(), IQueryBuilder::PARAM_INT),
					'ip' => $qb->createNamedParameter($ip),
					'ip_bucket' => $qb->createNamedParameter($this->computeIpBucket($ip)),
					'identifier' => $qb->createNamedParameter($this->normalizeIdentifier($identifier)),
				]);
			$qb->execute();
		} catch (\Exception $e) {
			$this->logStorageFailure($e, 'record a failed attempt');
		}
	}

	/**
	 * The throttler must never take authentication down with it. Its table can be
	 * missing or out of date - most notably right after an upgrade whose
	 * migrations have not been run yet, where the ip_bucket column does not exist
	 * yet - and a query failing there must not turn every login into a 500. Log
	 * the problem prominently (an administrator has to run occ upgrade) and let
	 * the caller continue unthrottled.
	 *
	 * @param \Exception $e
	 * @param string $what description of the operation that failed
	 */
	private function logStorageFailure(\Exception $e, $what) {
		$this->logger->logException($e, [
			'app' => 'core',
			'message' => "Brute-force throttler could not $what - is the database schema up to date (occ upgrade)? Continuing without throttling.",
			'level' => \OCP\Util::ERROR,
		]);
	}

	/**
	 * Clear recorded failures for this exact (action, ip, identifier) after a
	 * successful authentication, so a legitimate user who mistyped their
	 * password a few times isn't still throttled on their next, correct
	 * login.
	 *
	 * Deliberately scoped to this one identifier only - it must NOT clear
	 * other identifiers' failure history from the same IP. Otherwise, during
	 * a password-spraying attack, a single lucky guess would reset the
	 * whole origin's attempt count via countAttemptsByIp() and let the
	 * attacker continue against the remaining accounts unthrottled.
	 *
	 * @param string $action
	 * @param string $ip
	 * @param string $identifier
	 */
	public function resetDelay($action, $ip, $identifier) {
		if ($this->appHandlesAction($action)) {
			return;
		}
		try {
			$qb = $this->db->getQueryBuilder();
			$qb->delete(self::DB_TABLE)
				->where($qb->expr()->eq('action', $qb->createNamedParameter($action)))
				->andWhere($qb->expr()->eq('ip', $qb->createNamedParameter($ip)))
				->andWhere($qb->expr()->eq('identifier', $qb->createNamedParameter($this->normalizeIdentifier($identifier))));
			$qb->execute();
		} catch (\Exception $e) {
			$this->logStorageFailure($e, 'clear recorded attempts');
		}
	}

	/**
	 * Required minimum spacing between attempts right now, in seconds, derived
	 * from the failed attempts recorded within the lookback window. This is NOT
	 * how long the caller still has to wait - use getRetryAfter() for that.
	 *
	 * @param string $action
	 * @param string $ip
	 * @param string $identifier
	 * @return int seconds, 0 if no cooldown is warranted
	 */
	public function getDelay($action, $ip, $identifier) {
		if ($this->appHandlesAction($action)) {
			return 0;
		}
		try {
			return $this->computeCooldown($action, $ip, $identifier)['delay'];
		} catch (\Exception $e) {
			$this->logStorageFailure($e, 'read recorded attempts');
			return 0;
		}
	}

	/**
	 * Seconds still left of the current cooldown, i.e. how long until this
	 * caller may try again. Zero means "go ahead now".
	 *
	 * Unlike getDelay() this accounts for time already elapsed since the last
	 * failure, so waiting counts: a user who sits out the cooldown is let
	 * through instead of being charged the full delay a second time. It is
	 * what an interactive caller shows in its countdown, and what sleepDelay()
	 * sleeps.
	 *
	 * @param string $action
	 * @param string $ip
	 * @param string $identifier
	 * @return int seconds, 0 if the caller may attempt immediately
	 */
	public function getRetryAfter($action, $ip, $identifier) {
		if ($this->appHandlesAction($action)) {
			return 0;
		}
		try {
			return $this->computeCooldown($action, $ip, $identifier)['retryAfter'];
		} catch (\Exception $e) {
			$this->logStorageFailure($e, 'read recorded attempts');
			return 0;
		}
	}

	/**
	 * Verbleibende Wartezeit für eine Kennung über ALLE Adressen hinweg.
	 *
	 * Die drei Maße in computeCooldown() hängen alle an der Adresse. Wer viele
	 * Adressen hat, bekäme so für dieselbe Kennung immer neue Freiversuche. Wo
	 * die Kennung ein Geheimnis schützt, das sich durchprobieren lässt (der
	 * zweite Faktor eines Kontos), zählt dieses Maß alle Fehlversuche gegen die
	 * Kennung, egal von wo, mit großzügigeren Freiversuchen.
	 *
	 * @param string $action
	 * @param string $identifier
	 * @return int seconds, 0 if the caller may attempt immediately
	 */
	public function getRetryAfterForIdentifier($action, $identifier) {
		if ($this->appHandlesAction($action)) {
			return 0;
		}
		try {
			$qb = $this->db->getQueryBuilder();
			$qb->select([$qb->createFunction('count(*) as `num_attempts`, max(`occurred`) as `last_attempt`')])
				->from(self::DB_TABLE)
				->where($qb->expr()->eq('action', $qb->createNamedParameter($action)))
				->andWhere($qb->expr()->eq('identifier', $qb->createNamedParameter($this->normalizeIdentifier($identifier))))
				->andWhere($qb->expr()->gt('occurred', $qb->createNamedParameter(
					$this->timeFactory->getTime() - self::LOOKBACK_SECONDS,
					IQueryBuilder::PARAM_INT
				)));
			$result = $qb->execute();
			$stats = $this->toStats($result->fetchAssociative());
			$result->free();
		} catch (\Exception $e) {
			$this->logStorageFailure($e, 'read recorded attempts');
			return 0;
		}
		$delay = $this->exponentialDelay($stats['count'] - self::IDENTIFIER_ANY_IP_FREE_ATTEMPTS, self::MAX_DELAY_SECONDS);
		if ($delay <= 0) {
			return 0;
		}
		$retryAfter = $stats['last'] + $delay - $this->timeFactory->getTime();
		return \min(\max(0, $retryAfter), $delay);
	}

	/**
	 * Zahl der Versuche einer Kennung über alle Adressen in den letzten
	 * $seconds Sekunden (höchstens LOOKBACK_SECONDS). Für Mengengrenzen wie
	 * „so viele Mails je Stunde“, bei denen nicht die Wartezeit, sondern die
	 * Menge zählt. Auch bei aktiver App brute_force_protection, die solche
	 * Aktionen nicht kennt.
	 *
	 * @param string $action
	 * @param string $identifier
	 * @param int $seconds
	 * @return int
	 */
	public function countRecentForIdentifier($action, $identifier, $seconds) {
		$seconds = \max(1, \min((int)$seconds, self::LOOKBACK_SECONDS));
		try {
			$qb = $this->db->getQueryBuilder();
			$qb->select([$qb->createFunction('count(*) as `num_attempts`, max(`occurred`) as `last_attempt`')])
				->from(self::DB_TABLE)
				->where($qb->expr()->eq('action', $qb->createNamedParameter($action)))
				->andWhere($qb->expr()->eq('identifier', $qb->createNamedParameter($this->normalizeIdentifier($identifier))))
				->andWhere($qb->expr()->gt('occurred', $qb->createNamedParameter(
					$this->timeFactory->getTime() - $seconds,
					IQueryBuilder::PARAM_INT
				)));
			$result = $qb->execute();
			$stats = $this->toStats($result->fetchAssociative());
			$result->free();
		} catch (\Exception $e) {
			$this->logStorageFailure($e, 'read recorded attempts');
			return 0;
		}
		return $stats['count'];
	}

	/**
	 * Evaluate all three dimensions - this exact (ip, identifier) pair, the IP
	 * across every identifier, and the surrounding subnet bucket - and return
	 * the strictest outcome of the three.
	 *
	 * Each dimension carries its own grace and its own cap, and each is
	 * measured against ITS OWN most recent attempt: the remaining cooldown of
	 * a dimension is only meaningful relative to when that dimension last saw
	 * a failure.
	 *
	 * @param string $action
	 * @param string $ip
	 * @param string $identifier
	 * @return array{delay: int, retryAfter: int}
	 * @throws \Exception on storage failure; callers translate that into "no
	 *                    throttling" rather than breaking authentication
	 */
	private function computeCooldown($action, $ip, $identifier) {
		$now = $this->timeFactory->getTime();
		$dimensions = [
			[$this->countAttempts($action, $ip, $identifier), self::IDENTIFIER_FREE_ATTEMPTS, self::MAX_DELAY_SECONDS],
			[$this->countAttemptsByIp($action, $ip), self::IP_FREE_ATTEMPTS, self::IP_MAX_DELAY_SECONDS],
			[$this->countAttemptsByIpBucket($action, $ip), self::BUCKET_FREE_ATTEMPTS, self::BUCKET_MAX_DELAY_SECONDS],
		];

		$delay = 0;
		$retryAfter = 0;
		foreach ($dimensions as [$stats, $free, $cap]) {
			$dimensionDelay = $this->exponentialDelay($stats['count'] - $free, $cap);
			if ($dimensionDelay <= 0) {
				continue;
			}
			$delay = \max($delay, $dimensionDelay);
			$retryAfter = \max($retryAfter, $stats['last'] + $dimensionDelay - $now);
		}

		// Clamped to the cooldown itself: a stored timestamp ahead of the current
		// clock (skew after a time sync, or a moved system clock) would otherwise
		// produce a remaining time larger than any cooldown ever is - and that
		// number gets rendered on the login form.
		return ['delay' => $delay, 'retryAfter' => \min(\max(0, $retryAfter), $delay)];
	}

	/**
	 * FIRST_DELAY_SECONDS, then doubling for every further attempt, capped at
	 * $cap. $count is the attempt count with the dimension's grace already
	 * subtracted, so zero or less means "still within grace, no cooldown".
	 *
	 * @param int $count
	 * @param int $cap
	 * @return int seconds, 0 if $count is 0 or negative
	 */
	private function exponentialDelay($count, $cap) {
		if ($count <= 0) {
			return 0;
		}
		return \min($cap, self::FIRST_DELAY_SECONDS * (int)(2 ** \min($count - 1, 20)));
	}

	/**
	 * Weist ab, statt zu warten: wirft TooManyAttemptsException, sobald noch
	 * eine Abkuehlung laeuft. Vor der Pruefung der Anmeldedaten aufrufen; der
	 * laufende Versuch wird wie gehabt getrennt ueber registerAttempt() gezaehlt.
	 *
	 * Das ist der Ersatz fuer sleepDelay(): Schlafen haelt fuer die Dauer der
	 * Abkuehlung einen FPM-Arbeiter fest, und bei pm.max_children = 12 genuegt
	 * ein Dutzend gleichzeitiger gedrosselter Anfragen, um die Instanz
	 * stillzulegen. Die Bremse waere dann selbst der Angriff.
	 *
	 * @param string $action
	 * @param string $ip
	 * @param string $identifier
	 * @throws TooManyAttemptsException wenn die Abkuehlung noch laeuft
	 */
	public function rejectIfThrottled($action, $ip, $identifier) {
		$retryAfter = $this->getRetryAfter($action, $ip, $identifier);
		if ($retryAfter > 0) {
			$this->logger->debug(
				"Rejecting $action attempt from $ip, retry after {$retryAfter}s",
				['app' => 'core']
			);
			throw new TooManyAttemptsException($action, $retryAfter);
		}
	}

	/**
	 * Sleep out the remaining cooldown, for callers that cannot render one.
	 * Call this BEFORE checking credentials; the current attempt is registered
	 * separately via registerAttempt() once its own outcome is known.
	 *
	 * Interactive callers should prefer getRetryAfter() and tell the user
	 * instead - sleeping leaves them with nothing but a page that hangs.
	 *
	 * @deprecated Haelt einen Arbeitsprozess fest und oeffnet damit einen Weg
	 *             zur Selbstlaehmung. Neue Aufrufer nehmen rejectIfThrottled()
	 *             oder getRetryAfter(). Bleibt nur fuer fremde Aufrufer stehen.
	 * @param string $action
	 * @param string $ip
	 * @param string $identifier
	 */
	public function sleepDelay($action, $ip, $identifier) {
		$delay = \min($this->getRetryAfter($action, $ip, $identifier), self::MAX_SLEEP_SECONDS);
		if ($delay > 0) {
			$this->logger->debug("Throttling $action attempt from $ip for {$delay}s", ['app' => 'core']);
			\sleep($delay);
		}
	}

	/**
	 * @param string $action
	 * @param string $ip
	 * @param string $identifier
	 * @return array{count: int, last: int}
	 */
	private function countAttempts($action, $ip, $identifier) {
		$qb = $this->db->getQueryBuilder();
		$qb->select([$qb->createFunction('count(*) as `num_attempts`, max(`occurred`) as `last_attempt`')])
			->from(self::DB_TABLE)
			->where($qb->expr()->eq('action', $qb->createNamedParameter($action)))
			->andWhere($qb->expr()->eq('ip', $qb->createNamedParameter($ip)))
			->andWhere($qb->expr()->eq('identifier', $qb->createNamedParameter($this->normalizeIdentifier($identifier))))
			->andWhere($qb->expr()->gt('occurred', $qb->createNamedParameter(
				$this->timeFactory->getTime() - self::LOOKBACK_SECONDS,
				IQueryBuilder::PARAM_INT
			)));
		$result = $qb->execute();
		$row = $result->fetchAssociative();
		$result->free();

		return $this->toStats($row);
	}

	/**
	 * Normalize a "count(*) + max(occurred)" row. max() is NULL when no rows
	 * matched, so the timestamp only ever matters together with a non-zero
	 * count.
	 *
	 * @param array|false $row
	 * @return array{count: int, last: int}
	 */
	private function toStats($row) {
		if (!$row) {
			return ['count' => 0, 'last' => 0];
		}
		return [
			'count' => (int)$row['num_attempts'],
			'last' => (int)$row['last_attempt'],
		];
	}

	/**
	 * Failed attempts for this action from this exact IP, regardless of which
	 * identifier was targeted. Closes the horizontal password-spraying gap:
	 * countAttempts() alone only ever sees 0/1 per (ip, identifier) pair when
	 * one IP tries many different accounts with the same guess.
	 *
	 * Raw attempts rather than distinct accounts - see IP_FREE_ATTEMPTS for why
	 * that matters when resetDelay() clears a cracked account's rows.
	 *
	 * @param string $action
	 * @param string $ip
	 * @return array{count: int, last: int}
	 */
	private function countAttemptsByIp($action, $ip) {
		$qb = $this->db->getQueryBuilder();
		$qb->select([$qb->createFunction('count(*) as `num_attempts`, max(`occurred`) as `last_attempt`')])
			->from(self::DB_TABLE)
			->where($qb->expr()->eq('action', $qb->createNamedParameter($action)))
			->andWhere($qb->expr()->eq('ip', $qb->createNamedParameter($ip)))
			->andWhere($qb->expr()->gt('occurred', $qb->createNamedParameter(
				$this->timeFactory->getTime() - self::LOOKBACK_SECONDS,
				IQueryBuilder::PARAM_INT
			)));
		$result = $qb->execute();
		$row = $result->fetchAssociative();
		$result->free();

		return $this->toStats($row);
	}

	/**
	 * Failed attempts for this action from ANY IP in the same subnet
	 * bucket as $ip (see computeIpBucket()), regardless of exact IP or
	 * targeted identifier. Closes the gap countAttemptsByIp() leaves open:
	 * an attacker rotating through multiple IPs of the same /24 (IPv4) or
	 * /64 (IPv6) - e.g. a botnet or cloud egress pool - would otherwise
	 * never accumulate enough failures on any single IP to be throttled.
	 *
	 * @param string $action
	 * @param string $ip
	 * @return array{count: int, last: int}
	 */
	private function countAttemptsByIpBucket($action, $ip) {
		$bucket = $this->computeIpBucket($ip);
		if ($bucket === null) {
			return ['count' => 0, 'last' => 0];
		}

		$qb = $this->db->getQueryBuilder();
		$qb->select([$qb->createFunction('count(*) as `num_attempts`, max(`occurred`) as `last_attempt`')])
			->from(self::DB_TABLE)
			->where($qb->expr()->eq('action', $qb->createNamedParameter($action)))
			->andWhere($qb->expr()->eq('ip_bucket', $qb->createNamedParameter($bucket)))
			->andWhere($qb->expr()->gt('occurred', $qb->createNamedParameter(
				$this->timeFactory->getTime() - self::LOOKBACK_SECONDS,
				IQueryBuilder::PARAM_INT
			)));
		$result = $qb->execute();
		$row = $result->fetchAssociative();
		$result->free();

		return $this->toStats($row);
	}

	/**
	 * Normalize an IP address to a subnet bucket key: /24 for IPv4, /64 for
	 * IPv6. Computed via inet_pton()-based binary masking rather than
	 * string-prefix matching on the textual address - the same IPv6 /64 can
	 * be written multiple different ways (:: compression, leading zeros),
	 * so string comparison would silently miss matches.
	 *
	 * @param string $ip
	 * @return string|null canonical bucket key, or null if $ip cannot be
	 *                      parsed as an IPv4/IPv6 address - callers treat
	 *                      that as "no bucket dimension" rather than
	 *                      throwing, since a malformed remote address must
	 *                      never break login.
	 */
	private function computeIpBucket($ip) {
		$packed = @\inet_pton($ip);
		if ($packed === false) {
			return null;
		}
		$maskBits = \strlen($packed) === 4 ? 24 : 64;
		$masked = $packed & $this->prefixMask(\strlen($packed), $maskBits);
		return \bin2hex($masked) . '/' . $maskBits;
	}

	/**
	 * Build a $totalBytes-long binary mask with the leading $maskBits bits
	 * set to 1 and the rest 0, for ANDing with a packed inet_pton() address.
	 *
	 * @param int $totalBytes
	 * @param int $maskBits
	 * @return string binary mask, same length as $totalBytes
	 */
	private function prefixMask($totalBytes, $maskBits) {
		$mask = '';
		$fullBytes = \intdiv($maskBits, 8);
		$remainder = $maskBits % 8;
		for ($i = 0; $i < $totalBytes; $i++) {
			if ($i < $fullBytes) {
				$mask .= "\xFF";
			} elseif ($i === $fullBytes && $remainder > 0) {
				$mask .= \chr((0xFF << (8 - $remainder)) & 0xFF);
			} else {
				$mask .= "\x00";
			}
		}
		return $mask;
	}

	/**
	 * Delete attempt rows older than the lookback window. Run periodically by
	 * CleanupJob so oc_bruteforce_attempts does not grow unbounded - rows past
	 * LOOKBACK_SECONDS no longer influence getDelay() anyway. Uses the existing
	 * bruteforce_occurred_index on `occurred`.
	 *
	 * @return int number of rows deleted
	 */
	public function cleanupOldAttempts() {
		try {
			$qb = $this->db->getQueryBuilder();
			$qb->delete(self::DB_TABLE)
				->where($qb->expr()->lt('occurred', $qb->createNamedParameter(
					$this->timeFactory->getTime() - self::LOOKBACK_SECONDS,
					IQueryBuilder::PARAM_INT
				)));
			return (int)$qb->execute();
		} catch (\Exception $e) {
			$this->logStorageFailure($e, 'prune expired attempts');
			return 0;
		}
	}
}
