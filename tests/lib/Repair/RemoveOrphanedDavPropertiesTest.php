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

namespace Test\Repair;

use OC\Repair;
use OC\Repair\RemoveOrphanedDavProperties;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IConfig;
use OCP\IDBConnection;
use OCP\ILogger;
use OCP\Migration\IOutput;
use Test\TestCase;

/**
 * @group DB
 */
class RemoveOrphanedDavPropertiesTest extends TestCase {
	/** @var IDBConnection */
	private $connection;

	/** @var RemoveOrphanedDavProperties */
	private $repair;

	/** @var int[][] angelegte Zeilen je Tabelle */
	private $inserted = [];

	/** @var string Konto mit eigenen Kalendern, Adressbuch und Abonnement */
	private $alice;

	/** @var string Konto, mit dem alice Kalender und Adressbuch teilt */
	private $bob;

	/** @var string Konto ohne Kalender und Adressbücher */
	private $carol;

	/** @var string gelöschtes Konto */
	private $ghost;

	/** @var string Konto ohne Eintrag in oc_accounts, dessen Kalender noch da ist */
	private $zombie;

	protected function setUp(): void {
		parent::setUp();
		$this->connection = \OC::$server->getDatabaseConnection();
		$this->repair = new RemoveOrphanedDavProperties(
			$this->connection,
			\OC::$server->getConfig(),
			$this->createMock(ILogger::class)
		);

		// Genaue Zahlen: der Schritt liest alle Zeilen unter diesen Bäumen
		$this->connection->executeStatement(
			'DELETE FROM `*PREFIX*dav_properties` WHERE `propertypath` LIKE ? OR `propertypath` LIKE ?',
			['calendars/%', 'addressbooks/%']
		);
		\OC::$server->getConfig()->deleteAppValue('dav', RemoveOrphanedDavProperties::DONE_KEY);

		$this->alice = self::getUniqueID('davprops-alice');
		$this->bob = self::getUniqueID('davprops-bob');
		$this->carol = self::getUniqueID('davprops-carol');
		$this->ghost = self::getUniqueID('davprops-ghost');
		$this->zombie = self::getUniqueID('davprops-zombie');
		$this->createFixtures();
	}

	protected function tearDown(): void {
		foreach ($this->inserted as $table => $ids) {
			$this->connection->executeStatement(
				"DELETE FROM `*PREFIX*$table` WHERE `id` IN (?)",
				[$ids],
				[\Doctrine\DBAL\Connection::PARAM_INT_ARRAY]
			);
		}
		\OC::$server->getConfig()->deleteAppValue('dav', RemoveOrphanedDavProperties::DONE_KEY);
		\OC::$server->getConfig()->deleteAppValue('dav', 'orphaned_properties_removed');
		parent::tearDown();
	}

	/**
	 * @return string[] verwaiste Pfade, die der Schritt entfernen muss
	 */
	private function orphanedPaths() {
		$a = $this->alice;
		$g = $this->ghost;
		return [
			// gelöschter Termin, Kalender und Kontakt, gelöschtes Adressbuch
			"calendars/$a/personal/gone.ics",
			"calendars/$a/deleted",
			"calendars/$a/deleted/event.ics",
			"addressbooks/users/$a/contacts/gone.vcf",
			"addressbooks/users/$a/deleted",
			"addressbooks/users/$a/deleted/contact.vcf",
			// ähnliche Namen zu vorhandenen Kalendern: cal1, cal_1 und cal%1
			"calendars/$a/cal10",
			"calendars/$a/cal10/a.ics",
			"calendars/$a/calx1/a.ics",
			"calendars/$a/calendar1/a.ics",
			// Reste eines gelöschten Kontos
			"calendars/$g",
			"calendars/$g/personal",
			"calendars/$g/personal/event.ics",
			"addressbooks/users/$g",
			"addressbooks/users/$g/contacts/contact.vcf",
			// gelöschter Termin im Kalender eines Principals ohne Konto
			"calendars/{$this->zombie}/personal/gone.ics",
			// beim Empfänger geteilt, der Besitzer ist gelöscht; auch ein ähnlicher Name ohne Konto
			"calendars/{$this->bob}/old_shared_by_$g",
			"calendars/{$this->bob}/personal_shared_by_$g/event.ics",
			"addressbooks/users/{$this->bob}/contacts_shared_by_$g/contact.vcf",
			"calendars/{$this->bob}/team_shared_by_{$this->carol}2",
		];
	}

