<?php
/**
 * @author Joas Schilling <coding@schilljs.com>
 * @author Thomas Müller <thomas.mueller@tmit.eu>
 * @author Vincent Petry <pvince81@owncloud.com>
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
 * Modified by BW-Tech GmbH on 2026-02-26.
 * Changes:
 *   - doctrine/dbal:3 (#41450)
 */

namespace OCA\DAV\Tests\unit\DAV;

use OCA\DAV\DAV\MiscCustomPropertiesBackend;
use OCP\ILogger;
use OCP\IUser;
use Sabre\CalDAV\Calendar;
use Sabre\CalDAV\CalendarObject;
use Sabre\DAV\Exception\NotFound;
use Sabre\DAV\PropFind;

/**
 * Class FileCustomPropertiesBackendTest
 *
 * @group DB
 *
 * @package OCA\DAV\Tests\unit\DAV
 */
class MiscCustomPropertiesBackendTest extends \Test\TestCase {
	/**
	 * @var \Sabre\DAV\Server
	 */
	private $server;

	/**
	 * @var \Sabre\DAV\Tree
	 */
	private $tree;

	/**
	 * @var MiscCustomPropertiesBackend
	 */
	private $plugin;

	/**
	 * @var \OCP\IUser
	 */
	private $user;
	
	/** @var int */
	private $maxId;

	public function setUp(): void {
		parent::setUp();
		$this->server = new \Sabre\DAV\Server();
		$this->tree = $this->getMockBuilder('\Sabre\DAV\Tree')
			->disableOriginalConstructor()
			->getMock();

		$userId = self::getUniqueID('testcustompropertiesuser');

		$this->user = $this->createMock(IUser::class);
		$this->user->expects($this->any())
			->method('getUID')
			->will($this->returnValue($userId));

		$this->plugin = new MiscCustomPropertiesBackend(
			$this->tree,
			\OC::$server->getDatabaseConnection(),
			$this->user,
			\OC::$server->getRootFolder()
		);
		
		$connection = \OC::$server->getDatabaseConnection();
		$qb = $connection->getQueryBuilder();
		$maxFunction = $qb->createFunction(
			"MAX(`id`)"
		);
		$this->maxId = (int) $qb->select($maxFunction)
			->from('dav_properties')
			->execute()->fetchOne();
	}

	public function tearDown(): void {
		$connection = \OC::$server->getDatabaseConnection();
		$deleteStatement = $connection->prepare(
			'DELETE FROM `*PREFIX*dav_properties`' .
			' WHERE `id` > ?'
		);
		$deleteStatement->executeStatement(
			[
				$this->maxId,
			]
		);
	}

	/**
	 * Test that propFind on a missing file soft fails
	 */
	public function testPropFindMissingFileSoftFail() {
		$this->tree
			->expects($this->exactly(2))
			->method('getNodeForPath')
			->withConsecutive(
				['/dummypath'],
				['/dummypath'],
			)
			->willReturnOnConsecutiveCalls(
				$this->throwException(new \Sabre\DAV\Exception\NotFound()),
				$this->throwException(new \Sabre\DAV\Exception\ServiceUnavailable()),
			);

		$propFind = new \Sabre\DAV\PropFind(
			'/dummypath',
			[
				'customprop',
				'customprop2',
				'unsetprop',
			],
			0
		);

		$this->plugin->propFind(
			'/dummypath',
			$propFind
		);

		$this->plugin->propFind(
			'/dummypath',
			$propFind
		);

		// no exception, soft fail
		$this->assertTrue(true);
	}

	/**
	 * Test setting/getting properties
	 */
	public function testSetGetPropertiesForCalendar() {
		$testPath = "calendars/{$this->user->getUID()}/personal";
		$node = $this->createTestNode(Calendar::class);
		$this->tree->expects($this->any())
			->method('getNodeForPath')
			->with($testPath)
			->will($this->returnValue($node));

		$this->applyDefaultProps($testPath);

		$propFind = new \Sabre\DAV\PropFind(
			$testPath,
			[
				'customprop',
				'customprop2',
				'unsetprop',
			],
			0
		);

		$this->plugin->propFind(
			$testPath,
			$propFind
		);

		$this->assertEquals('value1', $propFind->get('customprop'));
		$this->assertEquals('value2', $propFind->get('customprop2'));
		$this->assertEquals(['unsetprop'], $propFind->get404Properties());
	}

