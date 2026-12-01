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

namespace OCA\DAV\Tests\unit\DAV;

use Doctrine\DBAL\Connection;
use OCA\DAV\DAV\AccountPropertiesCleaner;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;
use OCP\ILogger;
use Test\TestCase;

/**
 * @group DB
 */
class AccountPropertiesCleanerTest extends TestCase {
	/** @var IDBConnection */
	private $connection;

	/** @var AccountPropertiesCleaner */
	private $cleaner;

	/** @var int[][] angelegte Zeilen je Tabelle */
	private $inserted = [];

	protected function setUp(): void {
		parent::setUp();
		$this->connection = \OC::$server->getDatabaseConnection();
		$this->cleaner = new AccountPropertiesCleaner($this->connection, $this->createMock(ILogger::class));
	}

	protected function tearDown(): void {
		foreach ($this->inserted as $table => $ids) {
			$this->connection->executeStatement(
				"DELETE FROM `*PREFIX*$table` WHERE `id` IN (?)",
				[$ids],
				[Connection::PARAM_INT_ARRAY]
			);
		}
		parent::tearDown();
	}

	public function testDeletesPropertiesOfAccountAndItsShares() {
		$alice = self::getUniqueID('davacc-alice');
		$bob = self::getUniqueID('davacc-bob');
		$carol = self::getUniqueID('davacc-carol');
		// carol hat einen eigenen Kalender, der so heißt wie eine Freigabe von alice
		$this->insert('calendars', ['principaluri' => "principals/users/$carol", 'uri' => "team_shared_by_$alice"]);

		$deleted = [
			"calendars/$alice",
			"calendars/$alice/personal",
			"calendars/$alice/personal/event.ics",
			"calendars/$alice//odd",
			"addressbooks/users/$alice",
			"addressbooks/users/$alice/contacts/contact.vcf",
			// andere Schreibweisen löst Sabre über lower_user_id zu alice auf
			'calendars/' . \strtoupper($alice) . '/personal/event.ics',
			'addressbooks/users/' . \strtolower($alice) . '/contacts',
			// Freigaben von alice beim Empfänger, auch über eine Gruppe
			"calendars/$bob/personal_shared_by_$alice",
			"calendars/$bob/personal_shared_by_$alice/event.ics",
			"calendars/$carol/personal_shared_by_$alice",
			"addressbooks/users/$bob/contacts_shared_by_$alice/contact.vcf",
		];
		$kept = [
			// ähnliche Konten
			"calendars/{$alice}2/personal",
			"calendars/{$alice}x",
			"addressbooks/users/{$alice}2",
			"calendars/$bob/personal_shared_by_{$alice}2",
			// eigene Einträge anderer Konten
			"calendars/$bob",
			"calendars/$bob/personal/event.ics",
			// nicht geteilt, also kein Pfad beim Empfänger; Name einer eigenen Sammlung
			"calendars/$bob/private_shared_by_$alice",
			"calendars/$bob/team_shared_by_$alice",
			// Principals und andere Bäume
			"principals/users/$alice",
			"addressbooks/system/system/system/$alice.vcf",
		];
		$this->insertProperties(\array_merge($deleted, $kept));

		$count = $this->cleaner->deleteForAccount(
			$alice,
			["personal_shared_by_$alice", "contacts_shared_by_$alice", "team_shared_by_$alice"]
		);

		$this->assertSame(\count($deleted), $count);
		$this->assertSame($this->sorted($kept), $this->storedPaths());
	}

	public function testLikeCharactersInAccountNameMatchOnlyThemselves() {
		$prefix = self::getUniqueID('davacc');
		$account = $prefix . 'a_b';
		$deleted = ["calendars/$account", "calendars/$account/personal/event.ics", "addressbooks/users/$account/contacts"];
		$kept = [
			"calendars/{$prefix}axb",
			"calendars/{$prefix}a%b/personal",
			"addressbooks/users/{$prefix}a_bc/contacts",
			"calendars/{$prefix}a/b",
		];
		$this->insertProperties(\array_merge($deleted, $kept));

		$this->assertSame(\count($deleted), $this->cleaner->deleteForAccount($account, []));
		$this->assertSame($this->sorted($kept), $this->storedPaths());
	}

	public function testSecondRunChangesNothing() {
		$alice = self::getUniqueID('davacc-alice');
		$this->insertProperties(["calendars/$alice/personal", "calendars/{$alice}2/personal"]);

		$this->cleaner->deleteForAccount($alice, []);

		$this->assertSame(0, $this->cleaner->deleteForAccount($alice, []));
		$this->assertSame(["calendars/{$alice}2/personal"], $this->storedPaths());
	}

	public function testFailureOnlyGetsLogged() {
		$connection = $this->createMock(IDBConnection::class);
		$connection->method('escapeLikeParameter')->willReturnArgument(0);
		$connection->method('prepare')->willThrowException(new \RuntimeException('database gone'));
		$logger = $this->createMock(ILogger::class);
		$logger->expects($this->once())->method('logException');

		$this->assertSame(0, (new AccountPropertiesCleaner($connection, $logger))->deleteForAccount('alice', []));
	}

	/**
	 * @param string[] $paths
	 */
	private function insertProperties(array $paths) {
		foreach ($paths as $path) {
			$this->insert('dav_properties', ['propertypath' => $path, 'propertyname' => 'customprop', 'propertyvalue' => 'x']);
		}
	}

	/**
	 * @param string $table
	 * @param array $values
	 */
	private function insert($table, array $values) {
		$query = $this->connection->getQueryBuilder();
		$query->insert($table);
		foreach ($values as $column => $value) {
			$query->setValue($column, $query->createNamedParameter($value, IQueryBuilder::PARAM_STR));
		}
		$query->execute();
		$this->inserted[$table][] = $query->getLastInsertId();
	}

	/**
	 * @return string[] Pfade der Zeilen dieses Tests, die noch da sind
	 */
	private function storedPaths() {
		$result = $this->connection->executeQuery(
			'SELECT `propertypath` FROM `*PREFIX*dav_properties` WHERE `id` IN (?)',
			[$this->inserted['dav_properties']],
			[Connection::PARAM_INT_ARRAY]
		);
		$paths = \array_column($result->fetchAllAssociative(), 'propertypath');
		$result->free();
		return $this->sorted($paths);
	}

	/**
	 * @param string[] $paths
	 * @return string[]
	 */
	private function sorted(array $paths) {
		\sort($paths);
		return $paths;
	}
}