	/**
	 * @return string[] Pfade, die stehen bleiben müssen
	 */
	private function keptPaths() {
		$a = $this->alice;
		$b = $this->bob;
		$g = $this->ghost;
		return [
			// eigene, vorhandene Einträge
			"calendars/$a",
			"calendars/$a/personal",
			"calendars/$a/personal/existing.ics",
			"addressbooks/users/$a",
			"addressbooks/users/$a/contacts",
			"addressbooks/users/$a/contacts/existing.vcf",
			// vorhandene Kalender, deren Namen in LIKE Platzhalter wären
			"calendars/$a/cal1/a.ics",
			"calendars/$a/cal_1/a.ics",
			"calendars/$a/cal%1/a.ics",
			// andere Schreibweise von Konto, Kalender, Termin und Adressbuch
			'calendars/' . \strtoupper($a) . '/personal/existing.ics',
			"calendars/$a/work",
			"calendars/$a/personal/MIXED.ics",
			"addressbooks/users/$a/CONTACTS/existing.vcf",
			// CalendarHome::getChild() dekodiert den Namen mit urldecode() ein zweites Mal
			"calendars/$a/x%41",
			"calendars/$a/my+cal",
			// Konto ohne Sammlungen; Principal ohne Konto, dessen Kalender noch da ist
			"calendars/{$this->carol}",
			"addressbooks/users/{$this->carol}",
			"calendars/{$this->zombie}",
			"calendars/{$this->zombie}/personal/existing.ics",
			// Abonnement, Postfächer des Terminplaners
			"calendars/$a/holidays",
			"calendars/$a/inbox",
			"calendars/$a/outbox/x",
			// beim Empfänger geteilt, solange es den Besitzer gibt - auch ohne Eintrag, ohne Freigabe,
			// in anderer Schreibweise oder als Principal ohne Konto mit Kalender
			"calendars/$b/personal_shared_by_$a",
			"calendars/$b/personal_shared_by_$a/existing.ics",
			"calendars/$b/personal_shared_by_$a/gone.ics",
			"addressbooks/users/$b/contacts_shared_by_$a/gone.vcf",
			"calendars/$b/team_shared_by_{$this->carol}",
			"calendars/$b/team_shared_by_" . \strtoupper($this->carol),
			"calendars/$b/team_shared_by_{$this->zombie}",
			// eigener Kalender, der wie eine Freigabe eines gelöschten Kontos heißt
			"calendars/$a/weird_shared_by_$g",
			// nicht zerlegbar
			"calendars/$a/personal/existing.ics/extra",
			"calendars/$g//event.ics",
			// andere Bäume
			"principals/users/$g",
			"addressbooks/system/system/system/gone.vcf",
			"public-calendars/$g",
			'systemtags/1',
		];
	}

	private function createFixtures() {
		foreach ([$this->alice, $this->bob, $this->carol] as $user) {
			// wie AccountMapper: lower_user_id ist strtolower() der Kontokennung
			$this->insert('accounts', ['user_id' => $user, 'lower_user_id' => \strtolower($user), 'backend' => 'Test', 'home' => '/tmp']);
		}

		$alicePrincipal = "principals/users/{$this->alice}";
		$personal = $this->insert('calendars', ['principaluri' => $alicePrincipal, 'uri' => 'personal']);
		$this->insert('calendarobjects', ['calendarid' => $personal, 'uri' => 'existing.ics', 'size' => 0]);
		$this->insert('calendarobjects', ['calendarid' => $personal, 'uri' => 'Mixed.ics', 'size' => 0]);
		$this->insert('calendars', ['principaluri' => $alicePrincipal, 'uri' => 'Work']);
		$this->insert('calendars', ['principaluri' => $alicePrincipal, 'uri' => 'xA']);
		$this->insert('calendars', ['principaluri' => $alicePrincipal, 'uri' => 'my cal']);
		$this->insert('calendars', ['principaluri' => $alicePrincipal, 'uri' => "weird_shared_by_{$this->ghost}"]);
		$zombieCalendar = $this->insert('calendars', ['principaluri' => "principals/users/{$this->zombie}", 'uri' => 'personal']);
		$this->insert('calendarobjects', ['calendarid' => $zombieCalendar, 'uri' => 'existing.ics', 'size' => 0]);
		foreach (['cal1', 'cal_1', 'cal%1'] as $uri) {
			$calendar = $this->insert('calendars', ['principaluri' => $alicePrincipal, 'uri' => $uri]);
			$this->insert('calendarobjects', ['calendarid' => $calendar, 'uri' => 'a.ics', 'size' => 0]);
		}
		$this->insert('calendarsubscriptions', ['principaluri' => $alicePrincipal, 'uri' => 'holidays', 'lastmodified' => 0]);
		$this->insert('dav_shares', [
			'principaluri' => "principals/users/{$this->bob}", 'type' => 'calendar', 'access' => 2, 'resourceid' => $personal,
		]);

		$contacts = $this->insert('addressbooks', ['principaluri' => $alicePrincipal, 'uri' => 'contacts']);
		$this->insert('cards', ['addressbookid' => $contacts, 'uri' => 'existing.vcf', 'size' => 0]);
		$this->insert('addressbooks', ['principaluri' => "principals/users/{$this->bob}", 'uri' => 'contacts']);
		$this->insert('dav_shares', [
			'principaluri' => "principals/users/{$this->bob}", 'type' => 'addressbook', 'access' => 2, 'resourceid' => $contacts,
		]);

		foreach (\array_merge($this->orphanedPaths(), $this->keptPaths()) as $path) {
			$this->insert('dav_properties', ['propertypath' => $path, 'propertyname' => 'customprop', 'propertyvalue' => $path]);
		}
	}