	/**
	 * Test delete property
	 */
	public function testDeleteProperty() {
		$testPath = "calendars/{$this->user->getUID()}/personal";
		$node = $this->createTestNode(Calendar::class);
		$this->tree->expects($this->any())
			->method('getNodeForPath')
			->with($testPath)
			->will($this->returnValue($node));

		$this->applyDefaultProps($testPath);

		$propPatch = new \Sabre\DAV\PropPatch([
			'customprop' => null,
		]);

		$this->plugin->propPatch(
			$testPath,
			$propPatch
		);

		$propPatch->commit();

		$this->assertEmpty($propPatch->getRemainingMutations());

		$result = $propPatch->getResult();
		$this->assertEquals(204, $result['customprop']);
	}

	public function providesDeletedAndSimilarPaths() {
		return [
			// "cal1" ist kein Präfix von "cal10/…", es zählt der Schrägstrich
			'longer name' => ['cal1', ['cal10', 'cal10/event.ics', 'cal1.ics']],
			// "_" und "%" sind in LIKE Platzhalter und dürfen nichts Fremdes treffen
			'underscore' => ['cal_1', ['calx1', 'calx1/event.ics']],
			'percent sign' => ['cal%1', ['calendar1', 'calendar1/event.ics']],
		];
	}

	/**
	 * Sabre ruft delete() erst nach dem Löschen auf (afterUnbind), den Knoten gibt es dann nicht mehr.
	 * Die Eigenschaften des Pfads und aller Einträge darunter müssen trotzdem gehen, ohne Warnung.
	 *
	 * @dataProvider providesDeletedAndSimilarPaths
	 *
	 * @param string $collection
	 * @param string[] $similarPaths
	 */
	public function testDeleteOfRemovedNodeRemovesPropertiesOfPathAndBelowOnly($collection, array $similarPaths) {
		$base = "calendars/{$this->user->getUID()}";
		$this->tree->method('getNodeForPath')
			->willThrowException(new NotFound());
		$kept = [$base];
		foreach ($similarPaths as $similarPath) {
			$kept[] = "$base/$similarPath";
		}
		$removed = ["$base/$collection", "$base/$collection/event.ics", "$base/$collection/sub/event.ics"];
		foreach (\array_merge($removed, $kept) as $path) {
			$this->insertProperty($path);
		}

		$this->runWithoutWarnings(function () use ($base, $collection) {
			$this->plugin->delete("$base/$collection");
		});

		$expected = \array_combine($kept, $kept);
		\ksort($expected);
		$this->assertEquals($expected, $this->getStoredProperties());
	}

	/**
	 * Auch afterMove kommt erst nach dem MOVE, die Quelle gibt es dann nicht mehr. Ihre Eigenschaften
	 * und die aller Einträge darunter gehören danach zum Ziel, ohne Warnung.
	 */
	public function testMoveOfRemovedNodeTakesPropertiesOfPathAndBelowAlong() {
		$base = "calendars/{$this->user->getUID()}";
		$this->tree->method('getNodeForPath')
			->willThrowException(new NotFound());
		$moved = ["$base/cal_1", "$base/cal_1/event.ics", "$base/cal_1/sub/event.ics"];
		$untouched = ["$base/cal_10/event.ics", "$base/calx1/event.ics"];
		foreach (\array_merge($moved, $untouched) as $path) {
			$this->insertProperty($path);
		}

		$this->runWithoutWarnings(function () use ($base) {
			$this->plugin->move("$base/cal_1", "$base/moved");
		});

		$this->assertFalse(\OC::$server->getDatabaseConnection()->inTransaction());
		$expected = [
			"$base/moved" => "$base/cal_1",
			"$base/moved/event.ics" => "$base/cal_1/event.ics",
			"$base/moved/sub/event.ics" => "$base/cal_1/sub/event.ics",
			"$base/cal_10/event.ics" => "$base/cal_10/event.ics",
			"$base/calx1/event.ics" => "$base/calx1/event.ics",
		];
		\ksort($expected);
		$this->assertEquals($expected, $this->getStoredProperties());
	}

	/**
	 * Was über einen Eintrag eines gelöschten Kalenders zwischengespeichert ist, darf nicht wieder
	 * auftauchen, wenn unter demselben Pfad etwas Neues entsteht.
	 */
	public function testDeleteForgetsCachedPropertiesOfPathAndBelow() {
		$calendarPath = "calendars/{$this->user->getUID()}/personal";
		$eventPath = "$calendarPath/event.ics";
		$this->tree->method('getNodeForPath')
			->willReturn($this->createTestNode(CalendarObject::class));
		$this->applyDefaultProps($eventPath);
		$this->assertEquals('value1', $this->findProperty($eventPath, 'customprop'));

		$this->plugin->delete($calendarPath);

		$this->assertNull($this->findProperty($eventPath, 'customprop'));
	}

	/**
	 * Nach dem Verschieben zeigen Quelle und Ziel den Stand der Datenbank, nicht den Zwischenspeicher.
	 */
	public function testMoveForgetsCachedPropertiesOfSourceAndDestination() {
		$base = "calendars/{$this->user->getUID()}";
		$this->tree->method('getNodeForPath')
			->willReturn($this->createTestNode(CalendarObject::class));
		$this->applyDefaultProps("$base/source/event.ics");
		// beide landen im Zwischenspeicher, das Ziel noch ohne Eigenschaften
		$this->assertEquals('value1', $this->findProperty("$base/source/event.ics", 'customprop'));
		$this->assertNull($this->findProperty("$base/destination/event.ics", 'customprop'));

		$this->plugin->move("$base/source", "$base/destination");

		$this->assertNull($this->findProperty("$base/source/event.ics", 'customprop'));
		$this->assertEquals('value1', $this->findProperty("$base/destination/event.ics", 'customprop'));
	}

	/**
	 * Legt "customprop" für einen Pfad direkt in der Datenbank an, mit dem Pfad als Wert.
	 *
	 * @param string $path
	 */
	private function insertProperty($path) {
		\OC::$server->getDatabaseConnection()->executeStatement(
			MiscCustomPropertiesBackend::INSERT_BY_PATH_STMT,
			[$path, 'customprop', $path, MiscCustomPropertiesBackend::VT_STRING]
		);
	}

	/**
	 * @return string[] Wert von "customprop" je Pfad, nur Zeilen dieses Tests, nach Pfad sortiert
	 */
	private function getStoredProperties() {
		$result = \OC::$server->getDatabaseConnection()->executeQuery(
			'SELECT `propertypath`, `propertyvalue` FROM `*PREFIX*dav_properties` WHERE `id` > ? AND `propertyname` = ?',
			[$this->maxId, 'customprop']
		);
		$stored = [];
		while ($row = $result->fetchAssociative()) {
			$stored[$row['propertypath']] = $row['propertyvalue'];
		}
		$result->free();
		\ksort($stored);
		return $stored;
	}

	/**
	 * @param string $path
	 * @param string $name
	 * @return mixed
	 */
	private function findProperty($path, $name) {
		$propFind = new PropFind($path, [$name], 0);
		$this->plugin->propFind($path, $propFind);
		return $propFind->get($name);
	}

	/**
	 * Führt $callback aus; jede dabei protokollierte Warnung lässt den Test scheitern.
	 *
	 * @param callable $callback
	 */
	private function runWithoutWarnings(callable $callback) {
		$logger = $this->createMock(ILogger::class);
		$logger->expects($this->never())
			->method('warning');
		$previousLogger = self::invokePrivate(\OC::$server, 'logger');
		self::invokePrivate(\OC::$server, 'logger', [$logger]);
		try {
			$callback();
		} finally {
			self::invokePrivate(\OC::$server, 'logger', [$previousLogger]);
		}
	}

	private function createTestNode($class) {
		$node = $this->getMockBuilder($class)
			->disableOriginalConstructor()
			->getMock();

		$node->expects($this->any())
			->method('getName')
			->will($this->returnValue('dummycal'));

		return $node;
	}

	private function applyDefaultProps($path = '/dummypath') {
		// properties to set
		$propPatch = new \Sabre\DAV\PropPatch([
			'customprop' => 'value1',
			'customprop2' => 'value2',
		]);

		$this->plugin->propPatch(
			$path,
			$propPatch
		);

		$propPatch->commit();

		$this->assertEmpty($propPatch->getRemainingMutations());

		$result = $propPatch->getResult();
		$this->assertEquals(200, $result['customprop']);
		$this->assertEquals(200, $result['customprop2']);
	}
}