	/**
	 * @param string $table
	 * @param array $values
	 * @return int id der neuen Zeile
	 */
	private function insert($table, array $values) {
		$query = $this->connection->getQueryBuilder();
		$query->insert($table);
		foreach ($values as $column => $value) {
			$type = \is_int($value) ? IQueryBuilder::PARAM_INT : IQueryBuilder::PARAM_STR;
			$query->setValue($column, $query->createNamedParameter($value, $type));
		}
		$query->execute();
		$id = $query->getLastInsertId();
		$this->inserted[$table][] = $id;
		return $id;
	}

	/**
	 * @return string[] Pfade der Zeilen dieses Tests, die noch da sind
	 */
	private function storedPaths() {
		$result = $this->connection->executeQuery(
			'SELECT `propertypath` FROM `*PREFIX*dav_properties` WHERE `id` IN (?)',
			[$this->inserted['dav_properties']],
			[\Doctrine\DBAL\Connection::PARAM_INT_ARRAY]
		);
		$paths = \array_column($result->fetchAllAssociative(), 'propertypath');
		$result->free();
		\sort($paths);
		return $paths;
	}

	private function assertOnlyKeptPathsRemain() {
		$expected = $this->keptPaths();
		\sort($expected);
		$this->assertSame($expected, $this->storedPaths());
	}

	public function testRemovesOnlyOrphanedRows() {
		$orphans = \count($this->orphanedPaths());
		$output = $this->createMock(IOutput::class);
		$output->expects($this->once())
			->method('info')
			->with("Removed $orphans properties of deleted calendars, address books, events and contacts.");
		$output->expects($this->never())
			->method('warning');

		$this->repair->run($output);

		$this->assertOnlyKeptPathsRemain();
		$this->assertSame('yes', \OC::$server->getConfig()->getAppValue('dav', RemoveOrphanedDavProperties::DONE_KEY));
	}

	public function testWorksAcrossManySmallBatches() {
		$this->assertSame(\count($this->orphanedPaths()), $this->repair->removeOrphans(false, 2));
		$this->assertOnlyKeptPathsRemain();
	}

	public function testDryRunOnlyCounts() {
		$this->assertSame(\count($this->orphanedPaths()), $this->repair->removeOrphans(true));

		$expected = \array_merge($this->orphanedPaths(), $this->keptPaths());
		\sort($expected);
		$this->assertSame($expected, $this->storedPaths());
	}

	public function testSecondRunChangesNothing() {
		$this->repair->run($this->createMock(IOutput::class));

		$this->assertSame(0, $this->repair->removeOrphans(false));
		$this->assertOnlyKeptPathsRemain();
	}

	public function testRunsOnlyOnce() {
		$this->repair->run($this->createMock(IOutput::class));
		$this->insert('dav_properties', [
			'propertypath' => "calendars/{$this->alice}/later-deleted", 'propertyname' => 'customprop', 'propertyvalue' => 'x',
		]);

		$output = $this->createMock(IOutput::class);
		$output->expects($this->once())
			->method('info')
			->with('Nothing to do, done before.');
		$this->repair->run($output);

		$this->assertContains("calendars/{$this->alice}/later-deleted", $this->storedPaths());
	}

	/**
	 * Die erste Fassung hat Freigaben gelöschter Besitzer stehen lassen. Ihr Vermerk
	 * hält diese Fassung nicht auf und verschwindet mit ihrem Lauf.
	 */
	public function testRunsAgainWhereTheFirstVersionRan() {
		\OC::$server->getConfig()->setAppValue('dav', 'orphaned_properties_removed', 'yes');

		$this->repair->run($this->createMock(IOutput::class));

		$this->assertOnlyKeptPathsRemain();
		$this->assertSame('', \OC::$server->getConfig()->getAppValue('dav', 'orphaned_properties_removed', ''));
	}

	public function testFailureDoesNotStopTheUpgrade() {
		$connection = $this->createMock(IDBConnection::class);
		$connection->method('prepare')
			->willThrowException(new \RuntimeException('database gone'));
		$config = $this->createMock(IConfig::class);
		$config->method('getAppValue')
			->willReturn('no');
		$config->expects($this->never())
			->method('setAppValue');
		$logger = $this->createMock(ILogger::class);
		$logger->expects($this->once())
			->method('logException');
		$output = $this->createMock(IOutput::class);
		$output->expects($this->once())
			->method('warning')
			->with('Could not remove orphaned properties: database gone');

		(new RemoveOrphanedDavProperties($connection, $config, $logger))->run($output);
	}

	/**
	 * Updater::doUpgrade() und occ maintenance:repair führen genau diese Liste aus.
	 */
	public function testRunsOnUpgradeAndRepair() {
		$steps = \array_map('get_class', Repair::getRepairSteps());

		$this->assertContains(RemoveOrphanedDavProperties::class, $steps);
	}
}
